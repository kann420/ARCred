import { getAddress, isAddress, type Address, type Hex } from "viem";
import { z } from "zod";

const zeroAddress = "0x0000000000000000000000000000000000000000";

const privateKeySchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, "Expected a 32-byte hex private key")
  .refine((value) => !/^0x0{64}$/i.test(value), "RISK_SIGNER_PRIVATE_KEY must not be the zero placeholder")
  .transform((value) => value as Hex);

const addressSchema = z
  .string()
  .refine((value) => isAddress(value), "Expected an EVM address")
  .transform((value) => getAddress(value) as Address);

const nonZeroAddressSchema = addressSchema.refine((value) => value !== zeroAddress, "Address must not be zero");

const positiveIntegerEnvSchema = z
  .string()
  .regex(/^\d+$/, "Expected a positive integer")
  .transform((value) => Number(value))
  .refine((value) => Number.isSafeInteger(value) && value > 0, "Expected a safe positive integer");

const feeBpsSchema = z
  .string()
  .regex(/^\d+$/, "Expected fee basis points")
  .transform((value) => Number(value))
  .refine((value) => Number.isSafeInteger(value) && value >= 0 && value <= 10_000, "Fee must be 0-10000 bps");

const portSchema = z
  .string()
  .regex(/^\d+$/, "Expected a TCP port")
  .transform((value) => Number(value))
  .refine((value) => Number.isSafeInteger(value) && value >= 1 && value <= 65_535, "Port must be 1-65535");

const defaultAllowedOrigins = ["http://localhost:3000", "http://127.0.0.1:3000"];

const allowedOriginsSchema = z
  .string()
  .optional()
  .transform((value) =>
    value === undefined
      ? defaultAllowedOrigins
      : value
          .split(",")
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0)
  );

const envSchema = z
  .object({
    RISK_SIGNER_PRIVATE_KEY: privateKeySchema,
    RISK_CHAIN_ID: positiveIntegerEnvSchema.optional(),
    ARC_CHAIN_ID: positiveIntegerEnvSchema.optional(),
    NEXT_PUBLIC_ARC_CHAIN_ID: positiveIntegerEnvSchema.optional(),
    RISK_REPORT_VERIFIER_ADDRESS: nonZeroAddressSchema,
    RISK_REPORT_DURATION_SECONDS: positiveIntegerEnvSchema,
    RISK_REPORT_TTL_SECONDS: positiveIntegerEnvSchema,
    RISK_FEE_BPS: feeBpsSchema,
    RISK_HOST: z.string().min(1).default("127.0.0.1"),
    RISK_PORT: portSchema.default(8787),
    RISK_ALLOWED_ORIGINS: allowedOriginsSchema
  })
  .superRefine((value, context) => {
    if (value.RISK_CHAIN_ID === undefined && value.ARC_CHAIN_ID === undefined && value.NEXT_PUBLIC_ARC_CHAIN_ID === undefined) {
      context.addIssue({
        code: "custom",
        path: ["RISK_CHAIN_ID"],
        message: "Set RISK_CHAIN_ID, ARC_CHAIN_ID, or NEXT_PUBLIC_ARC_CHAIN_ID"
      });
    }
  });

export type RiskServiceConfig = {
  signerPrivateKey: Hex;
  chainId: number;
  verifierAddress: Address;
  reportDurationSeconds: number;
  reportTtlSeconds: number;
  feeBps: number;
  host: string;
  port: number;
  allowedOrigins: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RiskServiceConfig {
  const parsed = envSchema.parse(env);
  const chainId = parsed.RISK_CHAIN_ID ?? parsed.ARC_CHAIN_ID ?? parsed.NEXT_PUBLIC_ARC_CHAIN_ID;

  if (chainId === undefined) {
    throw new Error("Missing risk-service chain ID");
  }

  return {
    signerPrivateKey: parsed.RISK_SIGNER_PRIVATE_KEY,
    chainId,
    verifierAddress: parsed.RISK_REPORT_VERIFIER_ADDRESS,
    reportDurationSeconds: parsed.RISK_REPORT_DURATION_SECONDS,
    reportTtlSeconds: parsed.RISK_REPORT_TTL_SECONDS,
    feeBps: parsed.RISK_FEE_BPS,
    host: parsed.RISK_HOST,
    port: parsed.RISK_PORT,
    allowedOrigins: parsed.RISK_ALLOWED_ORIGINS
  };
}

export function formatConfigError(error: unknown): Array<{ path: string; message: string }> {
  if (!(error instanceof z.ZodError)) {
    return [{ path: "config", message: "Invalid configuration" }];
  }

  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "config",
    message: issue.message
  }));
}
