import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { LIMITS } from "../config/limits";
import { executionService } from "./executionService";
import { isTerminalStatus, type ExecutionEvent } from "./types";

function formatSSE(event: ExecutionEvent): string {
  return `id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function executionRouter(app: FastifyInstance): Promise<void> {
  app.post("/v1/executions", async (req: FastifyRequest, reply: FastifyReply) => {
    const response = await executionService.submit(req.body, req.sessionId);
    return reply.code(202).send(response);
  });

  app.get(
    "/v1/executions/:executionId",
    async (
      req: FastifyRequest<{ Params: { executionId: string } }>,
      reply: FastifyReply
    ) => {
      const details = executionService.getDetails(req.params.executionId, req.sessionId);
      return reply.code(200).send(details);
    }
  );

  app.post(
    "/v1/executions/:executionId/cancel",
    async (
      req: FastifyRequest<{ Params: { executionId: string } }>,
      reply: FastifyReply
    ) => {
      await executionService.cancel(req.params.executionId, req.sessionId);
      return reply.code(200).send({ status: "CANCELLED" });
    }
  );

  app.get(
    "/v1/executions/:executionId/events",
    async (
      req: FastifyRequest<{ Params: { executionId: string } }>,
      reply: FastifyReply
    ) => {
      const record = executionService.requireOwnedRecord(
        req.params.executionId,
        req.sessionId
      );

      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": req.headers.origin || "",
        "Access-Control-Allow-Credentials": "true",
      });

      reply.raw.write("retry: 86400000\n\n");

      const lastEventIdHeader = req.headers["last-event-id"];
      const lastSequence = lastEventIdHeader
        ? parseInt(String(lastEventIdHeader), 10)
        : null;

      const replay = record.eventBuffer.replaySince(lastSequence);
      if (replay === null) {
        const snapshotEvent: ExecutionEvent = {
          eventId: `${record.snapshot.executionId}-snapshot`,
          executionId: record.snapshot.executionId,
          sequence: record.eventBuffer.latestSequence,
          type: "SNAPSHOT",
          executionIdSnapshot: record.snapshot.executionId,
          status: record.status,
          result: record.result,
        };
        reply.raw.write(formatSSE(snapshotEvent));
      } else {
        for (const event of replay) {
          reply.raw.write(formatSSE(event));
        }
      }

      if (isTerminalStatus(record.status)) {
        reply.raw.end();
        return;
      }

      const eventListener = (event: ExecutionEvent) => {
        try {
          reply.raw.write(formatSSE(event));
          if (
            event.type === "COMPLETED" ||
            (event.type === "STATUS" && isTerminalStatus(event.status))
          ) {
            reply.raw.end();
          }
        } catch {
          // Connection likely closed
        }
      };

      record.emitter.on("event", eventListener);

      const heartbeatTimer = setInterval(() => {
        try {
          reply.raw.write(": heartbeat\n\n");
        } catch {
          clearInterval(heartbeatTimer);
        }
      }, LIMITS.SSE_HEARTBEAT_INTERVAL_MS);
      heartbeatTimer.unref();

      reply.raw.on("close", () => {
        record.emitter.off("event", eventListener);
        clearInterval(heartbeatTimer);
      });
    }
  );
}
