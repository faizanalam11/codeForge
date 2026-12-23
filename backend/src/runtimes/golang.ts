import { LIMITS } from "../config/limits";
import type { RuntimeDefinition } from "./types";

export const golangRuntime: RuntimeDefinition = {
  id: "go",
  version: "1.23",
  image: "golang:1.23-bookworm",
  executable: "./program",
  args: () => [],
  sourceFileName: "main.go",
  compilation: true,
  compileCommand: {
    executable: "go",
    args: (sourceFile, outputBinary) => ["build", "-o", outputBinary, sourceFile],
    outputBinaryName: "program",
    timeoutMs: 45_000,
  },
  resourcePolicy: {
    memoryLimitBytes: 384 * 1024 * 1024,
    pidsLimit: LIMITS.PIDS_LIMIT,
    diskLimitBytes: LIMITS.DISK_LIMIT_BYTES,
    cpuLimit: LIMITS.CPU_LIMIT,
    timeoutMs: LIMITS.DEFAULT_TIMEOUT_MS,
  },
  envOverrides: {
    GOCACHE: "/workspace/.gocache",
    GOPATH: "/workspace/.gopath",
    HOME: "/tmp",
    GOFLAGS: "-mod=readonly",
  },
};
