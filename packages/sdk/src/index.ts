import type { Address, Hex, PublicClient } from "viem";
import { formatUnits, getAddress, isAddress, parseUnits } from "viem";
import {
  agentRegistryAdapterAbi,
  creditVaultAbi,
  erc20Abi,
  jobReceivableManagerAbi,
  mockErc8183JobEscrowAbi,
  riskReportDomain,
  riskReportTypes,
} from "@arcred/config";
import { z } from "zod";

export const usdcDecimals = 6;

export const addressSchema = z.string().refine(isAddress, "Invalid EVM address").transform((value) => getAddress(value));
export const uintStringSchema = z.string().regex(/^\d+$/, "Expected an unsigned integer string");

export const riskReportRequestSchema = z.object({
  agent: addressSchema,
  borrower: addressSchema,
  jobId: z.string().regex(/^0x[a-fA-F0-9]{64}$/, "Expected bytes32 job id") as z.ZodType<Hex>,
  token: addressSchema,
  receivableAmount: uintStringSchema,
  requestedAdvance: uintStringSchema.optional(),
  durationSeconds: z.number().int().positive().max(90 * 24 * 60 * 60),
  agentMetrics: z.object({
    completedJobs: z.number().int().nonnegative(),
    defaults: z.number().int().nonnegative(),
  }),
});

export const riskReportSchema = z.object({
  signer: addressSchema,
  agent: addressSchema,
  borrower: addressSchema,
  jobId: z.string().regex(/^0x[a-fA-F0-9]{64}$/) as z.ZodType<Hex>,
  token: addressSchema,
  receivableAmount: uintStringSchema,
  principal: uintStringSchema,
  fee: uintStringSchema,
  maxLtvBps: uintStringSchema,
  duration: uintStringSchema,
  expiresAt: uintStringSchema,
  nonce: z.string().regex(/^0x[a-fA-F0-9]{64}$/) as z.ZodType<Hex>,
});

export const riskReportResponseSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  score: z.object({
    decision: z.enum(["approve", "reject"]),
    tier: z.string(),
    reason: z.string(),
    maxLtvBps: z.number().int().nonnegative().max(10_000),
  }),
  maxAdvanceAmount: uintStringSchema,
  requestedAdvanceAmount: uintStringSchema.optional(),
  signer: addressSchema.optional(),
  signature: z.string().regex(/^0x[a-fA-F0-9]+$/).optional() as z.ZodOptional<z.ZodType<Hex>>,
  digest: z.string().regex(/^0x[a-fA-F0-9]{64}$/).optional() as z.ZodOptional<z.ZodType<Hex>>,
  report: riskReportSchema.optional(),
  eip712: z
    .object({
      domain: z.record(z.string(), z.unknown()),
      types: z.record(z.string(), z.array(z.record(z.string(), z.string()))),
      primaryType: z.literal("RiskReport"),
    })
    .optional(),
});

export type RiskReportRequest = z.input<typeof riskReportRequestSchema>;
export type RiskReport = z.infer<typeof riskReportSchema>;
export type RiskReportResponse = z.infer<typeof riskReportResponseSchema>;

export const receivableStatusLabels = [
  "Unregistered",
  "Escrowed",
  "Approved",
  "Financed",
  "Settled",
  "Defaulted",
  "Cancelled",
] as const;

export const loanStatusLabels = ["None", "Active", "Repaid", "Defaulted"] as const;
export const agentStatusLabels = ["Unregistered", "Active", "Suspended"] as const;
export const mockJobStatusLabels = ["None", "Funded", "Approved", "Settled", "Cancelled"] as const;

export type RiskReportContractArgs = {
  signer: Address;
  agent: Address;
  borrower: Address;
  jobId: Hex;
  token: Address;
  receivableAmount: bigint;
  principal: bigint;
  fee: bigint;
  maxLtvBps: bigint;
  duration: bigint;
  expiresAt: bigint;
  nonce: Hex;
};

export function parseUsdc(value: string): bigint {
  return parseUnits(value, usdcDecimals);
}

