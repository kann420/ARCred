"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  http,
  isAddress,
  keccak256,
  stringToHex,
  zeroAddress,
} from "viem";
import {
  agentRegistryAdapterAbi,
  arcTestnet,
  arcTestnetDeployment,
  arcUsdcAddress,
  creditVaultAbi,
  erc20Abi,
  jobReceivableManagerAbi,
  mockErc8183JobEscrowAbi,
} from "@arcred/config";
import { formatUsdcDisplay, parseUsdc, type RiskReport, type RiskReportResponse } from "@arcred/sdk";

type WalletProvider = {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, callback: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, callback: (...args: unknown[]) => void) => void;
};

declare global {
  interface Window {
    ethereum?: WalletProvider;
  }
}

type TxStatus = "pending" | "confirmed" | "failed";

type TxEntry = {
  hash: Hex;
  label: string;
  status: TxStatus;
  timestamp: number;
};

type VaultSnapshot = {
  walletUsdc: bigint;
  vaultAllowance: bigint;
  escrowAllowance: bigint;
  availableAssets: bigint;
  totalPrincipalOutstanding: bigint;
  totalRepaymentExpected: bigint;
};

type ReceivableSnapshot = {
  payer: Address;
  agent: Address;
  token: Address;
  escrow: Address;
  vault: Address;
  escrowedAmount: bigint;
  approvedAmount: bigint;
  principal: bigint;
  fee: bigint;
  dueAt: bigint;
  status: number;
};

type MockJobSnapshot = {
  payer: Address;
  agent: Address;
  token: Address;
  amount: bigint;
  approvedAmount: bigint;
  status: number;
};

const publicClient = createPublicClient({
  chain: arcTestnet,
  transport: http(),
});

const explorerBaseUrl = arcTestnet.blockExplorers.default.url;
const chainIdHex = `0x${arcTestnet.id.toString(16)}`;
const receivableStatusLabels = ["Unregistered", "Escrowed", "Approved", "Financed", "Settled", "Cancelled", "Defaulted"];
const mockJobStatusLabels = ["None", "Funded", "Approved", "Settled", "Cancelled"];
const ssrJobId = `0x${"1".padStart(64, "0")}` as Hex;

const contractRows = [
  ["USDC", arcUsdcAddress],
  ["Mock USDC", arcTestnetDeployment.mockUsdc],
  ["Agent Registry", arcTestnetDeployment.agentRegistryAdapter],
  ["Job Manager", arcTestnetDeployment.jobReceivableManager],
  ["Risk Verifier", arcTestnetDeployment.riskReportVerifier],
  ["Credit Vault", arcTestnetDeployment.creditVault],
  ["Mock ERC-8183 Escrow", arcTestnetDeployment.mockErc8183JobEscrow],
] as const;

const coreContracts = [
  ["Job Manager", arcTestnetDeployment.jobReceivableManager],
  ["Risk Verifier", arcTestnetDeployment.riskReportVerifier],
  ["Credit Vault", arcTestnetDeployment.creditVault],
  ["Mock ERC-8183 Escrow", arcTestnetDeployment.mockErc8183JobEscrow],
] as const;

function getEthereumProvider(): WalletProvider {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("No browser wallet detected. Install or unlock an EIP-1193 wallet.");
  }

  return window.ethereum;
}

function isZeroAddress(address: Address): boolean {
  return address.toLowerCase() === zeroAddress;
}

function addressUrl(address: Address): string {
  return `${explorerBaseUrl}/address/${address}`;
}

function txUrl(hash: Hex): string {
  return `${explorerBaseUrl}/tx/${hash}`;
}

function shortAddress(address?: Address): string {
  if (!address) {
    return "Not connected";
  }

  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function shortHash(hash?: Hex): string {
  if (!hash) {
    return "-";
  }

  return `${hash.slice(0, 10)}...${hash.slice(-6)}`;
}

function normalizeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as { message: unknown }).message);
  }

  return String(error);
}

function getErrorCode(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === "number" ? code : undefined;
  }

  return undefined;
}

