import { spawn, type ChildProcess } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import type { ExecutionResult, ExecutionStatus } from "../executions/types";
import type { RuntimeDefinition } from "../runtimes/types";
import { sanitizeOutputPaths } from "../shared/pathSanitizer";
import type {
  CompileLaunchParams,
  CompileResult,
  ExecutionLaunchParams,
  ExecutionProvider,
} from "./ExecutionProvider";
import { dockerAvailable, runDocker } from "./dockerCli";
import { OutputCollector } from "./outputCollector";
import { workspaceManager } from "./workspaceManager";

interface ActiveSandbox {
  containerName: string;
  child: ChildProcess | null;
  abortedStatus: ExecutionStatus | null;
}

const CONTAINER_PREFIX = "codeforge-exec-";
const DOCKER_CLI_TIMEOUT_MS = 60_000;
const DOCKER_PULL_TIMEOUT_MS = 300_000;

export class DockerExecutionProvider implements ExecutionProvider {
  private active = new Map<string, ActiveSandbox>();
  private lastAborted = new Map<string, ExecutionStatus>();

  async createWorkspace(
    executionId: string,
    sourceFileName: string,
    source: string
  ): Promise<string> {
    if (!(await dockerAvailable())) {
      throw new Error("Docker is required to execute submitted programs.");
    }

    this.sourceContents.set(executionId, source);
    this.sources.set(executionId, sourceFileName);

    const workspacePath = await workspaceManager.createWorkspace(
      executionId,
      sourceFileName,
      source
    );

    const runtimeImage = await this.ensureContainer(executionId, workspacePath);
    if (!runtimeImage) {
      throw new Error("Failed to create execution sandbox.");
    }

    return workspacePath;
  }

  async compile(params: CompileLaunchParams): Promise<CompileResult> {
    const { executionId, runtime, workspacePath, onStdoutChunk, onStderrChunk } = params;
    if (!runtime.compileCommand) {
      return {
        ok: true,
        result: emptyResult(),
      };
    }

    const started = Date.now();
    const compile = runtime.compileCommand;
    const execResult = await this.execInSandbox({
      executionId,
      runtime,
      workspacePath,
      executable: compile.executable,
      args: compile.args(runtime.sourceFileName, compile.outputBinaryName),
      stdin: "",
      timeoutMs: compile.timeoutMs,
      onStdoutChunk,
      onStderrChunk,
    });

    const oomKilled = await this.wasOomKilled(executionId);
    if (oomKilled) {
      this.markAbort(executionId, "MEMORY_LIMIT_EXCEEDED");
    }

    return {
      ok: execResult.exitCode === 0 && !execResult.aborted && !oomKilled,
      result: {
        exitCode: execResult.exitCode,
        signal: execResult.signal,
        stdout: execResult.stdout,
        stderr: execResult.stderr,
        durationMs: Date.now() - started,
        outputTruncated: execResult.outputTruncated,
      },
    };
  }

  async applyRuntimeMemoryLimit(
    executionId: string,
    runtime: RuntimeDefinition
  ): Promise<void> {
    const runtimeMemory = runtime.resourcePolicy.runtimeMemoryLimitBytes;
    if (
      runtimeMemory === undefined ||
      runtimeMemory === runtime.resourcePolicy.memoryLimitBytes
    ) {
      return;
    }

    const memory = String(runtimeMemory);
    const updated = await runDocker(
      [
        "update",
        "--memory",
        memory,
        "--memory-swap",
        memory,
        containerName(executionId),
      ],
      { timeoutMs: DOCKER_CLI_TIMEOUT_MS }
    );
    if (updated.exitCode !== 0) {
      throw new Error(updated.stderr || "Failed to apply runtime memory limit.");
    }
  }