export function formatUsdc(value: bigint): string {
  return formatUnits(value, usdcDecimals);
}

export function formatUsdcDisplay(value: bigint): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(formatUsdc(value)));
}

export async function requestRiskReport(baseUrl: string, input: RiskReportRequest): Promise<RiskReportResponse> {
  const response = await fetch(new URL("/risk/report", baseUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });

  const json = await response.json();
  const parsed = riskReportResponseSchema.parse(json);
  if (!response.ok && parsed.decision === "approve") {
    throw new Error("Risk service returned an inconsistent approval decision");
  }
  return parsed;
}

export function buildRiskTypedData(chainId: number, verifier: Address, report: RiskReport) {
  return {
    domain: riskReportDomain(chainId, verifier),
    types: riskReportTypes,
    primaryType: "RiskReport",
    message: {
      signer: report.signer,
      agent: report.agent,
      borrower: report.borrower,
      jobId: report.jobId,
      token: report.token,
      receivableAmount: BigInt(report.receivableAmount),
      principal: BigInt(report.principal),
      fee: BigInt(report.fee),
      maxLtvBps: BigInt(report.maxLtvBps),
      duration: BigInt(report.duration),
      expiresAt: BigInt(report.expiresAt),
      nonce: report.nonce,
    },
  } as const;
}

export function toRiskReportContractArgs(report: RiskReport): RiskReportContractArgs {
  return {
    signer: report.signer,
    agent: report.agent,
    borrower: report.borrower,
    jobId: report.jobId,
    token: report.token,
    receivableAmount: BigInt(report.receivableAmount),
    principal: BigInt(report.principal),
    fee: BigInt(report.fee),
    maxLtvBps: BigInt(report.maxLtvBps),
    duration: BigInt(report.duration),
    expiresAt: BigInt(report.expiresAt),
    nonce: report.nonce,
  };
}

export function buildErc20ApproveCall(token: Address, spender: Address, amount: bigint) {
  return {
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [spender, amount],
  } as const;
}

export function buildCreditVaultDepositCall(creditVault: Address, amount: bigint, receiver?: Address) {
  return {
    address: creditVault,
    abi: creditVaultAbi,
    functionName: "deposit",
    args: receiver === undefined ? [amount] : [amount, receiver],
  } as const;
}

export function buildCreditVaultFinanceReceivableCall(creditVault: Address, report: RiskReport, signature: Hex) {
  return {
    address: creditVault,
    abi: creditVaultAbi,
    functionName: "financeReceivable",
    args: [toRiskReportContractArgs(report), signature],
  } as const;
}

export function buildRegisterAgentCall(agentRegistry: Address, agentId: Hex, metadataURI: string) {
  return {
    address: agentRegistry,
    abi: agentRegistryAdapterAbi,
    functionName: "registerAgent",
    args: [agentId, metadataURI],
  } as const;
}

export function buildCreateAndFundMockJobCall(escrow: Address, jobId: Hex, agent: Address, token: Address, amount: bigint) {
  return {
    address: escrow,
    abi: mockErc8183JobEscrowAbi,
    functionName: "createAndFundJob",
    args: [jobId, agent, token, amount],
  } as const;
}

export function buildApproveMockJobCall(escrow: Address, jobId: Hex, approvedAmount?: bigint) {
  return {
    address: escrow,
    abi: mockErc8183JobEscrowAbi,
    functionName: "approveJob",
    args: approvedAmount === undefined ? [jobId] : [jobId, approvedAmount],
  } as const;
}

export function buildSettleMockJobCall(escrow: Address, jobId: Hex) {
  return {
    address: escrow,
    abi: mockErc8183JobEscrowAbi,
    functionName: "settleJob",
    args: [jobId],
  } as const;
}

export async function getErc20Balance(client: PublicClient, token: Address, account: Address) {
  return client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account],
  });
}

export async function getErc20Allowance(client: PublicClient, token: Address, owner: Address, spender: Address) {
  return client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, spender],
  });
}

