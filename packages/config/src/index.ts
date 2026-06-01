import type { Address } from "viem";
import { defineChain } from "viem";

export const zeroAddress = "0x0000000000000000000000000000000000000000" as const;

export const arcTestnet = defineChain({
  id: 5_042_002,
  name: "Arc Testnet",
  nativeCurrency: {
    name: "USDC",
    symbol: "USDC",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.testnet.arc.network"],
      webSocket: ["wss://rpc.testnet.arc.network"],
    },
  },
  blockExplorers: {
    default: {
      name: "Arcscan",
      url: "https://testnet.arcscan.app",
    },
  },
  testnet: true,
});

export const arcUsdcAddress = "0x3600000000000000000000000000000000000000" as const satisfies Address;

export const erc8004Addresses = {
  identityRegistry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  reputationRegistry: "0x8004B663056A597Dffe9eCcC1965A193B7388713",
  validationRegistry: "0x8004Cb1BF31DAf7788923b405b754f57acEB4272",
} as const satisfies Record<string, Address>;

export const appKitFeatureFlags = {
  send: false,
  bridge: false,
  swap: false,
  unifiedBalance: false,
} as const;

export type ArCredDeployment = {
  mockUsdc: Address;
  agentRegistryAdapter: Address;
  jobReceivableManager: Address;
  riskReportVerifier: Address;
  creditVault: Address;
  mockErc8183JobEscrow: Address;
};

export const localDeployment = {
  mockUsdc: zeroAddress,
  agentRegistryAdapter: zeroAddress,
  jobReceivableManager: zeroAddress,
  riskReportVerifier: zeroAddress,
  creditVault: zeroAddress,
  mockErc8183JobEscrow: zeroAddress,
} as const satisfies ArCredDeployment;

export const arcTestnetDeployment = {
  mockUsdc: zeroAddress,
  agentRegistryAdapter: "0x0f0926A34595d7477e9b2fB6dFEE6FCB43f0C9CE",
  jobReceivableManager: "0x2F01E343d23418633182675F29ab11DB0A943818",
  riskReportVerifier: "0x8cA268A3327D6f5F97F6E7118246c16D7c6526E9",
  creditVault: "0x71946D74a6fFfE9392A36FA8a95715b35614eAfe",
  mockErc8183JobEscrow: "0x59ED0EF190191CdF22145bc4d919127f8DB8AD3a",
} as const satisfies ArCredDeployment;

