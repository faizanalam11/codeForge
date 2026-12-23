import { randomBytes } from "crypto";
import type { FastifyReply, FastifyRequest } from "fastify";

export const SESSION_COOKIE = "codeforge_session";

const issuedSessions = new Set<string>();

export function generateSessionId(): string {
  return `sess_${randomBytes(16).toString("hex")}`;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name.length > 0) {
      cookies[name] = decodeURIComponent(value);
    }
  }

  return cookies;
}

export function serializeSessionCookie(sessionId: string): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(sessionId)}; HttpOnly; Path=/; SameSite=Lax`;
}

export function resolveRequestSession(
  req: FastifyRequest,
  reply: FastifyReply
): string {
  const cookies = parseCookies(req.headers.cookie);
  const presented = cookies[SESSION_COOKIE];

  if (presented && issuedSessions.has(presented)) {
    return presented;
  }

  const sessionId = generateSessionId();
  issuedSessions.add(sessionId);
  reply.header("Set-Cookie", serializeSessionCookie(sessionId));
  return sessionId;
}

export function readCookieHeaderFromResponse(
  setCookie: string | string[] | undefined
): string | undefined {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (!raw) return undefined;
  const pair = raw.split(";")[0];
  return pair;
}
