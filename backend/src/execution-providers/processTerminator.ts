import { exec, spawn } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

export async function getProcessStartTime(pid: number): Promise<number | null> {
  if (pid <= 0) return null;

  if (process.platform === "win32") {
    try {
      // Query process creation date via PowerShell to avoid wmic deprecation
      const cmd = `powershell -NoProfile -Command "(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().Ticks"`;
      const { stdout } = await execAsync(cmd, { timeout: 3000 });
      const ticks = BigInt(stdout.trim());
      // Convert .NET Ticks to Unix Epoch milliseconds
      // 10,000 ticks = 1 millisecond; epoch ticks = 621,355,968,000,000,000
      const epochTicks = 621355968000000000n;
      const ms = Number((ticks - epochTicks) / 10000n);
      return Number.isNaN(ms) ? null : ms;
    } catch {
      return null;
    }
  } else {
    try {
      // Unix: read /proc/[pid]/stat
      const fs = await import("fs/promises");
      const stat = await fs.readFile(`/proc/${pid}/stat`, "utf-8");
      const fields = stat.split(" ");
      const startTicks = parseInt(fields[21], 10);
      return Number.isNaN(startTicks) ? null : startTicks;
    } catch {
      return null;
    }
  }
}

export async function isOriginalProcessAlive(
  pid: number,
  expectedStartTime: number
): Promise<boolean> {
  if (pid <= 0) return false;

  try {
    // Signal 0 tests process existence without killing it
    process.kill(pid, 0);
  } catch {
    return false;
  }

  const currentStartTime = await getProcessStartTime(pid);
  if (currentStartTime === null) {
    // If we cannot determine start time, we cannot safely confirm it's the same process
    return false;
  }

  // Allow 2000ms window for timing resolution
  return Math.abs(currentStartTime - expectedStartTime) <= 2000;
}

export async function terminateByPid(pid: number): Promise<void> {
  if (pid <= 0) return;

  if (process.platform === "win32") {
    // Asynchronous non-blocking taskkill on Windows
    await new Promise<void>((resolve) => {
      const killer = spawn("taskkill", ["/F", "/T", "/PID", String(pid)], {
        stdio: "ignore",
        windowsHide: true,
      });
      killer.on("close", () => resolve());
      killer.on("error", () => resolve());
    });
  } else {
    try {
      // Kill process group
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already dead
      }
    }
  }
}

export async function terminateProcessWithVerification(
  pid: number,
  completionPromise: Promise<{ exitCode: number | null; signal: string | null }>,
  gracefulTimeoutMs = 800,
  forceTimeoutMs = 2500
): Promise<boolean> {
  if (pid <= 0) return true;

  // 1. Send graceful signal
  if (process.platform === "win32") {
    // Graceful taskkill (without /F)
    spawn("taskkill", ["/T", "/PID", String(pid)], {
      stdio: "ignore",
      windowsHide: true,
    });
  } else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // Already exited
      }
    }
  }

  // 2. Wait for completion promise
  const gracefulExit = await Promise.race([
    completionPromise.then(() => true),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), gracefulTimeoutMs)),
  ]);

  if (gracefulExit) return true;

  // 3. Escalate to force kill
  await terminateByPid(pid);

  // 4. Confirm death
  const forceExit = await Promise.race([
    completionPromise.then(() => true),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), forceTimeoutMs)),
  ]);

  return forceExit;
}
