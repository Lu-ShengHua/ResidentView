using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Collections.Concurrent;
using Microsoft.AspNetCore.Server.Kestrel.Https;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.Options;
using ResidentView.Relay.Service;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot")
});
builder.Host.UseWindowsService(options => options.ServiceName = "ResidentViewRelay");
builder.Services.Configure<RelayOptions>(builder.Configuration.GetSection("Relay"));
builder.Services.AddRequestDecompression();
var relayOptions = builder.Configuration.GetSection("Relay").Get<RelayOptions>() ?? new();
X509Certificate2? CertificateByThumbprint(string thumbprint)
{
    if (string.IsNullOrWhiteSpace(thumbprint)) return null;
    using var store = new X509Store(StoreName.My, StoreLocation.LocalMachine);
    store.Open(OpenFlags.ReadOnly);
    return store.Certificates.Find(X509FindType.FindByThumbprint, thumbprint, false).OfType<X509Certificate2>().FirstOrDefault();
}
builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.Limits.MaxRequestBodySize = 30L * 1024 * 1024;
    kestrel.ListenLocalhost(relayOptions.MobilePort);
    if (!string.IsNullOrWhiteSpace(relayOptions.MobileSecureBindAddress))
    {
        var mobileCertificate = CertificateByThumbprint(relayOptions.MobileSecureCertificateThumbprint)
            ?? throw new InvalidOperationException("Configure the mobile HTTPS certificate before enabling the secure mobile listener.");
        kestrel.Listen(IPAddress.Parse(relayOptions.MobileSecureBindAddress), relayOptions.MobileSecurePort, listen => listen.UseHttps(mobileCertificate));
    }
    kestrel.Listen(IPAddress.Parse(relayOptions.AgentBindAddress), relayOptions.AgentPort, listen =>
    {
        X509Certificate2? certificate=CertificateByThumbprint(relayOptions.ServerCertificateThumbprint);
        if(certificate is null&&File.Exists(relayOptions.ServerCertificatePath))certificate=X509CertificateLoader.LoadPkcs12FromFile(relayOptions.ServerCertificatePath,relayOptions.ServerCertificatePassword);
        if (certificate is not null)
        {
            listen.UseHttps(https =>
            {
                https.ServerCertificate = certificate;
                https.ClientCertificateMode = ClientCertificateMode.RequireCertificate;
                https.ClientCertificateValidation = (client, _, _) => relayOptions.AllowedClientThumbprints.Any(value => string.Equals(value.Replace(" ",""), client.Thumbprint, StringComparison.OrdinalIgnoreCase));
            });
        }
        else if (!relayOptions.AllowInsecureDevelopment) throw new InvalidOperationException("Configure a TLS server certificate before starting the relay service.");
    });
});
builder.Services.AddSingleton(relayOptions);
builder.Services.AddSingleton<RelayStore>();
var app = builder.Build();
app.Use(async (context, next) =>
{
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["Permissions-Policy"] = "camera=(self), geolocation=(), microphone=()";
    context.Response.Headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
    if (context.Connection.LocalPort == relayOptions.AgentPort && !context.Request.Path.StartsWithSegments("/v1/agent"))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    if (context.Connection.LocalPort == relayOptions.MobileSecurePort
        && !string.IsNullOrWhiteSpace(relayOptions.MobileSecureBindAddress)
        && !string.IsNullOrWhiteSpace(relayOptions.AllowedMobileIp))
    {
        var remoteIp = context.Connection.RemoteIpAddress;
        if (remoteIp?.IsIPv4MappedToIPv6 == true) remoteIp = remoteIp.MapToIPv4();
        if (!IPAddress.TryParse(relayOptions.AllowedMobileIp, out var allowedIp) || !Equals(remoteIp, allowedIp))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
    }
    await next();
});
app.UseRequestDecompression();
app.UseDefaultFiles();
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".webmanifest"] = "application/manifest+json";
app.UseStaticFiles(new StaticFileOptions
{
    ContentTypeProvider = contentTypes,
    OnPrepareResponse = context =>
    {
        var name = context.File.Name;
        context.Context.Response.Headers.CacheControl = name is "sw.js" or "index.html" ? "no-cache" : "public,max-age=86400";
    }
});
var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
var seenNonces = new ConcurrentDictionary<string,DateTimeOffset>();

