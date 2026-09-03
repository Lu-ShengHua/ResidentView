using ResidentView.Relay.Service;
using Xunit;

namespace ResidentView.Relay.Tests;

public sealed class RelayStoreTests:IDisposable
{
    private readonly string directory=Path.Combine(Path.GetTempPath(),"residentview-relay-tests",Guid.NewGuid().ToString("N"));
    private RelayStore Store()=>new(new RelayOptions{DataDirectory=directory,AllowInsecureDevelopment=true});
    private static EncryptedEnvelope Envelope()=>new(1,1,1,"bm9uY2U=","Y2lwaGVy","dGFn",new string('a',64));
    [Fact] public void KeepsOnlyCurrentAndPreviousSnapshots(){var store=Store();store.PutSnapshot(new("1",DateTimeOffset.UtcNow,10,Envelope()));store.PutSnapshot(new("2",DateTimeOffset.UtcNow,10,Envelope()));store.PutSnapshot(new("3",DateTimeOffset.UtcNow,10,Envelope()));Assert.Equal("3",store.Snapshot()!.Revision);var text=File.ReadAllText(Path.Combine(directory,"relay-state.json"));Assert.Contains("\"revision\": \"2\"",text);Assert.DoesNotContain("\"revision\": \"1\"",text);}
    [Fact] public void PairingTokenIsSingleUse(){var store=Store();var token="one-time";store.AddPairing(new(RelayStore.Hash(token),DateTimeOffset.UtcNow.AddMinutes(5)));var device=store.Pair(token,"phone-1","iPhone","public");Assert.Equal("phone-1",device.DeviceId);Assert.Throws<InvalidOperationException>(()=>store.Pair(token,"phone-2","iPhone","public"));}
    [Fact] public void CommandIdempotencyReturnsExistingCommand(){var store=Store();var now=DateTimeOffset.UtcNow;var first=store.Queue(new("one","phone","same",Envelope(),now,now.AddMinutes(15)));var duplicate=store.Queue(new("two","phone","same",Envelope(),now,now.AddMinutes(15)));Assert.Equal(first.CommandId,duplicate.CommandId);Assert.Single(store.Pending());}
    public void Dispose(){if(Directory.Exists(directory))Directory.Delete(directory,true);}
}
