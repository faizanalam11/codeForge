import { LIMITS } from "../config/limits";
import type { RuntimeDefinition } from "./types";

export const cppRuntime: RuntimeDefinition = {
  id: "cpp",
  version: "17",
  image: "gcc:14-bookworm",
  executable: "./program",
  args: () => [],
  sourceFileName: "main.cpp",
  compilation: true,
  compileCommand: {
    executable: "g++",
    args: (sourceFile, outputBinary) => [
      "-O2",
      "-std=c++17",
      sourceFile,
      "-o",
      outputBinary,
    ],
    outputBinaryName: "program",
    timeoutMs: LIMITS.COMPILE_TIMEOUT_MS,
  },
  resourcePolicy: {
    memoryLimitBytes: LIMITS.CPP_COMPILE_MEMORY_BYTES,
    runtimeMemoryLimitBytes: LIMITS.MEMORY_LIMIT_BYTES,
    pidsLimit: LIMITS.PIDS_LIMIT,
    diskLimitBytes: LIMITS.DISK_LIMIT_BYTES,
    cpuLimit: LIMITS.CPU_LIMIT,
    timeoutMs: LIMITS.DEFAULT_TIMEOUT_MS,
  },
};
