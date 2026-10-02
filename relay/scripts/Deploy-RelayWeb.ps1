param(
  [Parameter(Mandatory=$true)][string]$WebRoot,
  [string]$InstallDirectory = "$env:ProgramFiles\ResidentView Relay"
)
$ErrorActionPreference = "Stop"
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this script as Administrator."
}
$source = (Resolve-Path $WebRoot).Path
$target = Join-Path $InstallDirectory "Service\wwwroot"
$resultPath = Join-Path $env:ProgramData "ResidentView Relay\web-deploy-result.txt"
try {
  foreach ($required in @("index.html","app.js","app.css","record-format.js","mobile-vitals.js","sw.js")) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $required))) { throw "Missing web asset: $required" }
  }
  $service = Get-Service ResidentViewRelay
  if ($service.Status -ne [System.ServiceProcess.ServiceControllerStatus]::Stopped) {
    Stop-Service ResidentViewRelay -Force -NoWait
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    do {
      Start-Sleep -Milliseconds 250
      $service.Refresh()
    } while ($service.Status -ne [System.ServiceProcess.ServiceControllerStatus]::Stopped -and [DateTime]::UtcNow -lt $deadline)
    if ($service.Status -ne [System.ServiceProcess.ServiceControllerStatus]::Stopped) {
      $serviceProcessId = [int](Get-CimInstance Win32_Service -Filter "Name='ResidentViewRelay'").ProcessId
      if ($serviceProcessId -gt 0) { Stop-Process -Id $serviceProcessId -Force }
      $service.WaitForStatus([System.ServiceProcess.ServiceControllerStatus]::Stopped, [TimeSpan]::FromSeconds(5))
    }
  }
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Copy-Item -Path (Join-Path $source "*") -Destination $target -Recurse -Force
  Start-Service ResidentViewRelay
  Start-Sleep -Seconds 2
  if ((Get-Service ResidentViewRelay).Status -ne "Running") { throw "ResidentViewRelay did not restart." }
  @("SUCCESS","DEPLOYED_AT=$([DateTimeOffset]::Now.ToString('O'))","SOURCE=$source","TARGET=$target") |
    Set-Content -LiteralPath $resultPath -Encoding UTF8
}
catch {
  Start-Service ResidentViewRelay -ErrorAction SilentlyContinue
  @("FAILED","ERROR=$($_.Exception.Message)","FAILED_AT=$([DateTimeOffset]::Now.ToString('O'))") |
    Set-Content -LiteralPath $resultPath -Encoding UTF8
  throw
}