  async execute(params: ExecutionLaunchParams): Promise<ExecutionResult> {
    const { executionId, runtime, workspacePath, stdin, onStdoutChunk, onStderrChunk } =
      params;
    const started = Date.now();
    const executable =
      runtime.compilation && runtime.compileCommand
        ? `./${runtime.compileCommand.outputBinaryName}`
        : runtime.executable;
    const args =
      runtime.compilation && runtime.compileCommand
        ? []
        : runtime.args(runtime.sourceFileName);

    const execResult = await this.execInSandbox({
      executionId,
      runtime,
      workspacePath,
      executable,
      args,
      stdin,
      timeoutMs: runtime.resourcePolicy.timeoutMs,
      onStdoutChunk,
      onStderrChunk,
    });

    const oomKilled = await this.wasOomKilled(executionId);
    if (oomKilled) {
      this.lastAborted.set(executionId, "MEMORY_LIMIT_EXCEEDED");
    }

    return {
      exitCode: execResult.exitCode,
      signal: execResult.signal,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      durationMs: Date.now() - started,
      outputTruncated: execResult.outputTruncated,
    };
  }

  async terminate(executionId: string): Promise<void> {
    if (!this.lastAborted.has(executionId)) {
      this.lastAborted.set(executionId, "CANCELLED");
    }
    const sandbox = this.active.get(executionId);
    if (sandbox) {
      if (!sandbox.abortedStatus) {
        sandbox.abortedStatus = "CANCELLED";
      }
      sandbox.child?.kill("SIGKILL");
    }
    await runDocker(["kill", containerName(executionId)], {
      timeoutMs: DOCKER_CLI_TIMEOUT_MS,
    }).catch(() => undefined);
  }

  async destroyWorkspace(executionId: string): Promise<void> {
    await runDocker(["rm", "-f", containerName(executionId)], {
      timeoutMs: DOCKER_CLI_TIMEOUT_MS,
    }).catch(() => undefined);
    this.active.delete(executionId);
    this.images.delete(executionId);
    this.sources.delete(executionId);
    this.sourceContents.delete(executionId);
    this.policies.delete(executionId);
    await workspaceManager.destroyWorkspace(executionId);
  }

  async reconcileOrphansOnStartup(): Promise<void> {
    await workspaceManager.reconcileOrphans();
    try {
      const listed = await runDocker(
        ["ps", "-aq", "--filter", "label=codeforge.managed=true"],
        { timeoutMs: DOCKER_CLI_TIMEOUT_MS }
      );
      const ids = listed.stdout
        .split(/\s+/)
        .map((id) => id.trim())
        .filter(Boolean);
      for (const id of ids) {
        await runDocker(["rm", "-f", id], { timeoutMs: DOCKER_CLI_TIMEOUT_MS }).catch(
          () => undefined
        );
      }
    } catch {
      // Docker may be unavailable during API boot; execution will fail later.
    }
  }

  async inspectAbortStatus(
    executionId: string
  ): Promise<"TIMED_OUT" | "MEMORY_LIMIT_EXCEEDED" | "OUTPUT_LIMIT_EXCEEDED" | "CANCELLED" | null> {
    const active = this.active.get(executionId)?.abortedStatus;
    if (
      active === "TIMED_OUT" ||
      active === "MEMORY_LIMIT_EXCEEDED" ||
      active === "OUTPUT_LIMIT_EXCEEDED" ||
      active === "CANCELLED"
    ) {
      return active;
    }
    const last = this.lastAborted.get(executionId);
    if (
      last === "TIMED_OUT" ||
      last === "MEMORY_LIMIT_EXCEEDED" ||
      last === "OUTPUT_LIMIT_EXCEEDED" ||
      last === "CANCELLED"
    ) {
      this.lastAborted.delete(executionId);
      return last;
    }
    return null;
  }

