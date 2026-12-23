import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../session/session";

export async function issueSessionCookie(app: FastifyInstance): Promise<string> {
  const response = await app.inject({
    method: "GET",
    url: "/v1/health",
    headers: { host: "127.0.0.1:3001" },
  });

  const setCookie = response.headers["set-cookie"];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (!raw) {
    throw new Error("Expected session cookie from health endpoint.");
  }

  const pair = raw.split(";")[0];
  if (!pair.startsWith(`${SESSION_COOKIE}=`)) {
    throw new Error(`Unexpected cookie: ${pair}`);
  }
  return pair;
}

export function cookieHeaders(cookie: string, extra: Record<string, string> = {}) {
  return {
    host: "127.0.0.1:3001",
    origin: "http://127.0.0.1:5173",
    cookie,
    ...extra,
  };
}
