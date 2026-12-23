import { EventEmitter } from "events";
import { LIMITS } from "../config/limits";
import { ExecutionEventBuffer } from "./executionEventBuffer";
import {
  isTerminalStatus,
  type ExecutionDetailsResponse,
  type ExecutionEventInput,
  type ExecutionResult,
  type ExecutionStatus,
  type SubmissionSnapshot,
} from "./types";

export interface ExecutionRecord {
  snapshot: SubmissionSnapshot;
  status: ExecutionStatus;
  eventBuffer: ExecutionEventBuffer;
  result?: ExecutionResult | null;
  emitter: EventEmitter;
  createdAt: number;
}

export class ExecutionStore {
  private records = new Map<string, ExecutionRecord>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 60_000);
    this.cleanupTimer.unref();
  }

  create(snapshot: SubmissionSnapshot): ExecutionRecord {
    const record: ExecutionRecord = {
      snapshot,
      status: "QUEUED",
      eventBuffer: new ExecutionEventBuffer(),
      result: null,
      emitter: new EventEmitter(),
      createdAt: Date.now(),
    };

    // Emit initial status event
    record.eventBuffer.push({
      eventId: `${snapshot.executionId}-status-0`,
      executionId: snapshot.executionId,
      type: "STATUS",
      status: "QUEUED",
    });

    this.records.set(snapshot.executionId, record);
    return record;
  }

  get(executionId: string): ExecutionRecord | undefined {
    return this.records.get(executionId);
  }

  countActiveBySession(sessionId: string): number {
    let count = 0;
    for (const record of this.records.values()) {
      if (record.snapshot.sessionId === sessionId && !isTerminalStatus(record.status)) {
        count++;
      }
    }
    return count;
  }

  /**
   * Atomically transitions execution to a new status.
   * If already in a terminal status, returns false (no transition allowed).
   */
  transitionTo(
    executionId: string,
    targetStatus: ExecutionStatus,
    result?: ExecutionResult | null
  ): boolean {
    const record = this.records.get(executionId);
    if (!record) return false;

    if (isTerminalStatus(record.status)) {
      return false; // Terminal state is final
    }

    record.status = targetStatus;
    if (result !== undefined) {
      record.result = result;
    }

    const eventInput: ExecutionEventInput = isTerminalStatus(targetStatus)
      ? {
          eventId: `${executionId}-status-${record.eventBuffer.latestSequence}`,
          executionId,
          type: "COMPLETED",
          status: targetStatus,
          exitCode: result?.exitCode ?? null,
          durationMs: result?.durationMs ?? 0,
          outputTruncated: result?.outputTruncated ?? false,
        }
      : {
          eventId: `${executionId}-status-${record.eventBuffer.latestSequence}`,
          executionId,
          type: "STATUS",
          status: targetStatus,
        };

    const event = record.eventBuffer.push(eventInput);
    record.emitter.emit("event", event);
    return true;
  }

  emitOutputEvent(
    executionId: string,
    streamType: "STDOUT" | "STDERR",
    data: string
  ): void {
    const record = this.records.get(executionId);
    if (!record || isTerminalStatus(record.status)) return;

    const event = record.eventBuffer.push({
      eventId: `${executionId}-out-${record.eventBuffer.latestSequence}`,
      executionId,
      type: streamType,
      data,
    });

    record.emitter.emit("event", event);
  }

  toDetailsResponse(record: ExecutionRecord): ExecutionDetailsResponse {
    return {
      executionId: record.snapshot.executionId,
      status: record.status,
      snapshot: {
        language: record.snapshot.language,
        runtimeVersion: record.snapshot.runtimeVersion,
        submittedAt: record.snapshot.submittedAt,
      },
      result: record.result,
    };
  }

  private cleanupExpired(): void {
    const now = Date.now();
    for (const [id, record] of this.records.entries()) {
      if (isTerminalStatus(record.status) && now - record.createdAt > LIMITS.EXECUTION_TTL_MS) {
        record.emitter.removeAllListeners();
        this.records.delete(id);
      }
    }
  }
}

export const executionStore = new ExecutionStore();
