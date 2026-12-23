import { LIMITS } from "../config/limits";
import type { RuntimeDefinition } from "./types";

export const javascriptRuntime: RuntimeDefinition = {
  id: "javascript",
  version: "22",
  image: "node:22-bookworm-slim",
  executable: "node",
  args: (sourceFileName) => [sourceFileName],
  sourceFileName: "main.js",
  compilation: false,
  resourcePolicy: {
    memoryLimitBytes: LIMITS.MEMORY_LIMIT_BYTES,
    pidsLimit: LIMITS.PIDS_LIMIT,
    diskLimitBytes: LIMITS.DISK_LIMIT_BYTES,
    cpuLimit: LIMITS.CPU_LIMIT,
    timeoutMs: LIMITS.DEFAULT_TIMEOUT_MS,
  },
};
