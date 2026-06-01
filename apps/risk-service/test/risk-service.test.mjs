import assert from "assert/strict";
import { afterEach, describe, it } from "node:test";
import { getAddress, hashTypedData, recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createRiskServiceServer } from "../dist/src/http.js";
import { riskReportDomain, riskReportTypes } from "../dist/src/eip712.js";
import { loadConfig } from "../dist/src/config.js";

const signerPrivateKey = `0x${"0".repeat(59)}a11ce`;
const config = {
  signerPrivateKey,
  chainId: 5_042_002,
  verifierAddress: "0x0000000000000000000000000000000000009001",
  reportDurationSeconds: 604_800,
  reportTtlSeconds: 86_400,
  feeBps: 200,
  host: "127.0.0.1",
  port: 0,
  allowedOrigins: ["http://localhost:3000", "http://127.0.0.1:3000"]
};

const baseRequest = {
  agent: "0x0000000000000000000000000000000000003003",
  borrower: "0x0000000000000000000000000000000000003003",
  jobId: `0x${"11".repeat(32)}`,
  token: "0x0000000000000000000000000000000000007001",
  receivableAmount: "100000000",
  requestedAdvance: "80000000",
  agentMetrics: {
    completedJobs: 3,
    defaults: 0
  }
};

const servers = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
              return;
            }

            resolve();
          });
        })
    )
  );
});

