import { spawn } from "child_process";

export interface DockerCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export function runDocker(
  args: string[],
  options?: { timeoutMs?: number; stdin?: string }
): Promise<DockerCommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: DockerCommandResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout += typeof chunk === "string" ? chunk : chunk.toString("utf-8");
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr += typeof chunk === "string" ? chunk : chunk.toString("utf-8");
    });

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    child.on("close", (exitCode) => {
      if (timer) clearTimeout(timer);
      finish({ exitCode: exitCode ?? 1, stdout, stderr });
    });

    if (options?.stdin) {
      child.stdin?.write(options.stdin);
    }
    child.stdin?.end();

    if (options?.timeoutMs) {
      timer = setTimeout(() => {
        child.kill("SIGKILL");
      }, options.timeoutMs);
      timer.unref();
    }
  });
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    const result = await runDocker(["info", "--format", "{{.ServerVersion}}"], {
      timeoutMs: 60_000,
    });
    return result.exitCode === 0 && /^\d/.test(result.stdout.trim());
  } catch {
    return false;
  }
}
