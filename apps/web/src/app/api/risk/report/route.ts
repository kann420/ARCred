import { NextResponse } from "next/server";

export const runtime = "nodejs";

const defaultRiskServiceUrl = "http://127.0.0.1:8787";
const requestTimeoutMs = 10_000;

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const riskServiceUrl = riskReportEndpoint();
  if (riskServiceUrl === null) {
    return NextResponse.json({ ok: false, error: "INVALID_RISK_SERVICE_URL" }, { status: 500 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  try {
    const response = await fetch(riskServiceUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const responseBody = await parseJsonResponse(response);

    return NextResponse.json(responseBody, {
      status: response.status,
      headers: {
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === "AbortError";

    return NextResponse.json(
      { ok: false, error: isTimeout ? "RISK_SERVICE_TIMEOUT" : "RISK_SERVICE_UNAVAILABLE" },
      { status: 502 }
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-methods": "POST,OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "600",
    },
  });
}

function riskReportEndpoint(): string | null {
  const baseUrl = process.env.RISK_SERVICE_URL ?? defaultRiskServiceUrl;

  try {
    const endpoint = new URL("/risk/report", baseUrl);
    if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
      return null;
    }

    return endpoint.toString();
  } catch {
    return null;
  }
}

async function parseJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text();

  if (text.length === 0) {
    return { ok: response.ok };
  }

  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: "INVALID_RISK_SERVICE_RESPONSE" };
  }
}
