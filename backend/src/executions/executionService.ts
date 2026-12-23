import { LIMITS } from "../config/limits";
import { dockerExecutionProvider } from "../execution-providers/DockerExecutionProvider";
import { getRuntime } from "../runtimes/registry";
import {
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
} from "../shared/errors";
import { generateExecutionId } from "../shared/idGenerator";
import { executionStore } from "./executionStore";
import { computePayloadHash, idempotencyStore } from "./idempotencyStore";
import {
  isTerminalStatus,
  type ExecutionDetailsResponse,
  type ExecutionStatus,
  type SubmissionSnapshot,
  type SubmitExecutionResponse,
} from "./types";
import { validateSubmitRequest } from "./executionValidator";

export class ExecutionService {
  private inflight = new Set<Promise<void>>();

  async drain(): Promise<void> {
    await Promise.allSettled([...this.inflight]);
  }

  async submit(
    rawBody: unknown,
    sessionId: string
  ): Promise<SubmitExecutionResponse> {
    const validated = validateSubmitRequest(rawBody);
    const { idempotencyKey, language, runtimeVersion, source, stdin = "" } = validated;

    const payloadHash = computePayloadHash(language, runtimeVersion, source, stdin);
    const existing = idempotencyStore.getExisting(idempotencyKey, payloadHash, sessionId);
    if (existing) {
      return existing;
    }

    const activeExecutions = executionStore.countActiveBySession(sessionId);
    if (activeExecutions >= LIMITS.MAX_CONCURRENT_PER_SESSION) {
      throw new TooManyRequestsError(
        "Another execution is currently running. Please wait for it to finish or cancel it."
      );
    }

    const newExecutionId = generateExecutionId();
    idempotencyStore.reserve(idempotencyKey, sessionId, payloadHash, newExecutionId);

    const snapshot: SubmissionSnapshot = {
      executionId: newExecutionId,
      idempotencyKey,
      sessionId,
      language,
      runtimeVersion,
      source,
      stdin,
      submittedAt: new Date().toISOString(),
    };

    executionStore.create(snapshot);
    const lifecycle = this.runExecutionLifecycle(snapshot).finally(() => {
      this.inflight.delete(lifecycle);
    });
    this.inflight.add(lifecycle);

    return {
      executionId: newExecutionId,
      status: "QUEUED",
    };
  }

  async cancel(executionId: string, sessionId: string): Promise<void> {
    const record = this.requireOwnedRecord(executionId, sessionId);

    if (isTerminalStatus(record.status)) {
      throw new ConflictError(`Execution ${executionId} is already finished.`);
    }

    await dockerExecutionProvider.terminate(executionId);

    executionStore.transitionTo(executionId, "CANCELLED", {
      exitCode: null,
      signal: "SIGKILL",
      stdout: "",
      stderr: "Execution was cancelled by the user.",
      durationMs: 0,
      outputTruncated: false,
    });
    idempotencyStore.updateStatus(record.snapshot.idempotencyKey, "CANCELLED");
  }

  getDetails(executionId: string, sessionId: string): ExecutionDetailsResponse {
    const record = this.requireOwnedRecord(executionId, sessionId);
    return executionStore.toDetailsResponse(record);
  }

  private wasCancelled(executionId: string): boolean {
    return executionStore.get(executionId)?.status === "CANCELLED";
  }

  requireOwnedRecord(executionId: string, sessionId: string) {
    const record = executionStore.get(executionId);
    if (!record || record.snapshot.sessionId !== sessionId) {
      throw new NotFoundError(`Execution ${executionId} not found.`);
    }
    return record;
  }

  private async runExecutionLifecycle(snapshot: SubmissionSnapshot): Promise<void> {
    const { executionId, language, runtimeVersion, source, stdin } = snapshot;
    const runtime = getRuntime(language, runtimeVersion);
    if (!runtime) {
      executionStore.transitionTo(executionId, "INFRASTRUCTURE_ERROR");
      return;
    }

    let workspacePath = "";
    try {
      await dockerExecutionProvider.prepareRuntime(executionId, runtime);
      workspacePath = await dockerExecutionProvider.createWorkspace(
        executionId,
        runtime.sourceFileName,
        source
      );

      if (this.wasCancelled(executionId)) {
        await dockerExecutionProvider.terminate(executionId);
        return;
      }

      if (runtime.compilation && dockerExecutionProvider.compile) {
        executionStore.transitionTo(executionId, "COMPILING");
        idempotencyStore.updateStatus(snapshot.idempotencyKey, "COMPILING");

        const compiled = await dockerExecutionProvider.compile({
          executionId,
          runtime,
          workspacePath,
          onStdoutChunk: (chunk) => {
            executionStore.emitOutputEvent(executionId, "STDOUT", chunk);
          },
          onStderrChunk: (chunk) => {
            executionStore.emitOutputEvent(executionId, "STDERR", chunk);
          },
        });

        const compileAbort = await dockerExecutionProvider.inspectAbortStatus?.(executionId);
        if (compileAbort) {
          executionStore.transitionTo(executionId, compileAbort, compiled.result);
          idempotencyStore.updateStatus(snapshot.idempotencyKey, compileAbort);
          return;
        }

        if (!compiled.ok) {
          const status: ExecutionStatus = compiled.result.outputTruncated
            ? "OUTPUT_LIMIT_EXCEEDED"
            : "COMPILATION_FAILED";
          executionStore.transitionTo(executionId, status, compiled.result);
          idempotencyStore.updateStatus(snapshot.idempotencyKey, status);
          return;
        }

        if (dockerExecutionProvider.applyRuntimeMemoryLimit) {
          await dockerExecutionProvider.applyRuntimeMemoryLimit(executionId, runtime);
        }
      }

      if (this.wasCancelled(executionId)) {
        await dockerExecutionProvider.terminate(executionId);
        return;
      }

      executionStore.transitionTo(executionId, "RUNNING");
      idempotencyStore.updateStatus(snapshot.idempotencyKey, "RUNNING");

      const result = await dockerExecutionProvider.execute({
        executionId,
        runtime,
        workspacePath,
        stdin,
        onStdoutChunk: (chunk) => {
          executionStore.emitOutputEvent(executionId, "STDOUT", chunk);
        },
        onStderrChunk: (chunk) => {
          executionStore.emitOutputEvent(executionId, "STDERR", chunk);
        },
      });

      const providerAbortStatus =
        (await dockerExecutionProvider.inspectAbortStatus?.(executionId)) ?? null;

      let terminalStatus: ExecutionStatus;
      if (providerAbortStatus) {
        terminalStatus = providerAbortStatus;
      } else if (result.outputTruncated) {
        terminalStatus = "OUTPUT_LIMIT_EXCEEDED";
      } else if (result.exitCode === 0) {
        terminalStatus = "SUCCEEDED";
      } else {
        terminalStatus = "EXITED_NON_ZERO";
      }

      executionStore.transitionTo(executionId, terminalStatus, result);
      idempotencyStore.updateStatus(snapshot.idempotencyKey, terminalStatus);
    } catch {
      if (!this.wasCancelled(executionId)) {
        executionStore.transitionTo(executionId, "INFRASTRUCTURE_ERROR");
        idempotencyStore.updateStatus(snapshot.idempotencyKey, "INFRASTRUCTURE_ERROR");
      }
    } finally {
      if (workspacePath) {
        await dockerExecutionProvider.destroyWorkspace(executionId);
      } else {
        await dockerExecutionProvider.destroyWorkspace(executionId);
      }
    }
  }
}

export const executionService = new ExecutionService();
