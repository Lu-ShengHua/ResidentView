$ErrorActionPreference = "Stop"
if (Get-Service -Name "ResidentViewRelay" -ErrorAction SilentlyContinue) { Stop-Service ResidentViewRelay -Force; sc.exe delete ResidentViewRelay | Out-Null }
Get-NetFirewallRule -DisplayName "ResidentView Relay Agent mTLS" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Write-Host "Service and firewall rule removed. Encrypted relay data and certificates were retained for recovery."
