import type { ExecutionResult } from "../executions/types";
import type { RuntimeDefinition } from "../runtimes/types";

export interface ExecutionLaunchParams {
  executionId: string;
  runtime: RuntimeDefinition;
  workspacePath: string;
  stdin: string;
  onStdoutChunk: (chunk: string) => void;
  onStderrChunk: (chunk: string) => void;
}

export interface CompileLaunchParams {
  executionId: string;
  runtime: RuntimeDefinition;
  workspacePath: string;
  onStdoutChunk: (chunk: string) => void;
  onStderrChunk: (chunk: string) => void;
}

export interface CompileResult {
  ok: boolean;
  result: ExecutionResult;
}

export interface ExecutionProvider {
  createWorkspace(executionId: string, sourceFileName: string, source: string): Promise<string>;
  compile?(params: CompileLaunchParams): Promise<CompileResult>;
  applyRuntimeMemoryLimit?(executionId: string, runtime: RuntimeDefinition): Promise<void>;
  execute(params: ExecutionLaunchParams): Promise<ExecutionResult>;
  terminate(executionId: string): Promise<void>;
  destroyWorkspace(executionId: string): Promise<void>;
  reconcileOrphansOnStartup(): Promise<void>;
  inspectAbortStatus?(executionId: string): Promise<
    "TIMED_OUT" | "MEMORY_LIMIT_EXCEEDED" | "OUTPUT_LIMIT_EXCEEDED" | "CANCELLED" | null
  >;
}
