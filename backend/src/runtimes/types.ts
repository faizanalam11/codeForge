export interface ResourcePolicy {
  memoryLimitBytes: number;
  runtimeMemoryLimitBytes?: number;
  pidsLimit: number;
  diskLimitBytes: number;
  cpuLimit: number;
  timeoutMs: number;
}

export interface CompileCommand {
  executable: string;
  args: (sourceFileName: string, outputBinaryName: string) => string[];
  outputBinaryName: string;
  timeoutMs: number;
}

export interface RuntimeDefinition {
  id: string;
  version: string;
  image: string;
  executable: string;
  args: (sourceFileName: string, outputBinaryName?: string) => string[];
  sourceFileName: string;
  compilation: boolean;
  compileCommand?: CompileCommand;
  resourcePolicy: ResourcePolicy;
  envOverrides?: Record<string, string>;
}
