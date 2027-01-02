import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import type { InstitutionInstallerService, InstallerActorContext } from "./installer-service.js";
import type { ExternalStepApprovalService } from "./external-approvals.js";

export interface InstallerRequestAuthenticator {
  /** Must verify the BE-004 session/token cryptographically and return trusted server-derived claims. */
  authenticate(request: IncomingMessage): Promise<InstallerActorContext | null>;
}
export interface InstallerHttpOptions {
  service: InstitutionInstallerService;
  externalApprovals: ExternalStepApprovalService;
  authenticator: InstallerRequestAuthenticator;
  runInInstitutionScope<T>(institutionId: string, work: () => Promise<T>): Promise<T>;
  host?: string;
  port?: number;
  maxBodyBytes?: number;
  requestsPerMinute?: number;
}
export interface RunningInstallerServer { server: Server; address: AddressInfo; close(): Promise<void>; }

const MAX_BODY = 1024 * 1024;
const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../console");
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

class HttpFailure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function serveConsole(path: string, res: ServerResponse): Promise<void> {
  const assets: Record<string, { file: string; type: string }> = {
    "/installer": { file: "index.html", type: "text/html; charset=utf-8" },
    "/installer/": { file: "index.html", type: "text/html; charset=utf-8" },
    "/installer/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
    "/installer/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
    "/installer/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  };
  const asset = assets[path];
  if (!asset) { send(res, 404, { error: "Not found." }); return; }
  try {
    const bytes = await readFile(resolve(consoleRoot, asset.file));
    res.writeHead(200, {
      "content-type": asset.type, "cache-control": "no-store", "x-content-type-options": "nosniff",
      "x-frame-options": "DENY", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    });
    res.end(bytes);
  } catch {
    send(res, 500, { error: "Installer console assets are unavailable in this deployment." });
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(body));
}
function jsonBody(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) { tooLarge = true; return; }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) { reject(new HttpFailure(413, "Request body too large.")); return; }
      try {
        const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object.");
        resolve(value as Record<string, unknown>);
      } catch { reject(new HttpFailure(400, "A valid JSON object is required.")); }
    });
    req.on("error", reject);
  });
}
const positiveInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function createInstallerServer(options: InstallerHttpOptions): Server {
  const limit = options.maxBodyBytes ?? MAX_BODY;
  const rate = options.requestsPerMinute ?? 60;
  if (!Number.isInteger(limit) || limit < 1024 || limit > 5 * 1024 * 1024) throw new Error("maxBodyBytes must be between 1KB and 5MB.");
  if (!Number.isInteger(rate) || rate < 1 || rate > 600) throw new Error("requestsPerMinute must be between 1 and 600.");
  const requests = new Map<string, { count: number; resetAt: number }>();

  return createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/healthz") {
      send(res, 200, { status: "ok", service: "banking-eos-installer" });
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/installer")) {
      await serveConsole(new URL(req.url, "http://installer.local").pathname, res);
      return;
    }
    if (!req.url?.startsWith("/api/installer/v1/")) { send(res, 404, { error: "Not found." }); return; }
    if (req.method !== "GET" && req.method !== "POST") { send(res, 405, { error: "Method not allowed." }); return; }
    if (req.method === "POST" && !String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
      send(res, 415, { error: "Content-Type must be application/json." }); return;
    }

    try {
      const authorizationHeader = req.headers.authorization;
      if (typeof authorizationHeader !== "string" || !authorizationHeader.startsWith("Bearer ") || authorizationHeader.length > 8192) {
        throw new HttpFailure(401, "A BE-004 bearer token is required.");
      }
      const actor = await options.authenticator.authenticate(req);
      if (!actor) throw new HttpFailure(401, "Authentication required.");
      const now = Date.now();
      const key = actor.actorId + ":" + actor.institutionId;
      if (requests.size > 10_000) for (const [identity, value] of requests) if (value.resetAt <= now) requests.delete(identity);
      const bucket = requests.get(key);
      if (!bucket || bucket.resetAt <= now) requests.set(key, { count: 1, resetAt: now + 60_000 });
      else if (++bucket.count > rate) throw new HttpFailure(429, "Rate limit exceeded.");
      if (!actor.actorId?.trim() || !actor.institutionId?.trim() || !actor.correlationId?.trim() || !Number.isFinite(Date.parse(actor.occurredAt))) {
        throw new HttpFailure(401, "Authenticated context is incomplete.");
      }

      const path = new URL(req.url, "http://installer.local").pathname;
      let match = path.match(/^\/api\/installer\/v1\/institutions\/([^/]+)\/configuration\/drafts$/);
      if (req.method === "POST" && match) {
        const institutionId = decodeURIComponent(match[1]);
        const body = await jsonBody(req, limit);
        const revision = body.revision;
        if (!positiveInteger(revision) || !("setup" in body)) throw new HttpFailure(400, "revision and setup are required.");
        const result = await options.runInInstitutionScope(institutionId, () => options.service.saveDraft(actor, { institutionId, revision, setup: body.setup }));
        send(res, 201, result); return;
      }

      match = path.match(/^\/api\/installer\/v1\/institutions\/([^/]+)\/configuration\/([^/]+)$/);
      if (req.method === "GET" && match) {
        const institutionId = decodeURIComponent(match[1]);
        const revision = Number(match[2]);
        if (!positiveInteger(revision)) throw new HttpFailure(400, "Invalid configuration revision.");
        const result = await options.runInInstitutionScope(institutionId, () => options.service.getDraft(actor, institutionId, revision));
        send(res, 200, result); return;
      }

      match = path.match(/^\/api\/installer\/v1\/institutions\/([^/]+)\/configuration\/([^/]+)\/approve$/);
      if (req.method === "POST" && match) {
        const institutionId = decodeURIComponent(match[1]);
        const revision = Number(match[2]);
        if (!positiveInteger(revision)) throw new HttpFailure(400, "Invalid configuration revision.");
        const result = await options.runInInstitutionScope(institutionId, () => options.service.approveDraft(actor, institutionId, revision));
        send(res, 200, result); return;
      }

      match = path.match(/^\/api\/installer\/v1\/institutions\/([^/]+)\/provisioning\/operations$/);
      if (req.method === "POST" && match) {
        const institutionId = decodeURIComponent(match[1]);
        const body = await jsonBody(req, limit);
        const revision = body.revision;
        const operationId = body.operationId;
        const plannedAt = body.plannedAt;
        if (!positiveInteger(revision) || typeof operationId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(operationId) || typeof plannedAt !== "string") {
          throw new HttpFailure(400, "A positive revision, safe operationId and plannedAt timestamp are required.");
        }
        const result = await options.runInInstitutionScope(institutionId, () => options.service.prepareProvisioning(actor, {
          institutionId, revision, operationId, plannedAt,
        }));
        send(res, 201, result); return;
      }

      match = path.match(/^\/api\/installer\/v1\/institutions\/([^/]+)\/provisioning\/operations\/([^/]+)\/approvals(?:\/(revoke))?$/);
      if (match) {
        const institutionId = decodeURIComponent(match[1]);
        const operationId = decodeURIComponent(match[2]);
        const revokeApproval = Boolean(match[3]);
        if (req.method === "GET" && !revokeApproval) {
          const records = await options.runInInstitutionScope(institutionId, () => options.externalApprovals.list(actor, institutionId, operationId));
          send(res, 200, { approvals: records }); return;
        }
        if (req.method === "POST") {
          const body = await jsonBody(req, limit);
          if (!Array.isArray(body.stepIds) || body.stepIds.length < 1 || body.stepIds.length > 100 || body.stepIds.some(id => typeof id !== "string") || new Set(body.stepIds).size !== body.stepIds.length) throw new HttpFailure(400, "stepIds must be a unique list of one to 100 external step IDs.");
          const records = await options.runInInstitutionScope(institutionId, () =>
            revokeApproval
              ? options.externalApprovals.revoke(actor, institutionId, operationId, body.stepIds as string[])
              : options.externalApprovals.approve(actor, institutionId, operationId, body.stepIds as string[]));
          send(res, 200, { approvals: records }); return;
        }
      }

      match = path.match(/^\/api\/installer\/v1\/institutions\/([^/]+)\/provisioning\/operations\/([^/]+)$/);
      if (req.method === "GET" && match) {
        const institutionId = decodeURIComponent(match[1]);
        const operationId = decodeURIComponent(match[2]);
        const result = await options.runInInstitutionScope(institutionId, () => options.service.getProvisioningStatus(actor, institutionId, operationId));
        send(res, 200, result); return;
      }
      send(res, 404, { error: "Not found." });
    } catch (error) {
      if (error instanceof HttpFailure) { send(res, error.status, { error: error.message }); return; }
      const message = error instanceof Error ? error.message : "";
      if (/denied|forbidden|not authorized|authorization|access.?denied/i.test(message) || (error instanceof Error && /authorization|forbidden/i.test(error.name))) { send(res, 403, { error: "The requested action is not authorized." }); return; }
      if (/scope|approved configuration|draft configuration|revision|setup rejected|invalid|does not match|outside the external-change plan|unique list|operation was not found/i.test(message)) {
        send(res, 409, { error: "The configuration request could not be completed.", detail: message.slice(0, 240) }); return;
      }
      send(res, 500, { error: "Installer request failed. Check the customer-managed server audit logs." });
    }
  });
}

/** Loopback is the safe default; expose through a customer-managed TLS reverse proxy only. */
export async function listenInstallerServer(options: InstallerHttpOptions): Promise<RunningInstallerServer> {
  const host = options.host ?? "127.0.0.1";
  if (!["127.0.0.1", "::1", "localhost"].includes(host) && process.env.BANKING_EOS_ALLOW_PRIVATE_BIND !== "true") {
    throw new Error("Non-loopback binding requires BANKING_EOS_ALLOW_PRIVATE_BIND=true and a customer-managed TLS/authentication gateway.");
  }
  const server = createInstallerServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 8787, host, () => { server.removeListener("error", reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Installer server did not bind to a TCP address.");
  return {
    server, address,
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}