export const riskReportTypes = {
  RiskReport: [
    { name: "signer", type: "address" },
    { name: "agent", type: "address" },
    { name: "borrower", type: "address" },
    { name: "jobId", type: "bytes32" },
    { name: "token", type: "address" },
    { name: "receivableAmount", type: "uint256" },
    { name: "principal", type: "uint256" },
    { name: "fee", type: "uint256" },
    { name: "maxLtvBps", type: "uint256" },
    { name: "duration", type: "uint64" },
    { name: "expiresAt", type: "uint64" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const riskReportDomain = (chainId: number, verifyingContract: Address) =>
  ({
    name: "ArCredRiskReportVerifier",
    version: "1",
    chainId,
    verifyingContract,
  }) as const;

export const riskReportAbiComponents = [
  { name: "signer", type: "address" },
  { name: "agent", type: "address" },
  { name: "borrower", type: "address" },
  { name: "jobId", type: "bytes32" },
  { name: "token", type: "address" },
  { name: "receivableAmount", type: "uint256" },
  { name: "principal", type: "uint256" },
  { name: "fee", type: "uint256" },
  { name: "maxLtvBps", type: "uint256" },
  { name: "duration", type: "uint64" },
  { name: "expiresAt", type: "uint64" },
  { name: "nonce", type: "bytes32" },
] as const;

export const receivableAbiComponents = [
  { name: "jobId", type: "bytes32" },
  { name: "payer", type: "address" },
  { name: "agent", type: "address" },
  { name: "token", type: "address" },
  { name: "escrow", type: "address" },
  { name: "vault", type: "address" },
  { name: "escrowedAmount", type: "uint256" },
  { name: "approvedAmount", type: "uint256" },
  { name: "principal", type: "uint256" },
  { name: "fee", type: "uint256" },
  { name: "registeredAt", type: "uint64" },
  { name: "financedAt", type: "uint64" },
  { name: "dueAt", type: "uint64" },
  { name: "status", type: "uint8" },
] as const;

export const loanAbiComponents = [
  { name: "jobId", type: "bytes32" },
  { name: "borrower", type: "address" },
  { name: "agent", type: "address" },
  { name: "riskSigner", type: "address" },
  { name: "principal", type: "uint256" },
  { name: "fee", type: "uint256" },
  { name: "repaidAmount", type: "uint256" },
  { name: "financedAt", type: "uint64" },
  { name: "dueAt", type: "uint64" },
  { name: "riskDigest", type: "bytes32" },
  { name: "status", type: "uint8" },
] as const;

export const agentRecordAbiComponents = [
  { name: "agentId", type: "bytes32" },
  { name: "status", type: "uint8" },
  { name: "metadataURI", type: "string" },
  { name: "registeredAt", type: "uint64" },
] as const;

export const mockJobAbiComponents = [
  { name: "payer", type: "address" },
  { name: "agent", type: "address" },
  { name: "token", type: "address" },
  { name: "amount", type: "uint256" },
  { name: "approvedAmount", type: "uint256" },
  { name: "status", type: "uint8" },
] as const;

export const erc20Abi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

export const creditVaultAbi = [
  {
    type: "function",
    name: "asset",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "deposit",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [{ name: "shares", type: "uint256" }],
  },
  {
    type: "function",
    name: "deposit",
    stateMutability: "nonpayable",
    inputs: [
      { name: "amount", type: "uint256" },
      { name: "receiver", type: "address" },
    ],
    outputs: [{ name: "shares", type: "uint256" }],
  },
  {
    type: "function",
    name: "withdraw",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [{ name: "shares", type: "uint256" }],
  },
  {
    type: "function",
    name: "financeReceivable",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "report",
        type: "tuple",
        components: riskReportAbiComponents,
      },
      { name: "signature", type: "bytes" },
    ],
    outputs: [{ name: "riskDigest", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getLoan",
    stateMutability: "view",
    inputs: [{ name: "jobId", type: "bytes32" }],
    outputs: [{ name: "", type: "tuple", components: loanAbiComponents }],
  },
  {
    type: "function",
    name: "availableAssets",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalAssets",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalShares",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "shareBalanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalRepaymentExpected",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalPrincipalOutstanding",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "previewDeposit",
    stateMutability: "view",
    inputs: [{ name: "assets", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "previewWithdraw",
    stateMutability: "view",
    inputs: [{ name: "assets", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "previewRedeem",
    stateMutability: "view",
    inputs: [{ name: "shares", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "event",
    name: "Deposit",
    inputs: [
      { name: "caller", type: "address", indexed: true },
      { name: "owner", type: "address", indexed: true },
      { name: "assets", type: "uint256", indexed: false },
      { name: "shares", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "ReceivableFinanced",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "borrower", type: "address", indexed: true },
      { name: "agent", type: "address", indexed: true },
      { name: "principal", type: "uint256", indexed: false },
      { name: "fee", type: "uint256", indexed: false },
      { name: "dueAt", type: "uint64", indexed: false },
      { name: "riskDigest", type: "bytes32", indexed: false },
      { name: "riskSigner", type: "address", indexed: false },
    ],
  },
  {
    type: "event",
    name: "RepaymentRecorded",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
      { name: "previousStatus", type: "uint8", indexed: false },
    ],
  },
] as const;

export const jobReceivableManagerAbi = [
  {
    type: "function",
    name: "agentRegistry",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "approvedEscrows",
    stateMutability: "view",
    inputs: [{ name: "escrow", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "creditVaults",
    stateMutability: "view",
    inputs: [{ name: "vault", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "getReceivable",
    stateMutability: "view",
    inputs: [{ name: "jobId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: receivableAbiComponents,
      },
    ],
  },
  {
    type: "event",
    name: "ReceivableEscrowed",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "payer", type: "address", indexed: true },
      { name: "agent", type: "address", indexed: true },
      { name: "token", type: "address", indexed: false },
      { name: "escrow", type: "address", indexed: false },
      { name: "escrowedAmount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "ReceivableApproved",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "payer", type: "address", indexed: true },
      { name: "agent", type: "address", indexed: true },
      { name: "token", type: "address", indexed: false },
      { name: "approvedAmount", type: "uint256", indexed: false },
      { name: "escrow", type: "address", indexed: false },
    ],
  },
  {
    type: "event",
    name: "ReceivableFinanced",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "vault", type: "address", indexed: true },
      { name: "borrower", type: "address", indexed: true },
      { name: "principal", type: "uint256", indexed: false },
      { name: "fee", type: "uint256", indexed: false },
      { name: "dueAt", type: "uint64", indexed: false },
    ],
  },
  {
    type: "event",
    name: "ReceivableSettled",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "vault", type: "address", indexed: true },
      { name: "settlementAmount", type: "uint256", indexed: false },
      { name: "vaultPayment", type: "uint256", indexed: false },
      { name: "agentPayout", type: "uint256", indexed: false },
    ],
  },
] as const;

export const agentRegistryAdapterAbi = [
  {
    type: "function",
    name: "registerAgent",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agentId", type: "bytes32" },
      { name: "metadataURI", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "registerAgentFor",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agent", type: "address" },
      { name: "agentId", type: "bytes32" },
      { name: "metadataURI", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "updateMetadataURI",
    stateMutability: "nonpayable",
    inputs: [{ name: "metadataURI", type: "string" }],
    outputs: [],
  },
  {
    type: "function",
    name: "setAgentStatus",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agent", type: "address" },
      { name: "status", type: "uint8" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "agentAddressById",
    stateMutability: "view",
    inputs: [{ name: "agentId", type: "bytes32" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "agentIdOf",
    stateMutability: "view",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getAgent",
    stateMutability: "view",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [{ name: "", type: "tuple", components: agentRecordAbiComponents }],
  },
  {
    type: "function",
    name: "isRegisteredAgent",
    stateMutability: "view",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "event",
    name: "AgentRegistered",
    inputs: [
      { name: "agent", type: "address", indexed: true },
      { name: "agentId", type: "bytes32", indexed: true },
      { name: "metadataURI", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "AgentMetadataUpdated",
    inputs: [
      { name: "agent", type: "address", indexed: true },
      { name: "metadataURI", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "AgentStatusUpdated",
    inputs: [
      { name: "agent", type: "address", indexed: true },
      { name: "status", type: "uint8", indexed: false },
    ],
  },
] as const;

export const mockErc8183JobEscrowAbi = [
  {
    type: "function",
    name: "createAndFundJob",
    stateMutability: "nonpayable",
    inputs: [
      { name: "jobId", type: "bytes32" },
      { name: "agent", type: "address" },
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "approveJob",
    stateMutability: "nonpayable",
    inputs: [{ name: "jobId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "approveJob",
    stateMutability: "nonpayable",
    inputs: [
      { name: "jobId", type: "bytes32" },
      { name: "approvedAmount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "settleJob",
    stateMutability: "nonpayable",
    inputs: [{ name: "jobId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "jobs",
    stateMutability: "view",
    inputs: [{ name: "jobId", type: "bytes32" }],
    outputs: mockJobAbiComponents,
  },
  {
    type: "function",
    name: "receivableManager",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "event",
    name: "MockJobFunded",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "payer", type: "address", indexed: true },
      { name: "agent", type: "address", indexed: true },
      { name: "token", type: "address", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "MockJobApproved",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "approvedAmount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "MockJobSettled",
    inputs: [
      { name: "jobId", type: "bytes32", indexed: true },
      { name: "settlementAmount", type: "uint256", indexed: false },
      { name: "payerRefund", type: "uint256", indexed: false },
    ],
  },
] as const;

export const riskReportVerifierAbi = [
  {
    type: "function",
    name: "verify",
    stateMutability: "view",
    inputs: [
      {
        name: "report",
        type: "tuple",
        components: riskReportAbiComponents,
      },
      { name: "signature", type: "bytes" },
    ],
    outputs: [
      { name: "signer", type: "address" },
      { name: "digest", type: "bytes32" },
    ],
  },
] as const;
