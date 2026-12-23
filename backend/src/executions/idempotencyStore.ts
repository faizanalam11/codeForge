import { createHash } from "crypto";
import { LIMITS } from "../config/limits";
import { ConflictError } from "../shared/errors";
import type { ExecutionStatus } from "./types";

interface IdempotencyRecord {
  executionId: string;
  status: ExecutionStatus;
  payloadHash: string;
  sessionId: string;
  expiresAt: number;
}

export function computePayloadHash(
  language: string,
  runtimeVersion: string,
  source: string,
  stdin = ""
): string {
  return createHash("sha256")
    .update(`${language}\0${runtimeVersion}\0${source}\0${stdin}`)
    .digest("hex");
}

export class IdempotencyStore {
  private records = new Map<string, IdempotencyRecord>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 60_000);
    this.cleanupTimer.unref();
  }

  /**
   * Checks if an idempotency key exists.
   * If existing key matches the payload, returns existing execution info.
   * If existing key has a different payload, throws ConflictError.
   * If not found or expired, returns null.
   */
  getExisting(
    idempotencyKey: string,
    payloadHash: string,
    sessionId: string
  ): { executionId: string; status: ExecutionStatus } | null {
    const now = Date.now();
    const existing = this.records.get(idempotencyKey);

    if (existing && existing.expiresAt > now) {
      if (existing.sessionId !== sessionId) {
        return null;
      }
      if (existing.payloadHash !== payloadHash) {
        throw new ConflictError(
          "Idempotency key was previously used with a different submission payload.",
          "IDEMPOTENCY_PAYLOAD_MISMATCH"
        );
      }
      return { executionId: existing.executionId, status: existing.status };
    }

    return null;
  }

  /**
   * Reserves a new idempotency key for an execution.
   */
  reserve(
    idempotencyKey: string,
    sessionId: string,
    payloadHash: string,
    executionId: string
  ): void {
    const now = Date.now();
    this.records.set(idempotencyKey, {
      executionId,
      status: "QUEUED",
      payloadHash,
      sessionId,
      expiresAt: now + LIMITS.IDEMPOTENCY_TTL_MS,
    });
  }

  updateStatus(idempotencyKey: string, status: ExecutionStatus): void {
    const record = this.records.get(idempotencyKey);
    if (record) {
      record.status = status;
    }
  }

  private cleanupExpired(): void {
    const now = Date.now();
    for (const [key, record] of this.records.entries()) {
      if (record.expiresAt <= now) {
        this.records.delete(key);
      }
    }
  }
}

export const idempotencyStore = new IdempotencyStore();
