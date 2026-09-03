param(
  [string]$Runtime = "win-x64",
  [string]$Output = "$PSScriptRoot\..\publish"
)
$ErrorActionPreference = "Stop"
$relayRoot = Resolve-Path "$PSScriptRoot\.."
dotnet publish "$relayRoot\ResidentView.Relay.Service\ResidentView.Relay.Service.csproj" -c Release -r $Runtime --self-contained true -o "$Output\Service"
dotnet publish "$relayRoot\ResidentView.Relay.Admin\ResidentView.Relay.Admin.csproj" -c Release -r $Runtime --self-contained true -o "$Output\Admin"
Write-Host "Relay publish output: $Output"
