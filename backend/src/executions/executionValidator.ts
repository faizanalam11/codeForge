import { LIMITS } from "../config/limits";
import { getRuntime } from "../runtimes/registry";
import { BadRequestError } from "../shared/errors";
import type { SubmitExecutionRequestBody } from "./types";

export function validateSubmitRequest(body: unknown): SubmitExecutionRequestBody {
  if (!body || typeof body !== "object") {
    throw new BadRequestError("Request body must be a JSON object.");
  }

  const { idempotencyKey, language, runtimeVersion, source, stdin } = body as Record<
    string,
    unknown
  >;

  if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
    throw new BadRequestError("idempotencyKey must be a non-empty string.");
  }

  if (typeof language !== "string" || language.trim().length === 0) {
    throw new BadRequestError("language must be specified.");
  }

  if (typeof runtimeVersion !== "string" || runtimeVersion.trim().length === 0) {
    throw new BadRequestError("runtimeVersion must be specified.");
  }

  const runtime = getRuntime(language, runtimeVersion.trim());
  if (!runtime) {
    throw new BadRequestError(
      `Unsupported language or runtime version: "${language}" "${runtimeVersion}".`
    );
  }

  if (typeof source !== "string" || source.trim().length === 0) {
    throw new BadRequestError("source must be a non-empty string.");
  }

  const sourceBytes = Buffer.byteLength(source, "utf-8");
  if (sourceBytes > LIMITS.MAX_SOURCE_BYTES) {
    throw new BadRequestError(
      `Source exceeds maximum allowed size of ${LIMITS.MAX_SOURCE_BYTES} bytes.`
    );
  }

  let sanitizedStdin = "";
  if (stdin !== undefined && stdin !== null) {
    if (typeof stdin !== "string") {
      throw new BadRequestError("stdin must be a string if provided.");
    }
    const stdinBytes = Buffer.byteLength(stdin, "utf-8");
    if (stdinBytes > LIMITS.MAX_STDIN_BYTES) {
      throw new BadRequestError(
        `stdin exceeds maximum allowed size of ${LIMITS.MAX_STDIN_BYTES} bytes.`
      );
    }
    sanitizedStdin = stdin;
  }

  return {
    idempotencyKey: idempotencyKey.trim(),
    language: language.trim().toLowerCase(),
    runtimeVersion: runtime.version,
    source,
    stdin: sanitizedStdin,
  };
}
