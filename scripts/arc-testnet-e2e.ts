import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import {
  agentRegistryAdapterAbi,
  arcTestnet,
  arcTestnetDeployment,
  arcUsdcAddress,
  creditVaultAbi,
  erc20Abi,
  jobReceivableManagerAbi,
  mockErc8183JobEscrowAbi,
  zeroAddress,
} from "@arcred/config";
import { parseUsdc, type RiskReportResponse } from "@arcred/sdk";
import { createPublicClient, createWalletClient, getAddress, http, keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadConfig } from "../apps/risk-service/src/config.js";
import { createRiskServiceServer } from "../apps/risk-service/src/http.js";

loadDotEnvLocal();

const rpcUrl = requiredEnv("ARC_TESTNET_RPC_URL");
const deployerPrivateKey = requiredEnv("DEPLOYER_PRIVATE_KEY") as Hex;

const account = privateKeyToAccount(deployerPrivateKey);
const publicClient = createPublicClient({
  chain: arcTestnet,
  transport: http(rpcUrl),
});
const walletClient = createWalletClient({
  account,
  chain: arcTestnet,
  transport: http(rpcUrl),
});

const token = arcUsdcAddress;
const depositAmount = parseUsdc(process.env.E2E_DEPOSIT_USDC ?? "2");
const jobAmount = parseUsdc(process.env.E2E_JOB_USDC ?? "3");
const advanceAmount = parseUsdc(process.env.E2E_ADVANCE_USDC ?? "1.5");
const durationSeconds = Number(process.env.E2E_DURATION_SECONDS ?? "604800");
const jobId = keccak256(stringToHex(`arcred-testnet-e2e:${account.address}:${Date.now()}`));

async function main() {
  assertDeploymentReady();

  const chainId = await publicClient.getChainId();
  if (chainId !== arcTestnet.id) {
    throw new Error(`RPC chain mismatch: expected ${arcTestnet.id}, got ${chainId}`);
  }

  const startingUsdc = await publicClient.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account.address],
  });
  const requiredUsdc = depositAmount + jobAmount;
  if (startingUsdc < requiredUsdc) {
    throw new Error(`Insufficient testnet USDC. Need ${requiredUsdc}, wallet has ${startingUsdc}.`);
  }

  const txs: Array<{ label: string; hash: Hex }> = [];

  const registered = await publicClient.readContract({
    address: arcTestnetDeployment.agentRegistryAdapter,
    abi: agentRegistryAdapterAbi,
    functionName: "isRegisteredAgent",
    args: [account.address],
  });
  if (!registered) {
    txs.push({
      label: "registerAgent",
      hash: await send("registerAgent", {
        address: arcTestnetDeployment.agentRegistryAdapter,
        abi: agentRegistryAdapterAbi,
        functionName: "registerAgent",
        args: [agentIdFor(account.address), "ipfs://arcred-e2e-agent"],
      }),
    });
  }

  txs.push({
    label: "approveVault",
    hash: await send("approveVault", {
      address: token,
      abi: erc20Abi,
      functionName: "approve",
      args: [arcTestnetDeployment.creditVault, depositAmount],
    }),
  });
  txs.push({
    label: "depositVault",
    hash: await send("depositVault", {
      address: arcTestnetDeployment.creditVault,
      abi: creditVaultAbi,
      functionName: "deposit",
      args: [depositAmount],
    }),
  });
  txs.push({
    label: "approveEscrow",
    hash: await send("approveEscrow", {
      address: token,
      abi: erc20Abi,
      functionName: "approve",
      args: [arcTestnetDeployment.mockErc8183JobEscrow, jobAmount],
    }),
  });
  txs.push({
    label: "createAndFundJob",
    hash: await send("createAndFundJob", {
      address: arcTestnetDeployment.mockErc8183JobEscrow,
      abi: mockErc8183JobEscrowAbi,
      functionName: "createAndFundJob",
      args: [jobId, account.address, token, jobAmount],
    }),
  });
  txs.push({
    label: "approveJob",
    hash: await send("approveJob", {
      address: arcTestnetDeployment.mockErc8183JobEscrow,
      abi: mockErc8183JobEscrowAbi,
      functionName: "approveJob",
      args: [jobId, jobAmount],
    }),
  });

  const riskServer = await startRiskServer();
  try {
    const riskResponse = await requestSignedRiskReport(riskServer.url);
    if (riskResponse.decision !== "approve" || !riskResponse.report || !riskResponse.signature) {
      throw new Error(`Risk report rejected: ${riskResponse.score?.reason ?? "unknown"}`);
    }

    txs.push({
      label: "financeReceivable",
      hash: await send("financeReceivable", {
        address: arcTestnetDeployment.creditVault,
        abi: creditVaultAbi,
        functionName: "financeReceivable",
        args: [
          {
            ...riskResponse.report,
            receivableAmount: BigInt(riskResponse.report.receivableAmount),
            principal: BigInt(riskResponse.report.principal),
            fee: BigInt(riskResponse.report.fee),
            maxLtvBps: BigInt(riskResponse.report.maxLtvBps),
            duration: BigInt(riskResponse.report.duration),
            expiresAt: BigInt(riskResponse.report.expiresAt),
          },
          riskResponse.signature,
        ],
      }),
    });
  } finally {
    await new Promise<void>((resolve, reject) => riskServer.server.close((error) => (error ? reject(error) : resolve())));
  }

  txs.push({
    label: "settleJob",
    hash: await send("settleJob", {
      address: arcTestnetDeployment.mockErc8183JobEscrow,
      abi: mockErc8183JobEscrowAbi,
      functionName: "settleJob",
      args: [jobId],
    }),
  });

  const [receivable, vaultAvailable, repaymentExpected] = await Promise.all([
    publicClient.readContract({
      address: arcTestnetDeployment.jobReceivableManager,
      abi: jobReceivableManagerAbi,
      functionName: "getReceivable",
      args: [jobId],
    }),
    publicClient.readContract({
      address: arcTestnetDeployment.creditVault,
      abi: creditVaultAbi,
      functionName: "availableAssets",
    }),
    publicClient.readContract({
      address: arcTestnetDeployment.creditVault,
      abi: creditVaultAbi,
      functionName: "totalRepaymentExpected",
    }),
  ]);

  console.log(
    JSON.stringify(
      {
        ok: true,
        network: arcTestnet.name,
        chainId,
        account: account.address,
        jobId,
        receivableStatus: receivable.status,
        vaultAvailable: vaultAvailable.toString(),
        totalRepaymentExpected: repaymentExpected.toString(),
        explorer: arcTestnet.blockExplorers.default.url,
        txs: txs.map((tx) => ({
          ...tx,
          url: `${arcTestnet.blockExplorers.default.url}/tx/${tx.hash}`,
        })),
      },
      null,
      2,
    ),
  );
}