export async function hasErc20Allowance(
  client: PublicClient,
  token: Address,
  owner: Address,
  spender: Address,
  amount: bigint,
) {
  return (await getErc20Allowance(client, token, owner, spender)) >= amount;
}

export async function getVaultStats(client: PublicClient, creditVault: Address) {
  const [availableAssets, totalAssets, totalShares, totalPrincipalOutstanding, totalRepaymentExpected] = await Promise.all([
    client.readContract({ address: creditVault, abi: creditVaultAbi, functionName: "availableAssets" }),
    client.readContract({ address: creditVault, abi: creditVaultAbi, functionName: "totalAssets" }),
    client.readContract({ address: creditVault, abi: creditVaultAbi, functionName: "totalShares" }),
    client.readContract({ address: creditVault, abi: creditVaultAbi, functionName: "totalPrincipalOutstanding" }),
    client.readContract({ address: creditVault, abi: creditVaultAbi, functionName: "totalRepaymentExpected" }),
  ]);

  return {
    availableAssets,
    totalAssets,
    totalShares,
    totalPrincipalOutstanding,
    totalRepaymentExpected,
  };
}

export async function getVaultShareBalance(client: PublicClient, creditVault: Address, owner: Address) {
  return client.readContract({
    address: creditVault,
    abi: creditVaultAbi,
    functionName: "shareBalanceOf",
    args: [owner],
  });
}

export async function getLoan(client: PublicClient, creditVault: Address, jobId: Hex) {
  return client.readContract({
    address: creditVault,
    abi: creditVaultAbi,
    functionName: "getLoan",
    args: [jobId],
  });
}

export async function getReceivable(client: PublicClient, manager: Address, jobId: Hex) {
  return client.readContract({
    address: manager,
    abi: jobReceivableManagerAbi,
    functionName: "getReceivable",
    args: [jobId],
  });
}

export async function isApprovedEscrow(client: PublicClient, manager: Address, escrow: Address) {
  return client.readContract({
    address: manager,
    abi: jobReceivableManagerAbi,
    functionName: "approvedEscrows",
    args: [escrow],
  });
}

export async function isCreditVaultApproved(client: PublicClient, manager: Address, creditVault: Address) {
  return client.readContract({
    address: manager,
    abi: jobReceivableManagerAbi,
    functionName: "creditVaults",
    args: [creditVault],
  });
}

export async function getAgent(client: PublicClient, agentRegistry: Address, agent: Address) {
  return client.readContract({
    address: agentRegistry,
    abi: agentRegistryAdapterAbi,
    functionName: "getAgent",
    args: [agent],
  });
}

export async function getAgentId(client: PublicClient, agentRegistry: Address, agent: Address) {
  return client.readContract({
    address: agentRegistry,
    abi: agentRegistryAdapterAbi,
    functionName: "agentIdOf",
    args: [agent],
  });
}

export async function isRegisteredAgent(client: PublicClient, agentRegistry: Address, agent: Address) {
  return client.readContract({
    address: agentRegistry,
    abi: agentRegistryAdapterAbi,
    functionName: "isRegisteredAgent",
    args: [agent],
  });
}

export async function getAgentAddressById(client: PublicClient, agentRegistry: Address, agentId: Hex) {
  return client.readContract({
    address: agentRegistry,
    abi: agentRegistryAdapterAbi,
    functionName: "agentAddressById",
    args: [agentId],
  });
}

export async function getMockJob(client: PublicClient, escrow: Address, jobId: Hex) {
  const [payer, agent, token, amount, approvedAmount, status] = await client.readContract({
    address: escrow,
    abi: mockErc8183JobEscrowAbi,
    functionName: "jobs",
    args: [jobId],
  });

  return { payer, agent, token, amount, approvedAmount, status };
}

export async function getMockEscrowReceivableManager(client: PublicClient, escrow: Address) {
  return client.readContract({
    address: escrow,
    abi: mockErc8183JobEscrowAbi,
    functionName: "receivableManager",
  });
}
