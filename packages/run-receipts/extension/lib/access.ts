import { timingSafeEqual } from "node:crypto";

export interface AccessConfig {
  access: "local" | "token" | "public";
  token?: string;
}

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)(:\d+)?$/i;

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Decide whether a request may read receipts. Returns a Response to send back when it may not. */
export function checkAccess(request: Request, cfg: AccessConfig): Response | undefined {
  if (cfg.access === "public") return undefined;
  if (cfg.access === "token") {
    if (!cfg.token) return new Response("run-receipts: access is 'token' but no token is configured", { status: 500 });
    const url = new URL(request.url);
    const auth = request.headers.get("authorization") ?? "";
    const given = url.searchParams.get("token") ?? (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "");
    return given && sameSecret(given, cfg.token) ? undefined : new Response("Not found", { status: 404 });
  }
  const production = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  const host = new URL(request.url).host;
  if (production || !LOOPBACK.test(host)) return new Response("Not found", { status: 404 });
  return undefined;
}

export const SESSION_ID = /^[A-Za-z0-9_-]{6,128}$/;
