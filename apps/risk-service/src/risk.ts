import { randomBytes } from "crypto";
import { getAddress, hashTypedData, isAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";
import type { RiskServiceConfig } from "./config.js";
import { riskReportDomain, riskReportTypes, serializeRiskReport, type RiskReportMessage } from "./eip712.js";

const uint256Max = (1n << 256n) - 1n;
const basisPoints = 10_000n;

const establishedHistoryJobs = 3;
const establishedMaxLtvBps = 8_000;
const thinHistoryMaxLtvBps = 5_000;
const noHistoryMaxLtvBps = 2_500;

const addressSchema = z
  .string()
  .refine((value) => isAddress(value), "Expected an EVM address")
  .transform((value) => getAddress(value) as Address);

const bytes32Schema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, "Expected a 32-byte hex string")
  .transform((value) => value as Hex);

const uint256DecimalSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, "Expected a uint256 decimal string")
  .transform((value) => BigInt(value))
  .refine((value) => value <= uint256Max, "Value exceeds uint256");

const positiveUint256DecimalSchema = uint256DecimalSchema.refine((value) => value > 0n, "Value must be greater than zero");

export const riskReportRequestSchema = z
  .object({
    agent: addressSchema,
    borrower: addressSchema,
    jobId: bytes32Schema,
    token: addressSchema,
    receivableAmount: positiveUint256DecimalSchema,
    requestedAdvance: positiveUint256DecimalSchema.optional(),
    requestedAdvanceAmount: positiveUint256DecimalSchema.optional(),
    durationSeconds: z.number().int().positive().max(90 * 24 * 60 * 60).optional(),
    agentMetrics: z
      .object({
        completedJobs: z.number().int().min(0),
        defaults: z.number().int().min(0)
      })
      .strict()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.requestedAdvance !== undefined && value.requestedAdvanceAmount !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["requestedAdvance"],
        message: "Use requestedAdvance or requestedAdvanceAmount, not both"
      });
    }
  });

export type RiskReportRequest = z.infer<typeof riskReportRequestSchema>;

export type RiskDecision = {
  decision: "approve" | "reject";
  tier: "established" | "thin_history" | "new_agent" | "defaulted";
  reason: string;
  maxLtvBps: number;
};

export type SignedRiskReportResponse = {
  ok: true;
  decision: "approve";
  signer: Address;
  score: RiskDecision;
  maxAdvanceAmount: string;
  report: ReturnType<typeof serializeRiskReport>;
  signature: Hex;
  digest: Hex;
  eip712: {
    domain: ReturnType<typeof riskReportDomain>;
    primaryType: "RiskReport";
    types: typeof riskReportTypes;
  };
};

export type RejectedRiskReportResponse = {
  ok: false;
  decision: "reject";
  score: RiskDecision;
  maxAdvanceAmount: string;
  requestedAdvanceAmount?: string;
};

export type RiskReportResult =
  | { statusCode: 200; body: SignedRiskReportResponse }
  | { statusCode: 422; body: RejectedRiskReportResponse };

export function scoreAgent(metrics: RiskReportRequest["agentMetrics"]): RiskDecision {
  if (metrics.defaults > 0) {
    return {
      decision: "reject",
      tier: "defaulted",
      reason: "AGENT_HAS_DEFAULTS",
      maxLtvBps: 0
    };
  }

  if (metrics.completedJobs >= establishedHistoryJobs) {
    return {
      decision: "approve",
      tier: "established",
      reason: "ESTABLISHED_HISTORY",
      maxLtvBps: establishedMaxLtvBps
    };
  }

  if (metrics.completedJobs > 0) {
    return {
      decision: "approve",
      tier: "thin_history",
      reason: "THIN_HISTORY",
      maxLtvBps: thinHistoryMaxLtvBps
    };
  }

  return {
    decision: "approve",
    tier: "new_agent",
    reason: "NO_COMPLETED_JOB_HISTORY",
    maxLtvBps: noHistoryMaxLtvBps
  };
}

