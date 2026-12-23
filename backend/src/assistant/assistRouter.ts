import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { getPinnedRuntimeVersion } from "../runtimes/registry";
import {
  buildSystemPrompt,
  buildUserMessage,
  capHistory,
  streamGemini,
} from "./assistService";
import type { AssistPayload } from "./assistTypes";

const assistPayloadSchema = z.object({
  mode: z.enum(["debug", "review", "general"]),
  language: z.enum(["python", "javascript", "go", "cpp"]),
  languageVersion: z.string().min(1).max(32),
  userPrompt: z.string().min(1).max(2000),
  exitCode: z.number().nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(12)
    .optional(),
  context: z
    .object({
      selectedCode: z.string().max(200_000).optional(),
      editorContent: z.string().max(200_000).optional(),
      stdin: z.string().max(50_000).optional(),
      compilerError: z.string().max(50_000).optional(),
      executionOutput: z.string().max(50_000).optional(),
    })
    .optional(),
});

export async function assistRouter(app: FastifyInstance): Promise<void> {
  app.post("/v1/assist", async (req: FastifyRequest, reply: FastifyReply) => {
    const parseResult = assistPayloadSchema.safeParse(req.body);
    if (!parseResult.success) {
      const message =
        parseResult.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ") || "Invalid request payload.";
      return reply.code(400).send({
        statusCode: 400,
        error: "Bad Request",
        message,
      });
    }

    const pinned = getPinnedRuntimeVersion(parseResult.data.language);
    if (!pinned || pinned !== parseResult.data.languageVersion) {
      return reply.code(400).send({
        statusCode: 400,
        error: "Bad Request",
        message: "languageVersion: unsupported runtime version.",
      });
    }

    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === "REPLACE_WITH_YOUR_KEY") {
      return reply.code(503).send({
        statusCode: 503,
        error: "Service Unavailable",
        message: "AI service is not configured.",
      });
    }

    const payload: AssistPayload = {
      ...parseResult.data,
      history: capHistory(parseResult.data.history),
    };

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const systemPrompt = buildSystemPrompt(payload.mode);
    const userMessage = buildUserMessage(payload);

    try {
      for await (const token of streamGemini(systemPrompt, userMessage)) {
        if (reply.raw.destroyed || reply.raw.writableEnded) {
          break;
        }
        reply.raw.write(`event: token\ndata: ${JSON.stringify({ text: token })}\n\n`);
      }

      if (!reply.raw.destroyed && !reply.raw.writableEnded) {
        reply.raw.write(`event: done\ndata: {}\n\n`);
      }
    } catch (error: unknown) {
      req.log.error(error, "Failed to stream AI assistance");
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.write(
          `event: error\ndata: ${JSON.stringify({ message: "The assistant could not complete this request." })}\n\n`
        );
      }
    } finally {
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  });
}
