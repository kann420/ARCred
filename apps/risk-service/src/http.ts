import { createServer, type IncomingMessage, type Server, type ServerResponse } from "http";
import type { RiskServiceConfig } from "./config.js";
import { createRiskReport, riskReportRequestSchema } from "./risk.js";

const maxBodyBytes = 1_000_000;

export function createRiskServiceServer(config: RiskServiceConfig): Server {
  return createServer(async (request, response) => {
    try {
      await routeRequest(request, response, config);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(request, response, config, error.statusCode, { ok: false, error: error.code });
        return;
      }

      sendJson(request, response, config, 500, { ok: false, error: "INTERNAL_ERROR" });
    }
  });
}

async function routeRequest(request: IncomingMessage, response: ServerResponse, config: RiskServiceConfig): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");

  if (request.method === "OPTIONS") {
    sendOptions(request, response, config);
    return;
  }

  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(request, response, config, 200, {
      status: "ok",
      service: "arcred-risk-service"
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/risk/report") {
    const rawBody = await readJsonBody(request);
    const parsed = riskReportRequestSchema.safeParse(rawBody);

    if (!parsed.success) {
      sendJson(request, response, config, 400, {
        ok: false,
        error: "INVALID_REQUEST",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message
        }))
      });
      return;
    }

    const result = await createRiskReport(parsed.data, config);
    sendJson(request, response, config, result.statusCode, result.body);
    return;
  }

  sendJson(request, response, config, 404, { ok: false, error: "NOT_FOUND" });
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const contentType = request.headers["content-type"];
  if (typeof contentType === "string" && !contentType.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE");
  }

  const chunks: Buffer[] = [];
  let bytes = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.byteLength;

    if (bytes > maxBodyBytes) {
      throw new HttpError(413, "REQUEST_TOO_LARGE");
    }

    chunks.push(buffer);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "INVALID_JSON");
  }
}

function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  config: RiskServiceConfig,
  statusCode: number,
  body: unknown
): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...corsHeadersFor(request, config)
  });
  response.end(JSON.stringify(body));
}

function sendOptions(request: IncomingMessage, response: ServerResponse, config: RiskServiceConfig): void {
  response.writeHead(204, {
    "cache-control": "no-store",
    ...corsHeadersFor(request, config),
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600"
  });
  response.end();
}

function corsHeadersFor(request: IncomingMessage, config: RiskServiceConfig): Record<string, string> {
  const origin = request.headers.origin;

  if (typeof origin !== "string" || !config.allowedOrigins.includes(origin)) {
    return {};
  }

  return {
    "access-control-allow-origin": origin,
    vary: "origin"
  };
}

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string
  ) {
    super(code);
  }
}