describe("risk service", () => {
  it("requires a non-zero risk report verifier address for EIP-712", () => {
    assert.throws(
      () =>
        loadConfig({
          RISK_SIGNER_PRIVATE_KEY: signerPrivateKey,
          RISK_CHAIN_ID: String(config.chainId),
          RISK_REPORT_VERIFIER_ADDRESS: "0x0000000000000000000000000000000000000000",
          RISK_REPORT_DURATION_SECONDS: String(config.reportDurationSeconds),
          RISK_REPORT_TTL_SECONDS: String(config.reportTtlSeconds),
          RISK_FEE_BPS: String(config.feeBps)
        }),
      /Address must not be zero/
    );
  });

  it("loads local CORS origins from config", () => {
    const loaded = loadConfig({
      RISK_SIGNER_PRIVATE_KEY: signerPrivateKey,
      RISK_CHAIN_ID: String(config.chainId),
      RISK_REPORT_VERIFIER_ADDRESS: config.verifierAddress,
      RISK_REPORT_DURATION_SECONDS: String(config.reportDurationSeconds),
      RISK_REPORT_TTL_SECONDS: String(config.reportTtlSeconds),
      RISK_FEE_BPS: String(config.feeBps),
      RISK_ALLOWED_ORIGINS: "http://localhost:3000,http://127.0.0.1:3001"
    });

    assert.deepEqual(loaded.allowedOrigins, ["http://localhost:3000", "http://127.0.0.1:3001"]);
  });

  it("returns health status", async () => {
    const baseUrl = await startServer();

    const response = await fetch(`${baseUrl}/health`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "arcred-risk-service"
    });
  });

  it("signs an established-history report at up to 80% LTV", async () => {
    const baseUrl = await startServer();

    const response = await postJson(`${baseUrl}/risk/report`, baseRequest);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.decision, "approve");
    assert.deepEqual(pick(body.score, ["decision", "tier", "reason", "maxLtvBps"]), {
      decision: "approve",
      tier: "established",
      reason: "ESTABLISHED_HISTORY",
      maxLtvBps: 8000
    });
    assert.equal(body.maxAdvanceAmount, "80000000");
    assert.deepEqual(pick(body.report, ["receivableAmount", "principal", "fee", "maxLtvBps", "duration"]), {
      receivableAmount: "100000000",
      principal: "80000000",
      fee: "1600000",
      maxLtvBps: "8000",
      duration: "604800"
    });

    const message = deserializeRiskReport(body.report);
    const domain = riskReportDomain(config.chainId, config.verifierAddress);
    const recovered = await recoverTypedDataAddress({
      domain,
      types: riskReportTypes,
      primaryType: "RiskReport",
      message,
      signature: body.signature
    });

    assert.equal(getAddress(recovered), privateKeyToAccount(signerPrivateKey).address);
    assert.equal(
      body.digest,
      hashTypedData({
        domain,
        types: riskReportTypes,
        primaryType: "RiskReport",
        message
      })
    );
  });

  it("rejects agents with defaults", async () => {
    const baseUrl = await startServer();

    const response = await postJson(`${baseUrl}/risk/report`, {
      ...baseRequest,
      requestedAdvance: "80000000",
      agentMetrics: {
        completedJobs: 9,
        defaults: 1
      }
    });
    const body = await response.json();

    assert.equal(response.status, 422);
    assert.deepEqual(pick(body, ["ok", "decision", "maxAdvanceAmount"]), {
      ok: false,
      decision: "reject",
      maxAdvanceAmount: "0"
    });
    assert.deepEqual(pick(body.score, ["decision", "tier", "reason", "maxLtvBps"]), {
      decision: "reject",
      tier: "defaulted",
      reason: "AGENT_HAS_DEFAULTS",
      maxLtvBps: 0
    });
    assert.equal(body.signature, undefined);
  });

  it("rejects thin-history requests above policy LTV", async () => {
    const baseUrl = await startServer();

    const response = await postJson(`${baseUrl}/risk/report`, {
      ...baseRequest,
      agentMetrics: {
        completedJobs: 1,
        defaults: 0
      }
    });
    const body = await response.json();

    assert.equal(response.status, 422);
    assert.deepEqual(pick(body, ["ok", "decision", "maxAdvanceAmount", "requestedAdvanceAmount"]), {
      ok: false,
      decision: "reject",
      maxAdvanceAmount: "50000000",
      requestedAdvanceAmount: "80000000"
    });
    assert.deepEqual(pick(body.score, ["reason", "maxLtvBps"]), {
      reason: "REQUESTED_ADVANCE_EXCEEDS_POLICY",
      maxLtvBps: 5000
    });
  });

  it("rejects invalid request bodies", async () => {
    const baseUrl = await startServer();

    const response = await postJson(`${baseUrl}/risk/report`, {
      ...baseRequest,
      jobId: "job-1"
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.ok, false);
    assert.equal(body.error, "INVALID_REQUEST");
    assert.deepEqual(pick(body.issues[0], ["path"]), {
      path: "jobId"
    });
  });

  it("rejects reports whose policy max advance rounds to zero", async () => {
    const baseUrl = await startServer();

    const { requestedAdvance: _requestedAdvance, ...requestWithoutAdvance } = baseRequest;
    const response = await postJson(`${baseUrl}/risk/report`, {
      ...requestWithoutAdvance,
      receivableAmount: "1",
      agentMetrics: {
        completedJobs: 0,
        defaults: 0
      }
    });
    const body = await response.json();

    assert.equal(response.status, 422);
    assert.deepEqual(pick(body, ["ok", "decision", "maxAdvanceAmount"]), {
      ok: false,
      decision: "reject",
      maxAdvanceAmount: "0"
    });
    assert.deepEqual(pick(body.score, ["reason", "maxLtvBps"]), {
      reason: "RECEIVABLE_TOO_SMALL_FOR_POLICY",
      maxLtvBps: 2500
    });
    assert.equal(body.signature, undefined);
  });

  it("allows local browser preflight without using wildcard CORS", async () => {
    const baseUrl = await startServer();

    const response = await fetch(`${baseUrl}/risk/report`, {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:3000",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type"
      }
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:3000");
    assert.equal(response.headers.get("access-control-allow-methods"), "GET,POST,OPTIONS");
    assert.equal(response.headers.get("access-control-allow-headers"), "content-type");
  });

  it("does not add CORS headers for unapproved origins", async () => {
    const baseUrl = await startServer();

    const response = await postJson(`${baseUrl}/risk/report`, baseRequest, "https://example.invalid");

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  });
});

async function startServer() {
  const server = createRiskServiceServer(config);
  servers.push(server);

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Expected TCP server address");
  }

  return `http://127.0.0.1:${address.port}`;
}

async function postJson(url, body, origin) {
  return fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(origin === undefined ? {} : { origin })
    },
    body: JSON.stringify(body)
  });
}

function deserializeRiskReport(report) {
  return {
    signer: getAddress(report.signer),
    agent: getAddress(report.agent),
    borrower: getAddress(report.borrower),
    jobId: report.jobId,
    token: getAddress(report.token),
    receivableAmount: BigInt(report.receivableAmount),
    principal: BigInt(report.principal),
    fee: BigInt(report.fee),
    maxLtvBps: BigInt(report.maxLtvBps),
    duration: BigInt(report.duration),
    expiresAt: BigInt(report.expiresAt),
    nonce: report.nonce
  };
}

function pick(value, keys) {
  return Object.fromEntries(keys.map((key) => [key, value[key]]));
}
