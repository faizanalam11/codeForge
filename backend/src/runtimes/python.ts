import { LIMITS } from "../config/limits";
import type { RuntimeDefinition } from "./types";

export const pythonRuntime: RuntimeDefinition = {
  id: "python",
  version: "3.12",
  image: "python:3.12-slim-bookworm",
  executable: "python",
  args: (sourceFileName) => [sourceFileName],
  sourceFileName: "main.py",
  compilation: false,
  resourcePolicy: {
    memoryLimitBytes: LIMITS.MEMORY_LIMIT_BYTES,
    pidsLimit: LIMITS.PIDS_LIMIT,
    diskLimitBytes: LIMITS.DISK_LIMIT_BYTES,
    cpuLimit: LIMITS.CPU_LIMIT,
    timeoutMs: LIMITS.DEFAULT_TIMEOUT_MS,
  },
  envOverrides: {
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONUNBUFFERED: "1",
  },
};