async function send<const request extends Parameters<typeof walletClient.writeContract>[0]>(label: string, request: request) {
  const hash = await walletClient.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`${label} reverted: ${hash}`);
  }
  return hash;
}

async function requestSignedRiskReport(baseUrl: string): Promise<RiskReportResponse> {
  const response = await fetch(new URL("/risk/report", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      agent: account.address,
      borrower: account.address,
      jobId,
      token,
      receivableAmount: jobAmount.toString(),
      requestedAdvance: advanceAmount.toString(),
      durationSeconds,
      agentMetrics: {
        completedJobs: 8,
        defaults: 0,
      },
    }),
  });
  const body = (await response.json()) as RiskReportResponse;
  if (!response.ok) {
    throw new Error(`Risk service returned ${response.status}`);
  }
  return body;
}

async function startRiskServer() {
  const config = loadConfig();
  const server = createRiskServiceServer(config);
  await new Promise<void>((resolve) => server.listen(0, config.host, resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Risk server did not bind to a TCP port");
  }
  return { server, url: `http://${config.host}:${address.port}` };
}

function assertDeploymentReady() {
  for (const [label, address] of Object.entries(arcTestnetDeployment)) {
    if (label === "mockUsdc") {
      continue;
    }
    if ((address as Address).toLowerCase() === zeroAddress) {
      throw new Error(`Missing ${label} in arcTestnetDeployment`);
    }
  }
}

function agentIdFor(address: Address): Hex {
  return keccak256(stringToHex(`arcred-agent:${address.toLowerCase()}`));
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function loadDotEnvLocal() {
  try {
    const content = readFileSync(".env.local", "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const separator = trimmed.indexOf("=");
      if (separator === -1) {
        continue;
      }
      const key = trimmed.slice(0, separator).trim();
      const value = trimmed.slice(separator + 1).trim();
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // Environment variables can also be provided by the shell.
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
