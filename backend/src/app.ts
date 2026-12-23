import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import { dockerExecutionProvider } from "./execution-providers/DockerExecutionProvider";
import { assistRouter } from "./assistant/assistRouter";
import { executionRouter } from "./executions/executionRouter";
import { executionService } from "./executions/executionService";
import { csrfGuard } from "./middleware/csrfGuard";
import { fetchMetadataValidator } from "./middleware/fetchMetadata";
import { hostValidator } from "./middleware/hostValidator";
import { rateLimiter } from "./middleware/rateLimiter";
import { resolveRequestSession } from "./session/session";
import { ApiError } from "./shared/errors";

type AppOptions = {
  frontendOrigin: string;
};

declare module "fastify" {
  interface FastifyRequest {
    sessionId: string;
  }
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? "info",
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "res.headers.set-cookie",
      ],
    },
    bodyLimit: 1_048_576,
    requestTimeout: 10_000,
  });

  app.decorateRequest("sessionId", "");

  await dockerExecutionProvider.reconcileOrphansOnStartup();

  await app.register(cors, {
    origin: options.frontendOrigin,
    credentials: true,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-CodeForge-Request",
      "Last-Event-ID",
    ],
  });

  app.addHook("onRequest", hostValidator);
  app.addHook("onRequest", async (req, reply) => {
    req.sessionId = resolveRequestSession(req, reply);
  });
  app.addHook("onRequest", csrfGuard);
  app.addHook("onRequest", fetchMetadataValidator);
  app.addHook("onRequest", rateLimiter);

  app.get("/v1/health", async () => ({
    status: "ok",
    service: "codeforge-backend",
    timestamp: new Date().toISOString(),
  }));

  await app.register(executionRouter);
  await app.register(assistRouter);

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        statusCode: error.statusCode,
        error: error.code,
        code: error.code,
        message: error.message,
      });
    }

    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    app.log.error(error);
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred.";
    return reply.code(statusCode).send({
      statusCode,
      error: statusCode === 500 ? "Internal Server Error" : "Error",
      code: (error as { code?: string }).code ?? "ERROR",
      message: statusCode === 500 ? "An unexpected internal error occurred." : errorMessage,
    });
  });

  app.addHook("onClose", async () => {
    await executionService.drain();
    await dockerExecutionProvider.reconcileOrphansOnStartup();
  });

  app.log.warn(
    "[SECURITY NOTICE] CodeForge localhost execution uses a Docker sandbox. " +
      "Docker is a development isolation boundary, not a production hostile multi-tenant sandbox."
  );

  return app;
}