export async function createRiskReport(
  request: RiskReportRequest,
  config: RiskServiceConfig,
  now: Date = new Date()
): Promise<RiskReportResult> {
  const score = scoreAgent(request.agentMetrics);
  const maxAdvanceAmount = (request.receivableAmount * BigInt(score.maxLtvBps)) / basisPoints;

  if (score.decision === "reject") {
    return {
      statusCode: 422,
      body: {
        ok: false,
        decision: "reject",
        score,
        maxAdvanceAmount: maxAdvanceAmount.toString(),
        requestedAdvanceAmount: requestedAdvanceOf(request)?.toString()
      }
    };
  }

  if (maxAdvanceAmount === 0n) {
    return {
      statusCode: 422,
      body: {
        ok: false,
        decision: "reject",
        score: {
          decision: "reject",
          tier: score.tier,
          reason: "RECEIVABLE_TOO_SMALL_FOR_POLICY",
          maxLtvBps: score.maxLtvBps
        },
        maxAdvanceAmount: "0",
        requestedAdvanceAmount: requestedAdvanceOf(request)?.toString()
      }
    };
  }

  const advanceAmount = requestedAdvanceOf(request) ?? maxAdvanceAmount;

  if (advanceAmount > maxAdvanceAmount) {
    return {
      statusCode: 422,
      body: {
        ok: false,
        decision: "reject",
        score: {
          decision: "reject",
          tier: score.tier,
          reason: "REQUESTED_ADVANCE_EXCEEDS_POLICY",
          maxLtvBps: score.maxLtvBps
        },
        maxAdvanceAmount: maxAdvanceAmount.toString(),
        requestedAdvanceAmount: advanceAmount.toString()
      }
    };
  }

  const feeAmount = (advanceAmount * BigInt(config.feeBps)) / basisPoints;

  if (advanceAmount + feeAmount > request.receivableAmount) {
    return {
      statusCode: 422,
      body: {
        ok: false,
        decision: "reject",
        score: {
          decision: "reject",
          tier: score.tier,
          reason: "ADVANCE_PLUS_FEE_EXCEEDS_RECEIVABLE",
          maxLtvBps: score.maxLtvBps
        },
        maxAdvanceAmount: maxAdvanceAmount.toString(),
        requestedAdvanceAmount: advanceAmount.toString()
      }
    };
  }

  const account = privateKeyToAccount(config.signerPrivateKey);
  const expiry = BigInt(Math.floor(now.getTime() / 1_000) + config.reportTtlSeconds);
  const report: RiskReportMessage = {
    signer: account.address,
    agent: request.agent,
    borrower: request.borrower,
    jobId: request.jobId,
    token: request.token,
    receivableAmount: request.receivableAmount,
    principal: advanceAmount,
    fee: feeAmount,
    maxLtvBps: BigInt(score.maxLtvBps),
    duration: BigInt(request.durationSeconds ?? config.reportDurationSeconds),
    expiresAt: expiry,
    nonce: randomBytes32()
  };

  const domain = riskReportDomain(config.chainId, config.verifierAddress);
  const signature = await account.signTypedData({
    domain,
    types: riskReportTypes,
    primaryType: "RiskReport",
    message: report
  });
  const digest = hashTypedData({
    domain,
    types: riskReportTypes,
    primaryType: "RiskReport",
    message: report
  });

  return {
    statusCode: 200,
    body: {
      ok: true,
      decision: "approve",
      signer: account.address,
      score,
      maxAdvanceAmount: maxAdvanceAmount.toString(),
      report: serializeRiskReport(report),
      signature,
      digest,
      eip712: {
        domain,
        primaryType: "RiskReport",
        types: riskReportTypes
      }
    }
  };
}

function requestedAdvanceOf(request: RiskReportRequest): bigint | undefined {
  return request.requestedAdvance ?? request.requestedAdvanceAmount;
}

function randomBytes32(): Hex {
  while (true) {
    const value = `0x${randomBytes(32).toString("hex")}` as Hex;
    if (!/^0x0{64}$/i.test(value)) {
      return value;
    }
  }
}
