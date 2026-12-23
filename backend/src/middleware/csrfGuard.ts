import type { FastifyReply, FastifyRequest } from "fastify";

export async function csrfGuard(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  // Only guard mutating API requests
  if (req.method === "GET" || req.method === "OPTIONS" || req.method === "HEAD") {
    return;
  }

  if (!req.url.startsWith("/v1/")) {
    return;
  }

  const csrfHeader = req.headers["x-codeforge-request"];
  if (csrfHeader !== "1") {
    return reply.code(403).send({
      statusCode: 403,
      error: "Forbidden",
      message: "Missing or invalid X-CodeForge-Request protection header.",
    });
  }
}
