$ErrorActionPreference = "Stop"

Push-Location (Join-Path $PSScriptRoot "..\packages\contracts")
try {
  forge test --match-contract ArCredMvpCreditVaultTest -vv
}
finally {
  Pop-Location
}
