export type ExecutionStatus =
  | "QUEUED"
  | "COMPILING"
  | "RUNNING"
  | "SUCCEEDED"
  | "COMPILATION_FAILED"
  | "EXITED_NON_ZERO"
  | "TIMED_OUT"
  | "MEMORY_LIMIT_EXCEEDED"
  | "OUTPUT_LIMIT_EXCEEDED"
  | "CANCELLED"
  | "INFRASTRUCTURE_ERROR";

export const TERMINAL_STATUSES: ReadonlySet<ExecutionStatus> = new Set<ExecutionStatus>([
  "SUCCEEDED",
  "COMPILATION_FAILED",
  "EXITED_NON_ZERO",
  "TIMED_OUT",
  "MEMORY_LIMIT_EXCEEDED",
  "OUTPUT_LIMIT_EXCEEDED",
  "CANCELLED",
  "INFRASTRUCTURE_ERROR",
]);

export function isTerminalStatus(status: ExecutionStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export interface SubmissionSnapshot {
  executionId: string;
  idempotencyKey: string;
  sessionId: string;
  language: string;
  runtimeVersion: string;
  source: string;
  stdin: string;
  submittedAt: string;
}

export interface ExecutionResult {
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  outputTruncated: boolean;
}

export type ExecutionEvent =
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "STATUS";
      status: ExecutionStatus;
    }
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "STDOUT" | "STDERR";
      data: string;
      truncated?: boolean;
    }
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "COMPLETED";
      status: ExecutionStatus;
      exitCode: number | null;
      durationMs: number;
      outputTruncated: boolean;
    }
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "SNAPSHOT";
      executionIdSnapshot: string;
      status: ExecutionStatus;
      result?: ExecutionResult | null;
    };

export type ExecutionEventInput =
  | {
      eventId: string;
      executionId: string;
      type: "STATUS";
      status: ExecutionStatus;
    }
  | {
      eventId: string;
      executionId: string;
      type: "STDOUT" | "STDERR";
      data: string;
      truncated?: boolean;
    }
  | {
      eventId: string;
      executionId: string;
      type: "COMPLETED";
      status: ExecutionStatus;
      exitCode: number | null;
      durationMs: number;
      outputTruncated: boolean;
    }
  | {
      eventId: string;
      executionId: string;
      type: "SNAPSHOT";
      executionIdSnapshot: string;
      status: ExecutionStatus;
      result?: ExecutionResult | null;
    };

export interface SubmitExecutionRequestBody {
  idempotencyKey: string;
  language: string;
  runtimeVersion: string;
  source: string;
  stdin?: string;
}

export interface SubmitExecutionResponse {
  executionId: string;
  status: "QUEUED" | ExecutionStatus;
}

export interface ExecutionDetailsResponse {
  executionId: string;
  status: ExecutionStatus;
  snapshot: {
    language: string;
    runtimeVersion: string;
    submittedAt: string;
  };
  result?: ExecutionResult | null;
}
