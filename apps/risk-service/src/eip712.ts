import type { Address, Hex } from "viem";

export const riskReportEip712Name = "ArCredRiskReportVerifier";
export const riskReportEip712Version = "1";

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
    { name: "nonce", type: "bytes32" }
  ]
} as const;

export type RiskReportMessage = {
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

export function riskReportDomain(chainId: number, verifyingContract: Address) {
  return {
    name: riskReportEip712Name,
    version: riskReportEip712Version,
    chainId,
    verifyingContract
  } as const;
}

export function serializeRiskReport(report: RiskReportMessage) {
  return {
    signer: report.signer,
    agent: report.agent,
    borrower: report.borrower,
    jobId: report.jobId,
    token: report.token,
    receivableAmount: report.receivableAmount.toString(),
    principal: report.principal.toString(),
    fee: report.fee.toString(),
    maxLtvBps: report.maxLtvBps.toString(),
    duration: report.duration.toString(),
    expiresAt: report.expiresAt.toString(),
    nonce: report.nonce
  };
}
