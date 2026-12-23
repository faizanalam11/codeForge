import type { FastifyReply, FastifyRequest } from "fastify";
import { LIMITS } from "../config/limits";

interface RateRecord {
  count: number;
  resetAt: number;
}

const ipBuckets = new Map<string, RateRecord>();

export async function rateLimiter(
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (req.method === "GET" || req.method === "OPTIONS" || req.method === "HEAD") return;
  if (!req.url.startsWith("/v1/executions") && !req.url.startsWith("/v1/assist")) return;

  const ip = req.ip || "127.0.0.1";
  const now = Date.now();
  const windowMs = 60_000;

  let record = ipBuckets.get(ip);
  if (!record || now > record.resetAt) {
    record = { count: 1, resetAt: now + windowMs };
    ipBuckets.set(ip, record);
    return;
  }

  record.count++;
  if (record.count > LIMITS.MAX_SUBMISSIONS_PER_MINUTE) {
    return reply.code(429).send({
      statusCode: 429,
      error: "Too Many Requests",
      message: "Submission rate limit exceeded. Please wait a minute before submitting again.",
    });
  }
}
