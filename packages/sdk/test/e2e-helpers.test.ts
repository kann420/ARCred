import type { Hex, PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import {
  buildApproveMockJobCall,
  buildCreditVaultDepositCall,
  buildCreditVaultFinanceReceivableCall,
  buildCreateAndFundMockJobCall,
  buildErc20ApproveCall,
  buildRegisterAgentCall,
  buildSettleMockJobCall,
  getMockJob,
  toRiskReportContractArgs,
  type RiskReport,
} from "../src/index";

const token = "0x0000000000000000000000000000000000000001";
const spender = "0x0000000000000000000000000000000000000002";
const vault = "0x0000000000000000000000000000000000000003";
const registry = "0x0000000000000000000000000000000000000004";
const escrow = "0x0000000000000000000000000000000000000005";
const agent = "0x0000000000000000000000000000000000000006";
const borrower = "0x0000000000000000000000000000000000000007";
const bytes32 = (character: string) => `0x${character.repeat(64)}` as Hex;
const jobId = bytes32("1");
const agentId = bytes32("2");
const signature = "0x1234";

const report: RiskReport = {
  signer: spender,
  agent,
  borrower,
  jobId,
  token,
  receivableAmount: "100000000",
  principal: "80000000",
  fee: "2000000",
  maxLtvBps: "8000",
  duration: "604800",
  expiresAt: "1893456000",
  nonce: bytes32("3"),
};

describe("Arc Testnet mock E2E helpers", () => {
  it("builds minimal write calls for ERC20, vault, registry, and mock escrow", () => {
    expect(buildErc20ApproveCall(token, spender, 10n)).toMatchObject({
      address: token,
      functionName: "approve",
      args: [spender, 10n],
    });

    expect(buildCreditVaultDepositCall(vault, 20n)).toMatchObject({
      address: vault,
      functionName: "deposit",
      args: [20n],
    });

    expect(buildCreditVaultDepositCall(vault, 20n, borrower)).toMatchObject({
      address: vault,
      functionName: "deposit",
      args: [20n, borrower],
    });

    expect(buildCreditVaultFinanceReceivableCall(vault, report, signature)).toMatchObject({
      address: vault,
      functionName: "financeReceivable",
      args: [toRiskReportContractArgs(report), signature],
    });

    expect(buildRegisterAgentCall(registry, agentId, "ipfs://agent")).toMatchObject({
      address: registry,
      functionName: "registerAgent",
      args: [agentId, "ipfs://agent"],
    });

    expect(buildCreateAndFundMockJobCall(escrow, jobId, agent, token, 100n)).toMatchObject({
      address: escrow,
      functionName: "createAndFundJob",
      args: [jobId, agent, token, 100n],
    });

    expect(buildApproveMockJobCall(escrow, jobId)).toMatchObject({
      address: escrow,
      functionName: "approveJob",
      args: [jobId],
    });

    expect(buildApproveMockJobCall(escrow, jobId, 90n)).toMatchObject({
      address: escrow,
      functionName: "approveJob",
      args: [jobId, 90n],
    });

    expect(buildSettleMockJobCall(escrow, jobId)).toMatchObject({
      address: escrow,
      functionName: "settleJob",
      args: [jobId],
    });
  });

  it("converts risk reports to contract integer args", () => {
    expect(toRiskReportContractArgs(report)).toMatchObject({
      receivableAmount: 100000000n,
      principal: 80000000n,
      fee: 2000000n,
      maxLtvBps: 8000n,
      duration: 604800n,
      expiresAt: 1893456000n,
    });
  });

  it("normalizes the public jobs mapping result", async () => {
    const client = {
      readContract: async () => [borrower, agent, token, 100n, 90n, 2] as const,
    } as unknown as PublicClient;

    await expect(getMockJob(client, escrow, jobId)).resolves.toEqual({
      payer: borrower,
      agent,
      token,
      amount: 100n,
      approvedAmount: 90n,
      status: 2,
    });
  });
});