  private async ensureContainer(
    executionId: string,
    workspacePath: string
  ): Promise<boolean> {
    const name = containerName(executionId);
    await runDocker(["rm", "-f", name], { timeoutMs: DOCKER_CLI_TIMEOUT_MS }).catch(
      () => undefined
    );

    const runtimeImage = this.imageForWorkspace(executionId);
    await this.ensureImage(runtimeImage);

    const policy = this.policies.get(executionId) ?? {
      memoryLimitBytes: 128 * 1024 * 1024,
      pidsLimit: 32,
      diskLimitBytes: 50 * 1024 * 1024,
      cpuLimit: 1,
      timeoutMs: 10_000,
    };
    const memory = String(policy.memoryLimitBytes);
    const created = await runDocker(
      [
        "create",
        "--name",
        name,
        "--label",
        "codeforge.managed=true",
        "--label",
        `codeforge.executionId=${executionId}`,
        "--network",
        "none",
        "--memory",
        memory,
        "--memory-swap",
        memory,
        "--pids-limit",
        String(policy.pidsLimit),
        "--cpus",
        String(policy.cpuLimit),
        "--read-only",
        "--tmpfs",
        `/workspace:rw,exec,nosuid,size=${policy.diskLimitBytes}`,
        "--tmpfs",
        "/tmp:rw,nosuid,size=33554432",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--workdir",
        "/workspace",
        runtimeImage,
        "sleep",
        "infinity",
      ],
      { timeoutMs: DOCKER_CLI_TIMEOUT_MS }
    );

    if (created.exitCode !== 0) {
      throw new Error(created.stderr || "Failed to create sandbox container.");
    }

    const started = await runDocker(["start", name], { timeoutMs: DOCKER_CLI_TIMEOUT_MS });
    if (started.exitCode !== 0) {
      throw new Error(started.stderr || "Failed to start sandbox container.");
    }

    const sourceFile = await this.writeSourceIntoContainer(executionId, workspacePath);
    if (!sourceFile) {
      throw new Error("Failed to stage source into the sandbox.");
    }

    this.active.set(executionId, {
      containerName: name,
      child: null,
      abortedStatus: null,
    });
    this.images.set(executionId, runtimeImage);
    return true;
  }

  private images = new Map<string, string>();
  private sources = new Map<string, string>();
  private sourceContents = new Map<string, string>();
  private policies = new Map<string, RuntimeDefinition["resourcePolicy"]>();

  rememberSource(
    executionId: string,
    sourceFileName: string,
    image: string,
    policy: RuntimeDefinition["resourcePolicy"]
  ): void {
    this.sources.set(executionId, sourceFileName);
    this.images.set(executionId, image);
    this.policies.set(executionId, policy);
  }

  private imageForWorkspace(executionId: string): string {
    return this.images.get(executionId) ?? "python:3.12-slim-bookworm";
  }

  async prepareRuntime(executionId: string, runtime: RuntimeDefinition): Promise<void> {
    this.rememberSource(
      executionId,
      runtime.sourceFileName,
      runtime.image,
      runtime.resourcePolicy
    );
  }

  private async ensureImage(image: string): Promise<void> {
    const inspected = await runDocker(["image", "inspect", image], {
      timeoutMs: DOCKER_CLI_TIMEOUT_MS,
    });
    if (inspected.exitCode === 0) return;
    const pulled = await runDocker(["pull", image], { timeoutMs: DOCKER_PULL_TIMEOUT_MS });
    if (pulled.exitCode !== 0) {
      throw new Error(`Failed to pull sandbox image ${image}.`);
    }
  }

  private async writeSourceIntoContainer(
    executionId: string,
    workspacePath: string
  ): Promise<boolean> {
    const sourceFileName = this.sources.get(executionId);
    if (
      !sourceFileName ||
      sourceFileName.includes("/") ||
      sourceFileName.includes("\\") ||
      sourceFileName.includes("..")
    ) {
      return false;
    }

    const source =
      this.sourceContents.get(executionId) ??
      (await fs.readFile(path.join(workspacePath, sourceFileName), "utf-8"));

    return await new Promise((resolve) => {
      const child = spawn(
        "docker",
        [
          "exec",
          "-i",
          containerName(executionId),
          "sh",
          "-c",
          'cat > "$1"',
          "sh",
          `/workspace/${sourceFileName}`,
        ],
        {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        }
      );

      const timer = setTimeout(() => {
        child.kill("SIGKILL");
      }, DOCKER_CLI_TIMEOUT_MS);
      timer.unref();

      child.stdout?.resume();
      child.stderr?.resume();
      child.on("error", () => {
        clearTimeout(timer);
        resolve(false);
      });
      child.on("close", (exitCode) => {
        clearTimeout(timer);
        resolve(exitCode === 0);
      });
      child.stdin?.end(source);
    });
  }

