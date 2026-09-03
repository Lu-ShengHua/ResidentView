using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ResidentView.Relay.Service;

public sealed class RelayStore
{
    private readonly object gate = new();
    private readonly string stateFile;
    private readonly string auditFile;
    private readonly JsonSerializerOptions json = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private RelayState state;

    public RelayStore(RelayOptions options)
    {
        var root = string.IsNullOrWhiteSpace(options.DataDirectory) ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "ResidentView", "Relay") : options.DataDirectory;
        Directory.CreateDirectory(root);
        stateFile = Path.Combine(root, "relay-state.json");
        auditFile = Path.Combine(root, "audit.jsonl");
        state = Load();
        PurgeAudit();
        Purge();
    }

    private RelayState Load() { try { return JsonSerializer.Deserialize<RelayState>(File.ReadAllText(stateFile), json) ?? new(); } catch { return new(); } }
    private void Save()
    {
        var temp = stateFile + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(state, json), Encoding.UTF8);
        File.Move(temp, stateFile, true);
    }
    private void Audit(string action, object? detail = null)
    {
        var line = JsonSerializer.Serialize(new { time=DateTimeOffset.UtcNow, action, detail });
        File.AppendAllText(auditFile, line + Environment.NewLine, Encoding.UTF8);
    }
    private void PurgeAudit()
    {
        if(!File.Exists(auditFile))return;var cutoff=DateTimeOffset.UtcNow.AddDays(-180);var retained=new List<string>();foreach(var line in File.ReadLines(auditFile)){try{using var item=JsonDocument.Parse(line);if(item.RootElement.GetProperty("time").GetDateTimeOffset()>=cutoff)retained.Add(line);}catch{}}File.WriteAllLines(auditFile,retained,Encoding.UTF8);
    }
    private void Purge()
    {
        var now=DateTimeOffset.UtcNow;
        state.Pairings.RemoveAll(item => item.Used || item.ExpiresAt <= now);
        state.Commands.RemoveAll(item => item.ExpiresAt <= now && item.FinishedAt < now.AddDays(-1));
        Save();
    }

    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value))).ToLowerInvariant();
    public static bool FixedEquals(string left, string right)
    {
        try { return CryptographicOperations.FixedTimeEquals(Convert.FromHexString(left), Convert.FromHexString(right)); } catch { return false; }
    }

    public void Heartbeat(string agentId)
    {
        lock(gate){state.AgentId=agentId;state.LastHeartbeat=DateTimeOffset.UtcNow;Save();Audit("agent.heartbeat",new{agentId});}
    }
    public void PutSnapshot(SnapshotRecord snapshot)
    {
        lock(gate){if(state.CurrentSnapshot?.Revision==snapshot.Revision)return;state.PreviousSnapshot=state.CurrentSnapshot;state.CurrentSnapshot=snapshot;Save();Audit("snapshot.updated",new{snapshot.Revision,snapshot.ByteLength});}
    }
    public SnapshotRecord? Snapshot(){lock(gate)return state.CurrentSnapshot;}
    public void AddPairing(PairingRecord pairing){lock(gate){state.Pairings.RemoveAll(x=>x.ExpiresAt<=DateTimeOffset.UtcNow||x.Used);state.Pairings.Add(pairing);Save();Audit("pairing.created",new{pairing.ExpiresAt});}}
    public DeviceRecord Pair(string token,string deviceId,string name,string publicKey)
    {
        lock(gate){var hash=Hash(token);var index=state.Pairings.FindIndex(x=>FixedEquals(x.TokenHash,hash)&&!x.Used&&x.ExpiresAt>DateTimeOffset.UtcNow);if(index<0)throw new InvalidOperationException("PAIRING_INVALID");state.Pairings[index]=state.Pairings[index] with { Used=true };var access=Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));var refresh=Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));var device=new DeviceRecord(deviceId,name,publicKey,Hash(access),Hash(refresh),DateTimeOffset.UtcNow.AddMinutes(15),DateTimeOffset.UtcNow,null);state.Devices.RemoveAll(x=>x.DeviceId==deviceId);state.Devices.Add(device);Save();Audit("device.paired",new{deviceId,name});return device with { AccessTokenHash=access,RefreshTokenHash=refresh };}
    }
    public DeviceRecord? Authenticate(string deviceId,string token)
    {
        lock(gate){var index=state.Devices.FindIndex(x=>x.DeviceId==deviceId&&!x.Revoked&&x.TokenExpiresAt>DateTimeOffset.UtcNow&&FixedEquals(x.AccessTokenHash,Hash(token)));if(index<0)return null;state.Devices[index]=state.Devices[index] with {LastSeen=DateTimeOffset.UtcNow};Save();return state.Devices[index];}
    }
    public (string AccessToken,DateTimeOffset ExpiresAt)? RefreshToken(string deviceId,string token)
    {
        lock(gate){var index=state.Devices.FindIndex(x=>x.DeviceId==deviceId&&!x.Revoked&&FixedEquals(x.RefreshTokenHash,Hash(token)));if(index<0)return null;var access=Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));var expiry=DateTimeOffset.UtcNow.AddMinutes(15);state.Devices[index]=state.Devices[index] with{AccessTokenHash=Hash(access),TokenExpiresAt=expiry,LastSeen=DateTimeOffset.UtcNow};Save();Audit("device.token_refreshed",new{deviceId});return(access,expiry);}
    }
    public IReadOnlyList<DeviceRecord> Devices(){lock(gate)return state.Devices.Where(x=>!x.Revoked).Select(x=>x with{AccessTokenHash="",RefreshTokenHash="",PublicKey=""}).ToList();}
    public bool Revoke(string id){lock(gate){var index=state.Devices.FindIndex(x=>x.DeviceId==id&&!x.Revoked);if(index<0)return false;state.Devices[index]=state.Devices[index] with{Revoked=true};Save();Audit("device.revoked",new{deviceId=id});return true;}}
    public CommandRecord Queue(CommandRecord command)
    {
        lock(gate){var duplicate=state.Commands.FirstOrDefault(x=>x.DeviceId==command.DeviceId&&x.IdempotencyKey==command.IdempotencyKey);if(duplicate is not null)return duplicate;state.Commands.Add(command);Save();Audit("command.queued",new{command.CommandId,command.DeviceId});return command;}
    }
    public IReadOnlyList<CommandRecord> Pending()
    {
        lock(gate){var now=DateTimeOffset.UtcNow;for(var i=0;i<state.Commands.Count;i++)if(state.Commands[i].Status=="queued"&&state.Commands[i].ExpiresAt<=now)state.Commands[i]=state.Commands[i]with{Status="expired",FinishedAt=now,ErrorCode="COMMAND_EXPIRED"};Save();return state.Commands.Where(x=>x.Status=="queued"&&x.ExpiresAt>now).Take(1).ToList();}
    }
    public CommandRecord? Command(string id){lock(gate)return state.Commands.FirstOrDefault(x=>x.CommandId==id);}
    public bool Result(string id,string status,string errorCode,string revision)
    {
        lock(gate){var index=state.Commands.FindIndex(x=>x.CommandId==id);if(index<0)return false;var now=DateTimeOffset.UtcNow;state.Commands[index]=state.Commands[index]with{Status=status,ErrorCode=errorCode,SnapshotRevision=revision,StartedAt=status=="running"?now:state.Commands[index].StartedAt,FinishedAt=status is "succeeded" or "partial" or "failed" or "expired"?now:null};Save();Audit("command.status",new{commandId=id,status,errorCode});return true;}
    }
    public object Status(){lock(gate){var online=state.LastHeartbeat>DateTimeOffset.UtcNow.AddSeconds(-60);return new{agentOnline=online,lastHeartbeat=state.LastHeartbeat,agentId=state.AgentId,snapshotRevision=state.CurrentSnapshot?.Revision,snapshotGeneratedAt=state.CurrentSnapshot?.GeneratedAt,snapshotBytes=state.CurrentSnapshot?.ByteLength??0,deviceCount=state.Devices.Count(x=>!x.Revoked),queuedCommands=state.Commands.Count(x=>x.Status=="queued")};}}
}
