import type { FastifyReply, FastifyRequest } from "fastify";

export async function fetchMetadataValidator(
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!req.url.startsWith("/v1/executions")) return;
  if (req.method === "GET" || req.method === "OPTIONS" || req.method === "HEAD") return;

  const fetchSite = req.headers["sec-fetch-site"];
  // If browser provides sec-fetch-site, it must be same-origin, same-site, or none (direct dev tool)
  if (
    fetchSite &&
    fetchSite !== "same-origin" &&
    fetchSite !== "same-site" &&
    fetchSite !== "none"
  ) {
    return reply.code(403).send({
      statusCode: 403,
      error: "Forbidden",
      message: "Cross-site execution submissions are rejected.",
    });
  }
}
