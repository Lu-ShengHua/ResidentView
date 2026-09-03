using System.Text.Json.Serialization;

namespace ResidentView.Relay.Service;

public sealed record EncryptedEnvelope(int ProtocolVersion, int CryptoVersion, int KeyVersion, string Nonce, string Ciphertext, string AuthenticationTag, string ContentHash);
public sealed record SnapshotRecord(string Revision, DateTimeOffset GeneratedAt, long ByteLength, EncryptedEnvelope Envelope);
public sealed record PairingRecord(string TokenHash, DateTimeOffset ExpiresAt, bool Used = false);
public sealed record DeviceRecord(string DeviceId, string Name, string PublicKey, string AccessTokenHash, string RefreshTokenHash, DateTimeOffset TokenExpiresAt, DateTimeOffset PairedAt, DateTimeOffset? LastSeen, bool Revoked = false);
public sealed record CommandRecord(string CommandId, string DeviceId, string IdempotencyKey, EncryptedEnvelope Envelope, DateTimeOffset RequestedAt, DateTimeOffset ExpiresAt, string Status = "queued", string ErrorCode = "", string SnapshotRevision = "", DateTimeOffset? StartedAt = null, DateTimeOffset? FinishedAt = null);
public sealed class RelayState
{
    public DateTimeOffset? LastHeartbeat { get; set; }
    public string AgentId { get; set; } = "";
    public SnapshotRecord? CurrentSnapshot { get; set; }
    public SnapshotRecord? PreviousSnapshot { get; set; }
    public List<PairingRecord> Pairings { get; set; } = [];
    public List<DeviceRecord> Devices { get; set; } = [];
    public List<CommandRecord> Commands { get; set; } = [];
}

public sealed class RelayOptions
{
    public string AgentBindAddress { get; set; } = "0.0.0.0";
    public int AgentPort { get; set; } = 7443;
    public int MobilePort { get; set; } = 7444;
    public string MobileSecureBindAddress { get; set; } = "";
    public int MobileSecurePort { get; set; } = 7445;
    public string MobileSecureCertificateThumbprint { get; set; } = "";
    public string AllowedMobileIp { get; set; } = "";
    public string AllowedAgentIp { get; set; } = "";
    public string AgentTokenSha256 { get; set; } = "";
    public string ServerCertificatePath { get; set; } = "";
    public string ServerCertificatePassword { get; set; } = "";
    public string ServerCertificateThumbprint { get; set; } = "";
    public string[] AllowedClientThumbprints { get; set; } = [];
    public bool AllowInsecureDevelopment { get; set; }
    public string DataDirectory { get; set; } = "";
}
