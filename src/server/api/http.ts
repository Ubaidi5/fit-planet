import "server-only";
import { env } from "@/server/env";
import { reportError } from "@/lib/monitoring";

/**
 * Shared plumbing for the members-app JSON API (/api/v1).
 * Every response: JSON, `no-store`, an X-Request-Id, CORS for allow-listed origins only,
 * and errors in one shape: { "error": { "code", "message" } }.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const errors = {
  badRequest: (message = "The request is not valid.") => new ApiError(400, "bad_request", message),
  unauthorized: (code = "unauthorized", message = "Sign in to continue.") => new ApiError(401, code, message),
  forbidden: (code = "forbidden", message = "You can't do that.") => new ApiError(403, code, message),
  tooMany: () => new ApiError(429, "too_many_attempts", "Too many attempts. Wait a few minutes and try again.", { "Retry-After": "60" }),
};

/** The custom header the app sends on every call. It forces a CORS preflight, so other sites can't send simple cross-site requests */
const CLIENT_HEADER = "x-requested-with";
const CLIENT_VALUE = "fitplanet-pwa";

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  return env.membersApi.allowedOrigins.includes(origin) ? origin : null;
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = allowedOrigin(request);
  if (!origin) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Expose-Headers": "X-Request-Id, Retry-After",
    Vary: "Origin",
  };
}

function baseHeaders(request: Request, requestId: string): Headers {
  return new Headers({
    ...corsHeaders(request),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Request-Id": requestId,
  });
}

/** Answer for the CORS preflight. Unknown origins get no CORS headers, so the browser blocks them */
export function preflight(request: Request) {
  const headers = new Headers(corsHeaders(request));
  if (allowedOrigin(request)) {
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, X-Requested-With");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(null, { status: 204, headers });
}

/**
 * A browser call from a page that isn't on the allow list is refused before any work is done.
 * Native apps (Capacitor) send their own fixed origin, which goes on the list too.
 * Requests with no Origin (curl, server to server) still need the client header.
 */
function assertClient(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigin(request)) throw errors.forbidden("origin_not_allowed", "This origin is not allowed.");
  if (request.headers.get(CLIENT_HEADER) !== CLIENT_VALUE) throw errors.forbidden("client_header_missing", "Missing client header.");
}

export interface ApiContext {
  request: Request;
  requestId: string;
  /** Extra headers (e.g. Set-Cookie) for the response */
  headers: Headers;
}

type Handler = (ctx: ApiContext) => Promise<unknown>;

/** Wraps a route handler: client checks, JSON response, error mapping, request id */
export function apiRoute(handler: Handler) {
  return async (request: Request) => {
    const requestId = crypto.randomUUID();
    const headers = baseHeaders(request, requestId);
    try {
      assertClient(request);
      const body = await handler({ request, requestId, headers });
      if (body === undefined) return new Response(null, { status: 204, headers });
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify(body), { status: 200, headers });
    } catch (error) {
      const apiError =
        error instanceof ApiError ? error : new ApiError(500, "server_error", "Something went wrong on our side. Please try again.");
      if (!(error instanceof ApiError)) reportError("[api] unhandled error", error, { requestId, path: new URL(request.url).pathname });
      for (const [key, value] of Object.entries(apiError.headers ?? {})) headers.set(key, value);
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify({ error: { code: apiError.code, message: apiError.message } }), {
        status: apiError.status,
        headers,
      });
    }
  };
}

/** Reads a JSON body (max 16 KB) for zod to check */
export async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw errors.badRequest("Send JSON.");
  const text = await request.text();
  if (text.length > 16_384) throw errors.badRequest("The request is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw errors.badRequest("The request body is not valid JSON.");
  }
}
