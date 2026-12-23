import type { FastifyReply, FastifyRequest } from "fastify";

export async function hostValidator(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const host = req.headers.host;
  if (!host) {
    return reply.code(400).send({ error: "Missing Host header." });
  }

  // Allow standard local dev hosts
  const isLocalHost =
    host.startsWith("127.0.0.1:") ||
    host.startsWith("localhost:") ||
    host === "127.0.0.1" ||
    host === "localhost";

  if (!isLocalHost) {
    return reply.code(400).send({ error: "Invalid Host header." });
  }
}