function getWalletClient(account: Address) {
  return createWalletClient({
    account,
    chain: arcTestnet,
    transport: custom(getEthereumProvider()),
  });
}

function validBytes32(value: string): Hex {
  if (!/^0x[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("Job ID must be a bytes32 hex value.");
  }

  return value as Hex;
}

function parsePositiveUsdc(value: string, label: string): bigint {
  const parsed = parseUsdc(value);
  if (parsed <= 0n) {
    throw new Error(`${label} must be greater than zero.`);
  }

  return parsed;
}

function newRandomBytes32(): Hex {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}` as Hex;
}

function agentIdFor(account: Address): Hex {
  return keccak256(stringToHex(`arcred-agent:${account.toLowerCase()}`));
}

function normalizeReceivable(value: unknown): ReceivableSnapshot {
  const tuple = value as Partial<ReceivableSnapshot> & readonly unknown[];
  return {
    payer: (tuple.payer ?? tuple[1]) as Address,
    agent: (tuple.agent ?? tuple[2]) as Address,
    token: (tuple.token ?? tuple[3]) as Address,
    escrow: (tuple.escrow ?? tuple[4]) as Address,
    vault: (tuple.vault ?? tuple[5]) as Address,
    escrowedAmount: (tuple.escrowedAmount ?? tuple[6] ?? 0n) as bigint,
    approvedAmount: (tuple.approvedAmount ?? tuple[7] ?? 0n) as bigint,
    principal: (tuple.principal ?? tuple[8] ?? 0n) as bigint,
    fee: (tuple.fee ?? tuple[9] ?? 0n) as bigint,
    dueAt: (tuple.dueAt ?? tuple[12] ?? 0n) as bigint,
    status: Number(tuple.status ?? tuple[13] ?? 0),
  };
}

function normalizeMockJob(value: unknown): MockJobSnapshot {
  const tuple = value as Partial<MockJobSnapshot> & readonly unknown[];
  return {
    payer: (tuple.payer ?? tuple[0]) as Address,
    agent: (tuple.agent ?? tuple[1]) as Address,
    token: (tuple.token ?? tuple[2]) as Address,
    amount: (tuple.amount ?? tuple[3] ?? 0n) as bigint,
    approvedAmount: (tuple.approvedAmount ?? tuple[4] ?? 0n) as bigint,
    status: Number(tuple.status ?? tuple[5] ?? 0),
  };
}

export default function Home() {
  const [walletAddress, setWalletAddress] = useState<Address>();
  const [walletChainId, setWalletChainId] = useState<number>();
  const [agentAddress, setAgentAddress] = useState("");
  const [depositAmount, setDepositAmount] = useState("5");
  const [jobAmount, setJobAmount] = useState("10");
  const [approvedAmount, setApprovedAmount] = useState("10");
  const [requestedAdvance, setRequestedAdvance] = useState("4");
  const [durationDays, setDurationDays] = useState("7");
  const [jobId, setJobId] = useState<Hex>(() => (typeof window === "undefined" ? ssrJobId : newRandomBytes32()));
  const [snapshot, setSnapshot] = useState<VaultSnapshot>();
  const [receivable, setReceivable] = useState<ReceivableSnapshot>();
  const [mockJob, setMockJob] = useState<MockJobSnapshot>();
  const [riskReport, setRiskReport] = useState<RiskReport>();
  const [riskSignature, setRiskSignature] = useState<Hex>();
  const [riskDigest, setRiskDigest] = useState<Hex>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [status, setStatus] = useState("Connect a browser wallet to start the Arc Testnet mock flow.");
  const [error, setError] = useState<string>();
  const [busyAction, setBusyAction] = useState<string>();

  const tokenAddress = arcTestnetDeployment.mockUsdc === zeroAddress ? arcUsdcAddress : arcTestnetDeployment.mockUsdc;
  const missingCoreContracts = useMemo(() => coreContracts.filter(([, address]) => isZeroAddress(address)), []);
  const isOnArcTestnet = walletChainId === arcTestnet.id;
  const hasCoreDeployment = missingCoreContracts.length === 0;
  const canWrite = Boolean(walletAddress) && isOnArcTestnet && hasCoreDeployment && !busyAction;
  let requestedAdvanceAmount = 0n;
  try {
    requestedAdvanceAmount = parsePositiveUsdc(requestedAdvance, "Requested advance");
  } catch {
    requestedAdvanceAmount = 0n;
  }
  const expectedFee = requestedAdvanceAmount === 0n ? 0n : (requestedAdvanceAmount * 250n) / 10_000n;

  const addTx = useCallback((label: string, hash: Hex) => {
    setTxs((items) => [{ hash, label, status: "pending" as const, timestamp: Date.now() }, ...items].slice(0, 10));
  }, []);

  const markTx = useCallback((hash: Hex, txStatus: TxStatus) => {
    setTxs((items) => items.map((item) => (item.hash === hash ? { ...item, status: txStatus } : item)));
  }, []);

  const refreshState = useCallback(async () => {
    if (!walletAddress || !hasCoreDeployment) {
      return;
    }

    const activeJobId = validBytes32(jobId);
    const [
      walletUsdc,
      vaultAllowance,
      escrowAllowance,
      availableAssets,
      totalPrincipalOutstanding,
      totalRepaymentExpected,
      receivableRead,
      jobRead,
    ] = await Promise.all([
      publicClient.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "balanceOf", args: [walletAddress] }),
      publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "allowance",
        args: [walletAddress, arcTestnetDeployment.creditVault],
      }),
      publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "allowance",
        args: [walletAddress, arcTestnetDeployment.mockErc8183JobEscrow],
      }),
      publicClient.readContract({
        address: arcTestnetDeployment.creditVault,
        abi: creditVaultAbi,
        functionName: "availableAssets",
      }),
      publicClient.readContract({
        address: arcTestnetDeployment.creditVault,
        abi: creditVaultAbi,
        functionName: "totalPrincipalOutstanding",
      }),
      publicClient.readContract({
        address: arcTestnetDeployment.creditVault,
        abi: creditVaultAbi,
        functionName: "totalRepaymentExpected",
      }),
      publicClient.readContract({
        address: arcTestnetDeployment.jobReceivableManager,
        abi: jobReceivableManagerAbi,
        functionName: "getReceivable",
        args: [activeJobId],
      }),
      publicClient.readContract({
        address: arcTestnetDeployment.mockErc8183JobEscrow,
        abi: mockErc8183JobEscrowAbi,
        functionName: "jobs",
        args: [activeJobId],
      }),
    ]);

    setSnapshot({
      walletUsdc,
      vaultAllowance,
      escrowAllowance,
      availableAssets,
      totalPrincipalOutstanding,
      totalRepaymentExpected,
    });
    setReceivable(normalizeReceivable(receivableRead));
    setMockJob(normalizeMockJob(jobRead));
    setStatus(`State refreshed for ${shortHash(activeJobId)}.`);
  }, [hasCoreDeployment, jobId, tokenAddress, walletAddress]);

  const waitForReceipt = useCallback(
    async (label: string, hash: Hex) => {
      addTx(label, hash);
      setStatus(`${label} submitted. Waiting for Arc Testnet confirmation.`);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status === "reverted") {
        markTx(hash, "failed");
        throw new Error(`${label} reverted.`);
      }

      markTx(hash, "confirmed");
      await refreshState();
      setStatus(`${label} confirmed.`);
    },
    [addTx, markTx, refreshState],
  );

  const runAction = useCallback(async (label: string, action: () => Promise<void>) => {
    setBusyAction(label);
    setError(undefined);
    try {
      await action();
    } catch (caughtError) {
      setError(normalizeError(caughtError));
      setStatus(`${label} failed.`);
    } finally {
      setBusyAction(undefined);
    }
  }, []);

  async function connectWallet() {
    await runAction("Connect wallet", async () => {
      const provider = getEthereumProvider();
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
      const [account] = accounts;
      if (!account || !isAddress(account)) {
        throw new Error("Wallet did not return an EVM account.");
      }

      const normalized = getAddress(account);
      const chainIdValue = (await provider.request({ method: "eth_chainId" })) as string;
      setWalletAddress(normalized);
      setAgentAddress((current) => current || normalized);
      setWalletChainId(Number(BigInt(chainIdValue)));
      setStatus(`Connected ${shortAddress(normalized)}.`);
    });
  }

  async function switchOrAddArcTestnet() {
    await runAction("Switch network", async () => {
      const provider = getEthereumProvider();
      try {
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: chainIdHex }],
        });
      } catch (caughtError) {
        if (getErrorCode(caughtError) !== 4902) {
          throw caughtError;
        }

        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: chainIdHex,
              chainName: arcTestnet.name,
              nativeCurrency: arcTestnet.nativeCurrency,
              rpcUrls: arcTestnet.rpcUrls.default.http,
              blockExplorerUrls: [explorerBaseUrl],
            },
          ],
        });
      }

      setWalletChainId(arcTestnet.id);
      setStatus("Wallet is on Arc Testnet.");
    });
  }

  async function registerAgent() {
    await runAction("Register agent", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: arcTestnetDeployment.agentRegistryAdapter,
        abi: agentRegistryAdapterAbi,
        functionName: "registerAgent",
        args: [agentIdFor(walletAddress), "ipfs://arcred-demo-agent"],
      });
      await waitForReceipt("Register agent", hash);
    });
  }

  async function approveVault() {
    await runAction("Approve vault", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "approve",
        args: [arcTestnetDeployment.creditVault, parsePositiveUsdc(depositAmount, "Vault approval")],
      });
      await waitForReceipt("Approve vault", hash);
    });
  }

  async function depositToVault() {
    await runAction("Deposit to vault", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: arcTestnetDeployment.creditVault,
        abi: creditVaultAbi,
        functionName: "deposit",
        args: [parsePositiveUsdc(depositAmount, "Deposit amount")],
      });
      await waitForReceipt("Deposit to vault", hash);
    });
  }

  async function approveEscrow() {
    await runAction("Approve escrow", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "approve",
        args: [arcTestnetDeployment.mockErc8183JobEscrow, parsePositiveUsdc(jobAmount, "Escrow approval")],
      });
      await waitForReceipt("Approve escrow", hash);
    });
  }

  async function createAndFundMockJob() {
    await runAction("Create and fund job", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      if (!isAddress(agentAddress)) throw new Error("Agent address must be a valid EVM address.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: arcTestnetDeployment.mockErc8183JobEscrow,
        abi: mockErc8183JobEscrowAbi,
        functionName: "createAndFundJob",
        args: [validBytes32(jobId), getAddress(agentAddress), tokenAddress, parsePositiveUsdc(jobAmount, "Job amount")],
      });
      await waitForReceipt("Create and fund job", hash);
    });
  }

  async function approveMockJob() {
    await runAction("Approve job", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: arcTestnetDeployment.mockErc8183JobEscrow,
        abi: mockErc8183JobEscrowAbi,
        functionName: "approveJob",
        args: [validBytes32(jobId), parsePositiveUsdc(approvedAmount, "Approved amount")],
      });
      await waitForReceipt("Approve job", hash);
    });
  }

  async function requestSignedRiskReport() {
    await runAction("Request risk report", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      if (!isAddress(agentAddress)) throw new Error("Agent address must be a valid EVM address.");
      const durationSeconds = Number(durationDays) * 24 * 60 * 60;
      if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) {
        throw new Error("Duration must be a positive day count.");
      }

      const response = await fetch("/api/risk/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agent: getAddress(agentAddress),
          borrower: walletAddress,
          jobId: validBytes32(jobId),
          token: tokenAddress,
          receivableAmount: parsePositiveUsdc(approvedAmount, "Receivable amount").toString(),
          requestedAdvance: parsePositiveUsdc(requestedAdvance, "Requested advance").toString(),
          durationSeconds,
          agentMetrics: {
            completedJobs: 8,
            defaults: 0,
          },
        }),
      });
      const result = (await response.json()) as RiskReportResponse & { error?: string };

      if (result.decision !== "approve" || !result.report || !result.signature) {
        throw new Error(`Risk service rejected request: ${result.score?.reason ?? result.error ?? response.status}`);
      }

      setRiskReport(result.report);
      setRiskSignature(result.signature);
      setRiskDigest(result.digest);
      setStatus(`Risk report signed by ${shortAddress(result.report.signer)}.`);
    });
  }

  async function financeReceivable() {
    await runAction("Finance receivable", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      if (!riskReport || !riskSignature) {
        throw new Error("Request a signed risk report before financing.");
      }

      const hash = await getWalletClient(walletAddress).writeContract({
        address: arcTestnetDeployment.creditVault,
        abi: creditVaultAbi,
        functionName: "financeReceivable",
        args: [
          {
            signer: riskReport.signer,
            agent: riskReport.agent,
            borrower: riskReport.borrower,
            jobId: riskReport.jobId,
            token: riskReport.token,
            receivableAmount: BigInt(riskReport.receivableAmount),
            principal: BigInt(riskReport.principal),
            fee: BigInt(riskReport.fee),
            maxLtvBps: BigInt(riskReport.maxLtvBps),
            duration: BigInt(riskReport.duration),
            expiresAt: BigInt(riskReport.expiresAt),
            nonce: riskReport.nonce,
          },
          riskSignature,
        ],
      });
      await waitForReceipt("Finance receivable", hash);
    });
  }

  async function settleMockJob() {
    await runAction("Settle job", async () => {
      if (!walletAddress) throw new Error("Connect wallet first.");
      const hash = await getWalletClient(walletAddress).writeContract({
        address: arcTestnetDeployment.mockErc8183JobEscrow,
        abi: mockErc8183JobEscrowAbi,
        functionName: "settleJob",
        args: [validBytes32(jobId)],
      });
      await waitForReceipt("Settle job", hash);
    });
  }

  useEffect(() => {
    if (typeof window === "undefined" || !window.ethereum) {
      return;
    }

    const provider = window.ethereum;
    const onAccountsChanged = (accounts: unknown) => {
      const nextAccount = Array.isArray(accounts) && isAddress(accounts[0]) ? getAddress(accounts[0]) : undefined;
      setWalletAddress(nextAccount);
      if (nextAccount) {
        setAgentAddress((current) => current || nextAccount);
      }
    };
    const onChainChanged = (chainIdValue: unknown) => {
      if (typeof chainIdValue === "string") {
        setWalletChainId(Number(BigInt(chainIdValue)));
      }
    };

    provider.on?.("accountsChanged", onAccountsChanged);
    provider.on?.("chainChanged", onChainChanged);

    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
      provider.removeListener?.("chainChanged", onChainChanged);
    };
  }, []);

  useEffect(() => {
    if (!walletAddress || !hasCoreDeployment) {
      return;
    }

    const refreshTimer = window.setTimeout(() => {
      void refreshState().catch((caughtError) => setError(normalizeError(caughtError)));
    }, 0);
    const interval = window.setInterval(() => {
      void refreshState().catch((caughtError) => setError(normalizeError(caughtError)));
    }, 12_000);

    return () => {
      window.clearTimeout(refreshTimer);
      window.clearInterval(interval);
    };
  }, [hasCoreDeployment, refreshState, walletAddress]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="brand">ArCred</div>
          <p className="subtle">Arc Testnet transaction console</p>
        </div>
        <div className="wallet-strip">
          <span className={isOnArcTestnet ? "network-dot good" : "network-dot"} />
          <span>{walletAddress ? shortAddress(walletAddress) : "Wallet disconnected"}</span>
          <button className="button secondary" type="button" onClick={connectWallet} disabled={Boolean(busyAction)}>
            Connect
          </button>
          <button className="button" type="button" onClick={switchOrAddArcTestnet} disabled={Boolean(busyAction)}>
            Switch Arc
          </button>
        </div>
      </header>

      <section className="status-line">
        <div>
          <strong>{busyAction ?? "Ready"}</strong>
          <span>{status}</span>
        </div>
        {error ? <p className="error-text">{error}</p> : null}
      </section>

      {!hasCoreDeployment ? (
        <section className="warning-band">
          <strong>Deployment config is incomplete.</strong>
          <span>
            Populate {missingCoreContracts.map(([label]) => label).join(", ")} in <code>@arcred/config</code> before
            running write transactions.
          </span>
        </section>
      ) : null}

      <section className="workspace">
        <aside className="sidebar">
          <div className="panel-title">
            <span className="eyebrow">Config</span>
            <h2>Arc Testnet</h2>
          </div>
          <div className="chain-grid">
            <div>
              <span>Chain ID</span>
              <strong>{arcTestnet.id}</strong>
            </div>
            <div>
              <span>Wallet chain</span>
              <strong>{walletChainId ?? "-"}</strong>
            </div>
          </div>
          <div className="address-list">
            {contractRows.map(([label, address]) => (
              <div className="address-row" key={label}>
                <span>{label}</span>
                {isZeroAddress(address) ? (
                  <code>not deployed</code>
                ) : (
                  <a href={addressUrl(address)} target="_blank" rel="noreferrer">
                    {shortAddress(address)}
                  </a>
                )}
              </div>
            ))}
          </div>
        </aside>

        <section className="flow-panel">
          <div className="panel-title">
            <span className="eyebrow">Mock flow</span>
            <h1>Finance an approved job receivable</h1>
            <p>Approvals and transfers are sent from the connected wallet. State reads poll after each confirmation.</p>
          </div>

          <div className="form-grid">
            <label>
              Agent address
              <input value={agentAddress} onChange={(event) => setAgentAddress(event.target.value)} placeholder="0x..." />
            </label>
            <label>
              Job ID
              <div className="inline-input">
                <input value={jobId} onChange={(event) => setJobId(event.target.value as Hex)} />
                <button className="icon-button" type="button" onClick={() => setJobId(newRandomBytes32())}>
                  New
                </button>
              </div>
            </label>
            <label>
              Vault deposit USDC
              <input value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} inputMode="decimal" />
            </label>
            <label>
              Job escrow USDC
              <input value={jobAmount} onChange={(event) => setJobAmount(event.target.value)} inputMode="decimal" />
            </label>
            <label>
              Approved receivable USDC
              <input value={approvedAmount} onChange={(event) => setApprovedAmount(event.target.value)} inputMode="decimal" />
            </label>
            <label>
              Requested advance USDC
              <input
                value={requestedAdvance}
                onChange={(event) => setRequestedAdvance(event.target.value)}
                inputMode="decimal"
              />
            </label>
            <label>
              Duration days
              <input value={durationDays} onChange={(event) => setDurationDays(event.target.value)} inputMode="numeric" />
            </label>
          </div>

          <div className="action-grid">
            <button className="button" type="button" onClick={registerAgent} disabled={!canWrite}>
              Register agent
            </button>
            <button className="button" type="button" onClick={approveVault} disabled={!canWrite}>
              Approve vault
            </button>
            <button className="button" type="button" onClick={depositToVault} disabled={!canWrite}>
              Deposit
            </button>
            <button className="button" type="button" onClick={approveEscrow} disabled={!canWrite}>
              Approve escrow
            </button>
            <button className="button" type="button" onClick={createAndFundMockJob} disabled={!canWrite}>
              Create/fund job
            </button>
            <button className="button" type="button" onClick={approveMockJob} disabled={!canWrite}>
              Approve job
            </button>
            <button className="button" type="button" onClick={requestSignedRiskReport} disabled={!canWrite}>
              Request risk
            </button>
            <button className="button primary" type="button" onClick={financeReceivable} disabled={!canWrite || !riskReport}>
              Finance receivable
            </button>
            <button className="button primary" type="button" onClick={settleMockJob} disabled={!canWrite}>
              Settle job
            </button>
          </div>
        </section>

        <aside className="state-panel">
          <div className="panel-title">
            <span className="eyebrow">Live state</span>
            <h2>Reads</h2>
          </div>
          <button className="button secondary full-width" type="button" onClick={refreshState} disabled={!walletAddress || !hasCoreDeployment}>
            Refresh state
          </button>
          <div className="metric-list">
            <Metric label="Wallet USDC" value={snapshot ? formatUsdcDisplay(snapshot.walletUsdc) : "-"} />
            <Metric label="Vault allowance" value={snapshot ? formatUsdcDisplay(snapshot.vaultAllowance) : "-"} />
            <Metric label="Escrow allowance" value={snapshot ? formatUsdcDisplay(snapshot.escrowAllowance) : "-"} />
            <Metric label="Vault available" value={snapshot ? formatUsdcDisplay(snapshot.availableAssets) : "-"} />
            <Metric
              label="Outstanding"
              value={snapshot ? formatUsdcDisplay(snapshot.totalPrincipalOutstanding) : "-"}
            />
            <Metric label="Repayment expected" value={snapshot ? formatUsdcDisplay(snapshot.totalRepaymentExpected) : "-"} />
          </div>
        </aside>
      </section>

      <section className="details-grid">
        <div className="detail-panel">
          <div className="panel-title compact">
            <span className="eyebrow">Receivable</span>
            <h2>{receivableStatusLabels[receivable?.status ?? 0] ?? "Unknown"}</h2>
          </div>
          <div className="key-values">
            <KeyValue label="Payer" value={shortAddress(receivable?.payer)} />
            <KeyValue label="Agent" value={shortAddress(receivable?.agent)} />
            <KeyValue label="Escrowed" value={receivable ? formatUsdcDisplay(receivable.escrowedAmount) : "-"} />
            <KeyValue label="Approved" value={receivable ? formatUsdcDisplay(receivable.approvedAmount) : "-"} />
            <KeyValue label="Principal" value={receivable ? formatUsdcDisplay(receivable.principal) : "-"} />
            <KeyValue label="Fee" value={receivable ? formatUsdcDisplay(receivable.fee) : "-"} />
          </div>
        </div>

        <div className="detail-panel">
          <div className="panel-title compact">
            <span className="eyebrow">Mock escrow</span>
            <h2>{mockJobStatusLabels[mockJob?.status ?? 0] ?? "Unknown"}</h2>
          </div>
          <div className="key-values">
            <KeyValue label="Payer" value={shortAddress(mockJob?.payer)} />
            <KeyValue label="Agent" value={shortAddress(mockJob?.agent)} />
            <KeyValue label="Amount" value={mockJob ? formatUsdcDisplay(mockJob.amount) : "-"} />
            <KeyValue label="Approved" value={mockJob ? formatUsdcDisplay(mockJob.approvedAmount) : "-"} />
          </div>
        </div>

        <div className="detail-panel">
          <div className="panel-title compact">
            <span className="eyebrow">Risk report</span>
            <h2>{riskReport ? "Signed" : "Not requested"}</h2>
          </div>
          <div className="key-values">
            <KeyValue label="Principal" value={riskReport ? formatUsdcDisplay(BigInt(riskReport.principal)) : "-"} />
            <KeyValue label="Fee" value={riskReport ? formatUsdcDisplay(BigInt(riskReport.fee)) : formatUsdcDisplay(expectedFee)} />
            <KeyValue label="Signer" value={shortAddress(riskReport?.signer)} />
            <KeyValue label="Digest" value={shortHash(riskDigest)} />
          </div>
        </div>

        <div className="detail-panel tx-panel">
          <div className="panel-title compact">
            <span className="eyebrow">Transactions</span>
            <h2>Explorer links</h2>
          </div>
          <div className="tx-list">
            {txs.length === 0 ? <p className="empty">No transactions submitted in this session.</p> : null}
            {txs.map((tx) => (
              <a className="tx-row" href={txUrl(tx.hash)} target="_blank" rel="noreferrer" key={tx.hash}>
                <span>
                  <strong>{tx.label}</strong>
                  <code>{shortHash(tx.hash)}</code>
                </span>
                <em className={tx.status}>{tx.status}</em>
              </a>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="key-value">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
