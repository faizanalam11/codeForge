import { randomBytes } from "crypto";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import {
  isOriginalProcessAlive,
  terminateByPid,
} from "./processTerminator";

export const API_INSTANCE_ID = randomBytes(8).toString("hex");
export const MANIFEST_FILENAME = ".codeforge-manifest.json";

export interface ExecutionManifest {
  executionId: string;
  pid: number;
  processStartTime: number;
  workspacePath: string;
  language: string;
  spawnedAt: string;
  apiInstanceId: string;
}

export class WorkspaceManager {
  private baseDir: string;

  constructor(baseDir = os.tmpdir()) {
    this.baseDir = baseDir;
  }

  getWorkspacePath(executionId: string): string {
    return path.join(this.baseDir, `codeforge-exec-${executionId}`);
  }

  async createWorkspace(
    executionId: string,
    sourceFileName: string,
    source: string
  ): Promise<string> {
    const dir = this.getWorkspacePath(executionId);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, sourceFileName), source, "utf-8");
    return dir;
  }

  async writeManifest(
    executionId: string,
    pid: number,
    processStartTime: number,
    language: string
  ): Promise<void> {
    const dir = this.getWorkspacePath(executionId);
    const manifest: ExecutionManifest = {
      executionId,
      pid,
      processStartTime,
      workspacePath: dir,
      language,
      spawnedAt: new Date().toISOString(),
      apiInstanceId: API_INSTANCE_ID,
    };
    try {
      await fs.writeFile(
        path.join(dir, MANIFEST_FILENAME),
        JSON.stringify(manifest, null, 2),
        "utf-8"
      );
    } catch (err: unknown) {
      // If workspace directory was already cleaned up after process completion, safe to ignore ENOENT
      if (
        err &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code: string }).code === "ENOENT"
      ) {
        return;
      }
      throw err;
    }
  }

  async destroyWorkspace(executionId: string): Promise<void> {
    const dir = this.getWorkspacePath(executionId);
    await this.safeRemoveDir(dir);
  }

  async safeRemoveDir(dirPath: string): Promise<void> {
    try {
      await fs.rm(dirPath, { recursive: true, force: true });
    } catch {
      // Ignore if already deleted or locked temporarily
    }
  }

  /**
   * Reconciles orphan directories left behind by previous crashes or server restarts.
   * Reads the persistent execution manifest, checks whether the original process is still running,
   * terminates verified orphans, and removes the directory.
   */
  async reconcileOrphans(): Promise<void> {
    try {
      const entries = await fs.readdir(this.baseDir);
      const execDirs = entries.filter((e) => e.startsWith("codeforge-exec-"));

      for (const dirName of execDirs) {
        const fullPath = path.join(this.baseDir, dirName);
        const manifestPath = path.join(fullPath, MANIFEST_FILENAME);

        let manifest: ExecutionManifest | null = null;
        try {
          const content = await fs.readFile(manifestPath, "utf-8");
          manifest = JSON.parse(content);
        } catch {
          // No manifest or corrupted -> orphaned workspace that never spawned
          await this.safeRemoveDir(fullPath);
          continue;
        }

        if (manifest && manifest.apiInstanceId !== API_INSTANCE_ID) {
          // Belongs to a prior server instance
          const isAlive = await isOriginalProcessAlive(
            manifest.pid,
            manifest.processStartTime
          );

          if (isAlive) {
            await terminateByPid(manifest.pid);
          }

          await this.safeRemoveDir(fullPath);
        }
      }
    } catch {
      // Non-fatal if tmp dir cannot be read
    }
  }
}

export const workspaceManager = new WorkspaceManager();
