import { buildApp } from "./app";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number.parseInt(process.env.PORT ?? "3001", 10);
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? "http://127.0.0.1:5173";

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port between 1 and 65535.");
}

const app = await buildApp({ frontendOrigin });

try {
  await app.listen({ host, port });
  app.log.info({ host, port }, "CodeForge API listening");
} catch (error) {
  app.log.error(error, "Failed to start CodeForge API");
  await app.close();
  process.exitCode = 1;
}

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "Shutting down gracefully");
  try {
    await app.close();
  } catch (error) {
    app.log.error(error, "Error while closing server");
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
