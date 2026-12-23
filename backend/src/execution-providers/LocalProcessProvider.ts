import { spawn, type ChildProcess } from "child_process";
import path from "path";
import type { ExecutionResult, ExecutionStatus } from "../executions/types";
import type { RuntimeDefinition } from "../runtimes/types";
import type { ExecutionLaunchParams, ExecutionProvider } from "./ExecutionProvider";
import { OutputCollector } from "./outputCollector";
import { sanitizeOutputPaths } from "../shared/pathSanitizer";
import {
  getProcessStartTime,
  terminateProcessWithVerification,
} from "./processTerminator";
import { workspaceManager } from "./workspaceManager";

interface ActiveProcessHandle {
  child: ChildProcess;
  pid: number;
  completionPromise: Promise<{ exitCode: number | null; signal: string | null }>;
  markTerminalReason: (status: ExecutionStatus) => void;
  abortedStatus: ExecutionStatus | null;
}

export class LocalProcessProvider implements ExecutionProvider {
  private activeProcesses = new Map<string, ActiveProcessHandle>();
  private lastAbortedStatuses = new Map<string, ExecutionStatus>();

  async createWorkspace(
    executionId: string,
    sourceFileName: string,
    source: string
  ): Promise<string> {
    return workspaceManager.createWorkspace(executionId, sourceFileName, source);
  }

  async destroyWorkspace(executionId: string): Promise<void> {
    return workspaceManager.destroyWorkspace(executionId);
  }

  async reconcileOrphansOnStartup(): Promise<void> {
    return workspaceManager.reconcileOrphans();
  }

  async terminate(executionId: string): Promise<void> {
    this.lastAbortedStatuses.set(executionId, "CANCELLED");
    const handle = this.activeProcesses.get(executionId);
    if (!handle) return;

    handle.abortedStatus = "CANCELLED";
    await terminateProcessWithVerification(handle.pid, handle.completionPromise);
  }

