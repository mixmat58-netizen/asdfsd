param(
  [Parameter(Mandatory=$true)][string]$HostIp,
  [Parameter(Mandatory=$true)][string]$SshKey,
  [Parameter(Mandatory=$true)][string]$Domain,
  [Parameter(Mandatory=$true)][string]$Email,
  [string]$SshUser = "ubuntu"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot | Split-Path -Parent
$bundle = Join-Path $env:TEMP "okmess_bundle.tgz"

if (-Not (Test-Path $SshKey)) {
  throw "SSH key not found: $SshKey"
}

Write-Host "Creating bundle..."
if (Test-Path $bundle) { Remove-Item $bundle -Force }

$tarArgs = @(
  "-czf", $bundle,
  "--exclude=.git",
  "--exclude=build",
  "--exclude=dist",
  "--exclude=__pycache__",
  "--exclude=okmess_server/node_modules",
  "--exclude=okmess_server/logs",
  "--exclude=okmess_server/database/database.db",
  "-C", $root,
  "okmess_client",
  "okmess_server"
)
& tar @tarArgs

Write-Host "Uploading files..."
scp -i $SshKey -o StrictHostKeyChecking=accept-new $bundle "${SshUser}@${HostIp}:/tmp/okmess_bundle.tgz"
scp -i $SshKey -o StrictHostKeyChecking=accept-new (Join-Path $root "deploy/oracle/provision.sh") "${SshUser}@${HostIp}:/tmp/provision.sh"

Write-Host "Running remote install..."
ssh -i $SshKey -o StrictHostKeyChecking=accept-new "${SshUser}@${HostIp}" "sudo bash /tmp/provision.sh '$Domain' '$Email'"

Write-Host "Done: https://$Domain"