  private async execInSandbox(params: {
    executionId: string;
    runtime: RuntimeDefinition;
    workspacePath: string;
    executable: string;
    args: string[];
    stdin: string;
    timeoutMs: number;
    onStdoutChunk: (chunk: string) => void;
    onStderrChunk: (chunk: string) => void;
  }): Promise<{
    exitCode: number | null;
    signal: string | null;
    stdout: string;
    stderr: string;
    outputTruncated: boolean;
    aborted: boolean;
  }> {
    const name = containerName(params.executionId);
    const envArgs = this.envArgs(params.runtime);
    const dockerArgs = [
      "exec",
      "-i",
      "-w",
      "/workspace",
      ...envArgs,
      name,
      params.executable,
      ...params.args,
    ];

    const child = spawn("docker", dockerArgs, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    const sandbox = this.active.get(params.executionId);
    if (sandbox) {
      sandbox.child = child;
    }

    const outputCollector = new OutputCollector();
    const completion = new Promise<{ exitCode: number | null; signal: string | null }>(
      (resolve) => {
        child.on("close", (exitCode, signal) => resolve({ exitCode, signal }));
        child.on("error", () => resolve({ exitCode: -1, signal: "SPAWN_ERROR" }));
      }
    );

    child.stdout?.on("data", (chunk: Buffer | string) => {
      const rawText = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      const text = sanitizeOutputPaths(
        rawText,
        params.workspacePath,
        params.runtime.sourceFileName
      );
      const { chunkToEmit, shouldHalt } = outputCollector.appendStdout(text);
      if (chunkToEmit.length > 0) params.onStdoutChunk(chunkToEmit);
      if (shouldHalt) {
        this.markAbort(params.executionId, "OUTPUT_LIMIT_EXCEEDED");
        void this.terminate(params.executionId);
      }
    });

    child.stderr?.on("data", (chunk: Buffer | string) => {
      const rawText = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      const text = sanitizeOutputPaths(
        rawText,
        params.workspacePath,
        params.runtime.sourceFileName
      );
      const { chunkToEmit, shouldHalt } = outputCollector.appendStderr(text);
      if (chunkToEmit.length > 0) params.onStderrChunk(chunkToEmit);
      if (shouldHalt) {
        this.markAbort(params.executionId, "OUTPUT_LIMIT_EXCEEDED");
        void this.terminate(params.executionId);
      }
    });

    if (params.stdin.length > 0) {
      child.stdin?.write(params.stdin);
    }
    child.stdin?.end();

    const timeout = setTimeout(() => {
      this.markAbort(params.executionId, "TIMED_OUT");
      void this.terminate(params.executionId);
    }, params.timeoutMs);
    timeout.unref();

    try {
      const { exitCode, signal } = await completion;
      return {
        exitCode,
        signal,
        stdout: sanitizeOutputPaths(
          outputCollector.getStdout(),
          params.workspacePath,
          params.runtime.sourceFileName
        ),
        stderr: sanitizeOutputPaths(
          outputCollector.getStderr(),
          params.workspacePath,
          params.runtime.sourceFileName
        ),
        outputTruncated: outputCollector.isTruncated,
        aborted: Boolean(this.active.get(params.executionId)?.abortedStatus),
      };
    } finally {
      clearTimeout(timeout);
      const current = this.active.get(params.executionId);
      if (current) current.child = null;
    }
  }

  private envArgs(runtime: RuntimeDefinition): string[] {
    const env: Record<string, string> = {
      HOME: "/tmp",
      LANG: "C.UTF-8",
      TZ: "UTC",
      ...(runtime.envOverrides ?? {}),
    };
    return Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
  }

  private markAbort(executionId: string, status: ExecutionStatus): void {
    this.lastAborted.set(executionId, status);
    const sandbox = this.active.get(executionId);
    if (sandbox) sandbox.abortedStatus = status;
  }

  private async wasOomKilled(executionId: string): Promise<boolean> {
    try {
      const inspected = await runDocker(
        ["inspect", "-f", "{{.State.OOMKilled}}", containerName(executionId)],
        { timeoutMs: DOCKER_CLI_TIMEOUT_MS }
      );
      return inspected.stdout.trim() === "true";
    } catch {
      return false;
    }
  }
}

function containerName(executionId: string): string {
  return `${CONTAINER_PREFIX}${executionId}`;
}

function emptyResult(): ExecutionResult {
  return {
    exitCode: 0,
    signal: null,
    stdout: "",
    stderr: "",
    durationMs: 0,
    outputTruncated: false,
  };
}

export const dockerExecutionProvider = new DockerExecutionProvider();
