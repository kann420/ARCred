param(
  [string]$RpcUrl = $env:ARC_TESTNET_RPC_URL,
  [string]$PrivateKey = $env:DEPLOYER_PRIVATE_KEY,
  [string]$Owner = $env:DEPLOYER_ADDRESS,
  [string]$RiskSigner = $env:RISK_SIGNER_ADDRESS,
  [string]$Usdc = "0x3600000000000000000000000000000000000000",
  [switch]$DeployMockEscrow
)

$ErrorActionPreference = "Stop"

if (-not $RpcUrl) { throw "ARC_TESTNET_RPC_URL is required." }
if (-not $PrivateKey) { throw "DEPLOYER_PRIVATE_KEY is required in the environment, not in committed files." }
if (-not $Owner) { throw "DEPLOYER_ADDRESS is required." }
if (-not $RiskSigner) { throw "RISK_SIGNER_ADDRESS is required." }

Push-Location (Join-Path $PSScriptRoot "..\packages\contracts")
try {
  function Deploy-Contract {
    param(
      [string]$Contract,
      [string[]]$ConstructorArgs
    )

    $json = forge create $Contract --broadcast --rpc-url $RpcUrl --private-key $PrivateKey --json --constructor-args @ConstructorArgs
    $parsed = $json | ConvertFrom-Json
    if (-not $parsed.deployedTo) {
      throw "Deployment failed for $Contract"
    }
    return $parsed.deployedTo
  }

  $registry = Deploy-Contract "src/AgentRegistryAdapter.sol:AgentRegistryAdapter" @($Owner)
  $receivables = Deploy-Contract "src/JobReceivableManager.sol:JobReceivableManager" @($Owner, $registry)
  $verifier = Deploy-Contract "src/RiskReportVerifier.sol:RiskReportVerifier" @($Owner, $RiskSigner)
  $vault = Deploy-Contract "src/CreditVault.sol:CreditVault" @($Owner, $Usdc, $receivables, $verifier)

  $mockEscrow = $null
  if ($DeployMockEscrow) {
    $mockEscrow = Deploy-Contract "src/MockERC8183JobEscrow.sol:MockERC8183JobEscrow" @($receivables)
  }

  cast send $receivables "setCreditVault(address,bool)" $vault true --rpc-url $RpcUrl --private-key $PrivateKey | Out-Null
  if ($mockEscrow) {
    cast send $receivables "setApprovedEscrow(address,bool)" $mockEscrow true --rpc-url $RpcUrl --private-key $PrivateKey | Out-Null
  }

  $deployment = [ordered]@{
    network = "arcTestnet"
    chainId = 5042002
    usdc = $Usdc
    agentRegistryAdapter = $registry
    jobReceivableManager = $receivables
    riskReportVerifier = $verifier
    creditVault = $vault
    mockErc8183JobEscrow = $mockEscrow
  }

  $deployment | ConvertTo-Json -Depth 4
}
finally {
  Pop-Location
}