  async execute(params: ExecutionLaunchParams): Promise<ExecutionResult> {
    const { executionId, runtime, workspacePath, stdin, onStdoutChunk, onStderrChunk } =
      params;

    const env = this.buildEnvironment(runtime, workspacePath);

    // 1. If runtime requires compilation, execute compilation stage first
    if (runtime.compilation && runtime.compileCommand) {
      const compileCmd = runtime.compileCommand;
      const compileArgs = compileCmd.args(runtime.sourceFileName, compileCmd.outputBinaryName);
      const compileStartTime = Date.now();
      const compileOutputCollector = new OutputCollector();

      const compileChild = spawn(compileCmd.executable, compileArgs, {
        cwd: workspacePath,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: true,
      });

      const compilePid = compileChild.pid ?? -1;

      const compileCompletionPromise = new Promise<{
        exitCode: number | null;
        signal: string | null;
      }>((resolve) => {
        compileChild.on("close", (exitCode, signal) => {
          resolve({ exitCode, signal });
        });
        compileChild.on("error", () => {
          resolve({ exitCode: -1, signal: "SPAWN_ERROR" });
        });
      });

      const compileHandle: ActiveProcessHandle = {
        child: compileChild,
        pid: compilePid,
        completionPromise: compileCompletionPromise,
        markTerminalReason: (status: ExecutionStatus) => {
          compileHandle.abortedStatus = status;
        },
        abortedStatus: null,
      };
      this.activeProcesses.set(executionId, compileHandle);

      // Listen to compile stderr & stdout (diagnostics)
      compileChild.stderr?.on("data", (chunk: Buffer | string) => {
        const rawText = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
        const text = sanitizeOutputPaths(rawText, workspacePath, runtime.sourceFileName);
        const { chunkToEmit } = compileOutputCollector.appendStderr(text);
        if (chunkToEmit.length > 0) {
          onStderrChunk(chunkToEmit);
        }
      });

      compileChild.stdout?.on("data", (chunk: Buffer | string) => {
        const rawText = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
        const text = sanitizeOutputPaths(rawText, workspacePath, runtime.sourceFileName);
        const { chunkToEmit } = compileOutputCollector.appendStdout(text);
        if (chunkToEmit.length > 0) {
          onStdoutChunk(chunkToEmit);
        }
      });

      // Compilation timeout watchdog
      const compileTimeoutTimer = setTimeout(() => {
        this.lastAbortedStatuses.set(executionId, "TIMED_OUT");
        compileHandle.abortedStatus = "TIMED_OUT";
        void terminateProcessWithVerification(compilePid, compileCompletionPromise);
      }, compileCmd.timeoutMs);
      compileTimeoutTimer.unref();

      let compileExitCode: number | null = null;
      let compileSignal: string | null = null;
      try {
        const res = await compileCompletionPromise;
        compileExitCode = res.exitCode;
        compileSignal = res.signal;
      } finally {
        clearTimeout(compileTimeoutTimer);
        this.activeProcesses.delete(executionId);
      }

      // Check if compilation was aborted (cancelled by user or timed out)
      if (compileHandle.abortedStatus) {
        return {
          exitCode: compileExitCode ?? 1,
          signal: compileSignal,
          stdout: sanitizeOutputPaths(compileOutputCollector.getStdout(), workspacePath, runtime.sourceFileName),
          stderr: sanitizeOutputPaths(compileOutputCollector.getStderr(), workspacePath, runtime.sourceFileName),
          durationMs: Date.now() - compileStartTime,
          outputTruncated: false,
        };
      }

      // If compilation failed with non-zero exit code, return early with diagnostics
      if (compileExitCode !== 0) {
        return {
          exitCode: compileExitCode ?? 1,
          signal: compileSignal,
          stdout: sanitizeOutputPaths(compileOutputCollector.getStdout(), workspacePath, runtime.sourceFileName),
          stderr: sanitizeOutputPaths(compileOutputCollector.getStderr(), workspacePath, runtime.sourceFileName),
          durationMs: Date.now() - compileStartTime,
          outputTruncated: false,
        };
      }
    }

    // 2. Program Execution Phase
    const executable =
      runtime.compilation && runtime.compileCommand
        ? path.join(workspacePath, runtime.compileCommand.outputBinaryName)
        : runtime.executable;
    const args =
      runtime.compilation && runtime.compileCommand
        ? []
        : runtime.args(runtime.sourceFileName);

    const outputCollector = new OutputCollector();
    const startTime = Date.now();

    const child = spawn(executable, args, {
      cwd: workspacePath,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    const pid = child.pid ?? -1;

    // Create completion promise immediately upon spawn
    const completionPromise = new Promise<{
      exitCode: number | null;
      signal: string | null;
    }>((resolve) => {
      child.on("close", (exitCode, signal) => {
        resolve({ exitCode, signal });
      });
      child.on("error", () => {
        resolve({ exitCode: -1, signal: "SPAWN_ERROR" });
      });
    });

    const handle: ActiveProcessHandle = {
      child,
      pid,
      completionPromise,
      markTerminalReason: (status: ExecutionStatus) => {
        handle.abortedStatus = status;
      },
      abortedStatus: null,
    };
    this.activeProcesses.set(executionId, handle);

    // Attach stdout and stderr listeners IMMEDIATELY — synchronously before any await
    child.stdout?.on("data", (chunk: Buffer | string) => {
      const rawText = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      const text = sanitizeOutputPaths(rawText, workspacePath, runtime.sourceFileName);
      const { chunkToEmit, shouldHalt } = outputCollector.appendStdout(text);
      if (chunkToEmit.length > 0) {
        onStdoutChunk(chunkToEmit);
      }
      if (shouldHalt) {
        this.lastAbortedStatuses.set(executionId, "OUTPUT_LIMIT_EXCEEDED");
        handle.abortedStatus = "OUTPUT_LIMIT_EXCEEDED";
        void terminateProcessWithVerification(pid, completionPromise);
      }
    });

    child.stderr?.on("data", (chunk: Buffer | string) => {
      const rawText = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      const text = sanitizeOutputPaths(rawText, workspacePath, runtime.sourceFileName);
      const { chunkToEmit, shouldHalt } = outputCollector.appendStderr(text);
      if (chunkToEmit.length > 0) {
        onStderrChunk(chunkToEmit);
      }
      if (shouldHalt) {
        this.lastAbortedStatuses.set(executionId, "OUTPUT_LIMIT_EXCEEDED");
        handle.abortedStatus = "OUTPUT_LIMIT_EXCEEDED";
        void terminateProcessWithVerification(pid, completionPromise);
      }
    });

    // Pipe stdin and close immediately to send EOF
    if (child.stdin) {
      if (stdin && stdin.length > 0) {
        child.stdin.write(stdin);
      }
      child.stdin.end();
    }

    // Record persistent execution manifest for crash recovery (async in background)
    if (pid > 0) {
      void (async () => {
        const processStartTime = (await getProcessStartTime(pid)) ?? Date.now();
        await workspaceManager.writeManifest(
          executionId,
          pid,
          processStartTime,
          runtime.id
        );
      })();
    }

    // Wall-clock timeout watchdog
    const timeoutMs = runtime.resourcePolicy.timeoutMs;
    const timeoutTimer = setTimeout(() => {
      this.lastAbortedStatuses.set(executionId, "TIMED_OUT");
      handle.abortedStatus = "TIMED_OUT";
      void terminateProcessWithVerification(pid, completionPromise);
    }, timeoutMs);
    timeoutTimer.unref();

    try {
      const { exitCode, signal } = await completionPromise;
      clearTimeout(timeoutTimer);

      const durationMs = Date.now() - startTime;
      const finalStdout = sanitizeOutputPaths(
        outputCollector.getStdout(),
        workspacePath,
        runtime.sourceFileName
      );
      const finalStderr = sanitizeOutputPaths(
        outputCollector.getStderr(),
        workspacePath,
        runtime.sourceFileName
      );

      return {
        exitCode,
        signal,
        stdout: finalStdout,
        stderr: finalStderr,
        durationMs,
        outputTruncated: outputCollector.isTruncated,
      };
    } finally {
      this.activeProcesses.delete(executionId);
    }
  }

  getActiveAbortedStatus(executionId: string): ExecutionStatus | null {
    const active = this.activeProcesses.get(executionId)?.abortedStatus;
    if (active) return active;
    const last = this.lastAbortedStatuses.get(executionId);
    if (last) {
      this.lastAbortedStatuses.delete(executionId);
      return last;
    }
    return null;
  }

  private buildEnvironment(
    runtime: RuntimeDefinition,
    workspacePath: string
  ): Record<string, string> {
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? "",
      HOME: workspacePath,
      LANG: "en_US.UTF-8",
      TZ: "UTC",
    };

    if (process.platform === "win32") {
      env.SYSTEMROOT = process.env.SYSTEMROOT ?? "C:\\Windows";
      env.TEMP = workspacePath;
      env.TMP = workspacePath;
      if (process.env.PATHEXT) {
        env.PATHEXT = process.env.PATHEXT;
      }
      if (process.env.LOCALAPPDATA) {
        env.LOCALAPPDATA = process.env.LOCALAPPDATA;
      }
      if (process.env.APPDATA) {
        env.APPDATA = process.env.APPDATA;
      }
      if (process.env.USERPROFILE) {
        env.USERPROFILE = process.env.USERPROFILE;
      }
    }

    if (runtime.envOverrides) {
      Object.assign(env, runtime.envOverrides);
    }

    return env;
  }
}

export const localProcessProvider = new LocalProcessProvider();
