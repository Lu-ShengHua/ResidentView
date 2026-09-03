param(
  [Parameter(Mandatory=$true)][string]$PublishDirectory,
  [string]$InstallDirectory = "$env:ProgramFiles\ResidentView Relay",
  [string]$MobileAddress = "100.64.0.3",
  [string]$AllowedMobileIp = "100.64.0.9",
  [int]$MobilePort = 7445,
  [string]$MobileInterfaceAlias = "xedTun"
)
$ErrorActionPreference = "Stop"
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this script as Administrator."
}

$resultPath = Join-Path $env:ProgramData "ResidentView Relay\mobile-https-result.txt"
New-Item -ItemType Directory -Force -Path (Split-Path $resultPath) | Out-Null
try {
  $assigned = Get-NetIPAddress -InterfaceAlias $MobileInterfaceAlias -AddressFamily IPv4 -ErrorAction Stop |
    Where-Object IPAddress -eq $MobileAddress
  if (-not $assigned) { throw "$MobileAddress is not assigned to interface $MobileInterfaceAlias." }

  $servicePublish = Join-Path (Resolve-Path $PublishDirectory).Path "Service"
  $serviceExe = Join-Path $servicePublish "ResidentView.Relay.Service.exe"
  if (-not (Test-Path -LiteralPath $serviceExe)) { throw "Published relay service not found: $serviceExe" }

  $settingsPath = Join-Path $InstallDirectory "Service\appsettings.json"
  if (-not (Test-Path -LiteralPath $settingsPath)) { throw "Installed relay settings not found: $settingsPath" }
  $settingsBackup = Get-Content -LiteralPath $settingsPath -Raw

  $root = Get-ChildItem Cert:\LocalMachine\My |
    Where-Object { $_.Subject -eq "CN=ResidentView Relay Local CA" -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) } |
    Sort-Object NotAfter -Descending |
    Select-Object -First 1
  if (-not $root) { throw "ResidentView Relay Local CA with a private key was not found." }

  $mobileCertificate = New-SelfSignedCertificate -Type Custom -Subject "CN=ResidentView Mobile Web" `
    -Signer $root -CertStoreLocation "Cert:\LocalMachine\My" -KeyExportPolicy NonExportable `
    -HashAlgorithm sha256 -KeyLength 3072 -NotAfter (Get-Date).AddYears(2) `
    -TextExtension @("2.5.29.17={text}IPAddress=$MobileAddress", "2.5.29.37={text}1.3.6.1.5.5.7.3.1")

  Stop-Service ResidentViewRelay -Force
  try {
    Copy-Item -Path (Join-Path $servicePublish "*") -Destination (Join-Path $InstallDirectory "Service") -Recurse -Force
    $settingsBackup | Set-Content -LiteralPath $settingsPath -Encoding UTF8
    $settings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
    $settings.Relay | Add-Member -NotePropertyName MobileSecureBindAddress -NotePropertyValue $MobileAddress -Force
    $settings.Relay | Add-Member -NotePropertyName MobileSecurePort -NotePropertyValue $MobilePort -Force
    $settings.Relay | Add-Member -NotePropertyName MobileSecureCertificateThumbprint -NotePropertyValue $mobileCertificate.Thumbprint -Force
    $settings.Relay | Add-Member -NotePropertyName AllowedMobileIp -NotePropertyValue $AllowedMobileIp -Force
    $settings | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $settingsPath -Encoding UTF8

    Get-NetFirewallRule -DisplayName "ResidentView Mobile HTTPS (xEdge)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName "ResidentView Mobile HTTPS (xEdge)" -Direction Inbound -Action Allow `
      -Protocol TCP -LocalAddress $MobileAddress -LocalPort $MobilePort -RemoteAddress $AllowedMobileIp `
      -InterfaceAlias $MobileInterfaceAlias -Profile Any | Out-Null
    Set-NetIPInterface -InterfaceAlias $MobileInterfaceAlias -Forwarding Disabled
    Start-Service ResidentViewRelay
  }
  catch {
    if ((Get-Service ResidentViewRelay -ErrorAction SilentlyContinue).Status -ne "Running") {
      Start-Service ResidentViewRelay -ErrorAction SilentlyContinue
    }
    throw
  }

  Start-Sleep -Seconds 2
  $service = Get-Service ResidentViewRelay
  $listener = Get-NetTCPConnection -State Listen -LocalAddress $MobileAddress -LocalPort $MobilePort -ErrorAction SilentlyContinue
  if ($service.Status -ne "Running" -or -not $listener) { throw "Relay did not start listening on ${MobileAddress}:$MobilePort." }

  $certificateDirectory = Join-Path $InstallDirectory "Certificates"
  $caDer = Join-Path $certificateDirectory "relay-ca.der"
  if (-not (Test-Path -LiteralPath $caDer)) { Export-Certificate -Cert $root -FilePath $caDer | Out-Null }
  @(
    "SUCCESS"
    "URL=https://${MobileAddress}:$MobilePort"
    "ALLOWED_MOBILE_IP=$AllowedMobileIp"
    "SERVER_CERT_THUMBPRINT=$($mobileCertificate.Thumbprint)"
    "CA_CERTIFICATE=$caDer"
    "COMPLETED_AT=$([DateTimeOffset]::Now.ToString('O'))"
  ) | Set-Content -LiteralPath $resultPath -Encoding UTF8
}
catch {
  @("FAILED", "ERROR=$($_.Exception.Message)", "FAILED_AT=$([DateTimeOffset]::Now.ToString('O'))") |
    Set-Content -LiteralPath $resultPath -Encoding UTF8
  throw
}
