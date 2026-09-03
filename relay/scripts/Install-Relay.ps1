param(
  [Parameter(Mandatory=$true)][string]$PublishDirectory,
  [Parameter(Mandatory=$true)][string]$LanAddress,
  [Parameter(Mandatory=$true)][string]$ResidentViewComputerIp,
  [string]$InstallDirectory = "$env:ProgramFiles\ResidentView Relay",
  [string]$LanInterfaceAlias = "Ethernet",
  [string]$MobileAddress = "",
  [string]$AllowedMobileIp = "",
  [int]$MobilePort = 7445,
  [string]$MobileInterfaceAlias = "xedTun"
)
$ErrorActionPreference = "Stop"
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw "Run this script as Administrator." }

function Get-CryptographicRandomBytes([int]$Length) {
  $bytes = New-Object byte[] $Length
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return ,$bytes
}

function Get-Sha256Hex([string]$Value) {
  $sha256 = [Security.Cryptography.SHA256]::Create()
  try {
    $hash = $sha256.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value))
    return (($hash | ForEach-Object { $_.ToString("x2") }) -join "")
  } finally { $sha256.Dispose() }
}

$resolvedPublish = (Resolve-Path $PublishDirectory).Path
New-Item -ItemType Directory -Force -Path $InstallDirectory | Out-Null
Copy-Item -LiteralPath "$resolvedPublish\Service" -Destination $InstallDirectory -Recurse -Force
Copy-Item -LiteralPath "$resolvedPublish\Admin" -Destination $InstallDirectory -Recurse -Force
$certificateDirectory = Join-Path $InstallDirectory "Certificates"
New-Item -ItemType Directory -Force -Path $certificateDirectory | Out-Null
$root = New-SelfSignedCertificate -Type Custom -KeySpec Signature -Subject "CN=ResidentView Relay Local CA" -KeyExportPolicy Exportable -HashAlgorithm sha256 -KeyLength 3072 -CertStoreLocation "Cert:\LocalMachine\My" -KeyUsageProperty Sign -KeyUsage CertSign -NotAfter (Get-Date).AddYears(5)
$server = New-SelfSignedCertificate -Type Custom -Subject "CN=residentview-relay" -Signer $root -CertStoreLocation "Cert:\LocalMachine\My" -KeyExportPolicy NonExportable -NotAfter (Get-Date).AddYears(2) -TextExtension @("2.5.29.17={text}DNS=residentview-relay&IPAddress=$LanAddress","2.5.29.37={text}1.3.6.1.5.5.7.3.1")
$client = New-SelfSignedCertificate -Type Custom -Subject "CN=ResidentView Inner Agent" -Signer $root -CertStoreLocation "Cert:\LocalMachine\My" -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(2) -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.2")
$passwordText = [Convert]::ToBase64String((Get-CryptographicRandomBytes 24))
$password = ConvertTo-SecureString $passwordText -AsPlainText -Force
Export-PfxCertificate -Cert $client -FilePath "$certificateDirectory\inner-agent.pfx" -Password $password | Out-Null
Export-Certificate -Cert $root -FilePath "$certificateDirectory\relay-ca.der" | Out-Null
certutil.exe -encode "$certificateDirectory\relay-ca.der" "$certificateDirectory\relay-ca.pem" | Out-Null
$token = [Convert]::ToBase64String((Get-CryptographicRandomBytes 32))
$tokenHash = Get-Sha256Hex $token
$settingsPath = "$InstallDirectory\Service\appsettings.json"
$settings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
$settings.Relay.AgentBindAddress = $LanAddress
$settings.Relay.AllowedAgentIp = $ResidentViewComputerIp
$settings.Relay.AgentTokenSha256 = $tokenHash
$settings.Relay.ServerCertificatePath = ""
$settings.Relay.ServerCertificatePassword = ""
$settings.Relay.ServerCertificateThumbprint = $server.Thumbprint
$settings.Relay.AllowedClientThumbprints = @($client.Thumbprint)
$settings.Relay.AllowInsecureDevelopment = $false
$settings.Relay | Add-Member -NotePropertyName MobileSecureBindAddress -NotePropertyValue "" -Force
$settings.Relay | Add-Member -NotePropertyName MobileSecurePort -NotePropertyValue $MobilePort -Force
$settings.Relay | Add-Member -NotePropertyName MobileSecureCertificateThumbprint -NotePropertyValue "" -Force
$settings.Relay | Add-Member -NotePropertyName AllowedMobileIp -NotePropertyValue "" -Force
$mobileServer = $null
if (-not [string]::IsNullOrWhiteSpace($MobileAddress)) {
  $mobileServer = New-SelfSignedCertificate -Type Custom -Subject "CN=ResidentView Mobile Web" -Signer $root -CertStoreLocation "Cert:\LocalMachine\My" -KeyExportPolicy NonExportable -HashAlgorithm sha256 -KeyLength 3072 -NotAfter (Get-Date).AddYears(2) -TextExtension @("2.5.29.17={text}IPAddress=$MobileAddress","2.5.29.37={text}1.3.6.1.5.5.7.3.1")
  $settings.Relay.MobileSecureBindAddress = $MobileAddress
  $settings.Relay.MobileSecureCertificateThumbprint = $mobileServer.Thumbprint
  $settings.Relay.AllowedMobileIp = $AllowedMobileIp
}
$settings | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $settingsPath -Encoding UTF8
if (Get-Service -Name "ResidentViewRelay" -ErrorAction SilentlyContinue) { Stop-Service ResidentViewRelay -Force; sc.exe delete ResidentViewRelay | Out-Null }
sc.exe create ResidentViewRelay binPath= "`"$InstallDirectory\Service\ResidentView.Relay.Service.exe`"" start= auto DisplayName= "ResidentView Relay" | Out-Null
sc.exe failure ResidentViewRelay reset= 86400 actions= restart/5000/restart/15000/restart/60000 | Out-Null
New-NetFirewallRule -DisplayName "ResidentView Relay Agent mTLS" -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $LanAddress -LocalPort 7443 -RemoteAddress $ResidentViewComputerIp | Out-Null
Set-NetIPInterface -InterfaceAlias $LanInterfaceAlias -Forwarding Disabled
if ($mobileServer) {
  New-NetFirewallRule -DisplayName "ResidentView Mobile HTTPS (xEdge)" -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $MobileAddress -LocalPort $MobilePort -RemoteAddress $AllowedMobileIp -InterfaceAlias $MobileInterfaceAlias -Profile Any | Out-Null
  Set-NetIPInterface -InterfaceAlias $MobileInterfaceAlias -Forwarding Disabled
}
Start-Service ResidentViewRelay
$bundle = [ordered]@{ RELAY_AGENT_URL="https://${LanAddress}:7443"; RELAY_AGENT_ID="residentview-primary"; RELAY_AGENT_TOKEN=$token; RELAY_CA_PATH="$certificateDirectory\relay-ca.pem"; RELAY_CLIENT_CERT_PATH="$certificateDirectory\inner-agent.pfx"; RELAY_CLIENT_CERT_PASSWORD=$passwordText }
$bundlePath = "$certificateDirectory\COPY-ONCE-INNER-SETTINGS.txt"
$bundle.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" } | Set-Content -LiteralPath $bundlePath -Encoding UTF8
Remove-Item -LiteralPath "Cert:\LocalMachine\My\$($client.Thumbprint)" -Force
Write-Warning "Copy $bundlePath to the inner ResidentView computer through an approved offline method, enter it in Remote Access settings, then securely delete the copy from the relay."
if ($mobileServer) { Write-Host "Mobile PWA: https://${MobileAddress}:$MobilePort" } else { Write-Host "Mobile HTTPS is not enabled. Run Enable-MobileHttps.ps1 when ready." }