bool IsAgent(HttpContext context)
{
    if (!context.Request.Path.StartsWithSegments("/v1/agent")) return false;
    if (!string.IsNullOrWhiteSpace(relayOptions.AllowedAgentIp) && context.Connection.RemoteIpAddress?.ToString() != relayOptions.AllowedAgentIp) return false;
    var supplied = context.Request.Headers.Authorization.ToString().Replace("Bearer ", "", StringComparison.OrdinalIgnoreCase);
    return !string.IsNullOrWhiteSpace(relayOptions.AgentTokenSha256) && RelayStore.FixedEquals(relayOptions.AgentTokenSha256, RelayStore.Hash(supplied));
}

bool IsLoopback(HttpContext context) => IPAddress.IsLoopback(context.Connection.RemoteIpAddress ?? IPAddress.None);
string Bearer(HttpContext context) => context.Request.Headers.Authorization.ToString().Replace("Bearer ", "", StringComparison.OrdinalIgnoreCase);

bool VerifyDeviceSignature(HttpContext context, DeviceRecord device, string body)
{
    try
    {
        var timestamp=context.Request.Headers["X-Timestamp"].ToString();
        var nonce=context.Request.Headers["X-Nonce"].ToString();
        var signature=Convert.FromBase64String(context.Request.Headers["X-Signature"].ToString());
        if(!DateTimeOffset.TryParse(timestamp,out var parsed)||Math.Abs((DateTimeOffset.UtcNow-parsed).TotalMinutes)>5||nonce.Length<16)return false;
        var bodyHash=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
        var message=$"{context.Request.Method}\n{context.Request.Path}\n{timestamp}\n{nonce}\n{bodyHash}";
        var raw=Convert.FromBase64String(device.PublicKey);
        if(raw.Length!=65||raw[0]!=4)return false;
        using var key=ECDsa.Create(new ECParameters{Curve=ECCurve.NamedCurves.nistP256,Q=new ECPoint{X=raw[1..33],Y=raw[33..65]}});
        var valid=key.VerifyData(Encoding.UTF8.GetBytes(message),signature,HashAlgorithmName.SHA256,DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        if(!valid||!seenNonces.TryAdd($"{device.DeviceId}:{nonce}",DateTimeOffset.UtcNow))return false;
        if(seenNonces.Count>10000)foreach(var item in seenNonces.Where(x=>x.Value<DateTimeOffset.UtcNow.AddMinutes(-10)))seenNonces.TryRemove(item.Key,out _);
        return true;
    }
    catch{return false;}
}

async Task<string> RawBody(HttpRequest request){using var reader=new StreamReader(request.Body,Encoding.UTF8);return await reader.ReadToEndAsync();}

app.MapPost("/v1/agent/heartbeat", async (HttpContext context, RelayStore store) =>
{
    if(!IsAgent(context))return Results.Unauthorized();var body=await JsonSerializer.DeserializeAsync<HeartbeatInput>(context.Request.Body,json);store.Heartbeat(body?.AgentId??"");return Results.Ok(store.Status());
});
app.MapPut("/v1/agent/snapshots/{revision}", async (string revision,HttpContext context,RelayStore store) =>
{
    if(!IsAgent(context))return Results.Unauthorized();var input=await JsonSerializer.DeserializeAsync<SnapshotInput>(context.Request.Body,json);if(input?.Envelope is null||input.ByteLength>25L*1024*1024)return Results.BadRequest(new{error="SNAPSHOT_INVALID"});store.PutSnapshot(new(revision,input.GeneratedAt,input.ByteLength,input.Envelope));return Results.Ok(new{ok=true,revision});
});
app.MapGet("/v1/agent/commands", async (HttpContext context,RelayStore store) =>
{
    if(!IsAgent(context))return Results.Unauthorized();var deadline=DateTimeOffset.UtcNow.AddSeconds(Math.Clamp(int.TryParse(context.Request.Query["wait"],out var wait)?wait:0,0,25));IReadOnlyList<CommandRecord> commands;do{commands=store.Pending();if(commands.Count>0)break;await Task.Delay(500,context.RequestAborted);}while(DateTimeOffset.UtcNow<deadline);return Results.Ok(new{commands=commands.Select(x=>new{x.CommandId,x.Envelope})});
});
app.MapPost("/v1/agent/commands/{commandId}/result", async (string commandId,HttpContext context,RelayStore store) =>
{
    if(!IsAgent(context))return Results.Unauthorized();var input=await JsonSerializer.DeserializeAsync<ResultInput>(context.Request.Body,json);return input is not null&&store.Result(commandId,input.Status,input.ErrorCode??"",input.SnapshotRevision??"")?Results.Ok(new{ok=true}):Results.NotFound();
});
app.MapPost("/v1/agent/pairings", async (HttpContext context,RelayStore store) =>
{
    if(!IsAgent(context))return Results.Unauthorized();var input=await JsonSerializer.DeserializeAsync<PairingInput>(context.Request.Body,json);if(input is null||input.ExpiresAt<=DateTimeOffset.UtcNow||input.ExpiresAt>DateTimeOffset.UtcNow.AddMinutes(6))return Results.BadRequest(new{error="PAIRING_INVALID"});store.AddPairing(new(input.TokenHash,input.ExpiresAt));return Results.Ok(new{ok=true});
});
app.MapGet("/v1/agent/devices",(HttpContext context,RelayStore store)=>IsAgent(context)?Results.Ok(new{devices=store.Devices()}):Results.Unauthorized());
app.MapDelete("/v1/agent/devices/{deviceId}",(string deviceId,HttpContext context,RelayStore store)=>IsAgent(context)&&store.Revoke(deviceId)?Results.Ok(new{ok=true}):Results.NotFound());

app.MapPost("/v1/mobile/pair",async(HttpContext context,RelayStore store)=>
{
    var input=await JsonSerializer.DeserializeAsync<PairDeviceInput>(context.Request.Body,json);if(input is null||string.IsNullOrWhiteSpace(input.DeviceId)||string.IsNullOrWhiteSpace(input.PublicKey))return Results.BadRequest(new{error="PAIRING_INVALID"});try{var device=store.Pair(input.Token,input.DeviceId,input.Name,input.PublicKey);return Results.Ok(new{deviceId=device.DeviceId,accessToken=device.AccessTokenHash,refreshToken=device.RefreshTokenHash,expiresAt=device.TokenExpiresAt});}catch(InvalidOperationException error){return Results.BadRequest(new{error=error.Message});}
});
app.MapPost("/v1/mobile/token",async(HttpContext context,RelayStore store)=>
{
    var input=await JsonSerializer.DeserializeAsync<TokenInput>(context.Request.Body,json);var result=input is null?null:store.RefreshToken(input.DeviceId,input.RefreshToken);return result is null?Results.Unauthorized():Results.Ok(new{accessToken=result.Value.AccessToken,expiresAt=result.Value.ExpiresAt});
});
app.MapGet("/v1/mobile/status",(HttpContext context,RelayStore store)=>
{
    var device=store.Authenticate(context.Request.Headers["X-Device-ID"].ToString(),Bearer(context));return device is not null&&VerifyDeviceSignature(context,device,"")?Results.Ok(store.Status()):Results.Unauthorized();
});
app.MapGet("/v1/mobile/snapshot",(HttpContext context,RelayStore store)=>
{
    var device=store.Authenticate(context.Request.Headers["X-Device-ID"].ToString(),Bearer(context));if(device is null||!VerifyDeviceSignature(context,device,""))return Results.Unauthorized();var snapshot=store.Snapshot();return snapshot is null?Results.NotFound(new{error="SNAPSHOT_UNAVAILABLE"}):Results.Ok(snapshot);
});
app.MapPost("/v1/mobile/commands",async(HttpContext context,RelayStore store)=>
{
    var raw=await RawBody(context.Request);var device=store.Authenticate(context.Request.Headers["X-Device-ID"].ToString(),Bearer(context));if(device is null||!VerifyDeviceSignature(context,device,raw))return Results.Unauthorized();var input=JsonSerializer.Deserialize<CommandInput>(raw,json);if(input?.Envelope is null||string.IsNullOrWhiteSpace(input.CommandId)||string.IsNullOrWhiteSpace(input.IdempotencyKey))return Results.BadRequest(new{error="COMMAND_INVALID"});var now=DateTimeOffset.UtcNow;var command=store.Queue(new(input.CommandId,device.DeviceId,input.IdempotencyKey,input.Envelope,now,now.AddMinutes(15)));return Results.Accepted($"/v1/mobile/commands/{command.CommandId}",new{command.CommandId,command.Status});
});
app.MapGet("/v1/mobile/commands/{commandId}",(string commandId,HttpContext context,RelayStore store)=>
{
    var device=store.Authenticate(context.Request.Headers["X-Device-ID"].ToString(),Bearer(context));if(device is null||!VerifyDeviceSignature(context,device,""))return Results.Unauthorized();var command=store.Command(commandId);return command is null||command.DeviceId!=device.DeviceId?Results.NotFound():Results.Ok(new{command.CommandId,command.Status,command.ErrorCode,command.SnapshotRevision,command.StartedAt,command.FinishedAt});
});

app.MapGet("/v1/admin/status",(HttpContext context,RelayStore store)=>IsLoopback(context)?Results.Ok(store.Status()):Results.Unauthorized());
app.MapGet("/v1/admin/config",(HttpContext context)=>IsLoopback(context)?Results.Ok(new{agentBindAddress=relayOptions.AgentBindAddress,agentPort=relayOptions.AgentPort,mobileBindAddress="127.0.0.1/::1",mobilePort=relayOptions.MobilePort,mobileSecureBindAddress=relayOptions.MobileSecureBindAddress,mobileSecurePort=relayOptions.MobileSecurePort,allowedMobileIp=relayOptions.AllowedMobileIp,mobileTlsConfigured=!string.IsNullOrWhiteSpace(relayOptions.MobileSecureCertificateThumbprint),allowedAgentIp=relayOptions.AllowedAgentIp,tlsConfigured=!string.IsNullOrWhiteSpace(relayOptions.ServerCertificateThumbprint)||File.Exists(relayOptions.ServerCertificatePath),serverCertificateThumbprint=relayOptions.ServerCertificateThumbprint,clientCertificateCount=relayOptions.AllowedClientThumbprints.Length,insecureDevelopment=relayOptions.AllowInsecureDevelopment}):Results.Unauthorized());
app.MapGet("/v1/admin/devices",(HttpContext context,RelayStore store)=>IsLoopback(context)?Results.Ok(new{devices=store.Devices()}):Results.Unauthorized());
app.MapDelete("/v1/admin/devices/{deviceId}",(string deviceId,HttpContext context,RelayStore store)=>IsLoopback(context)&&store.Revoke(deviceId)?Results.Ok(new{ok=true}):Results.NotFound());
app.MapGet("/health",()=>Results.Ok(new{status="ok",time=DateTimeOffset.UtcNow}));
app.Run();

record HeartbeatInput(string AgentId,string Time,string Revision);
record SnapshotInput(EncryptedEnvelope Envelope,DateTimeOffset GeneratedAt,long ByteLength);
record ResultInput(string Status,string? ErrorCode,string? SnapshotRevision,string Time);
record PairingInput(string TokenHash,DateTimeOffset ExpiresAt);
record PairDeviceInput(string Token,string DeviceId,string Name,string PublicKey);
record TokenInput(string DeviceId,string RefreshToken);
record CommandInput(string CommandId,string IdempotencyKey,EncryptedEnvelope Envelope);
