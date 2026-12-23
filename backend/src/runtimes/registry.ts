import { cppRuntime } from "./cpp";
import { golangRuntime } from "./golang";
import { javascriptRuntime } from "./javascript";
import { pythonRuntime } from "./python";
import type { RuntimeDefinition } from "./types";

const registry = new Map<string, RuntimeDefinition>([
  ["python", pythonRuntime],
  ["javascript", javascriptRuntime],
  ["go", golangRuntime],
  ["cpp", cppRuntime],
]);

export function getRuntime(
  languageId: string,
  runtimeVersion?: string
): RuntimeDefinition | undefined {
  const runtime = registry.get(languageId.toLowerCase());
  if (!runtime) return undefined;
  if (runtimeVersion !== undefined && runtime.version !== runtimeVersion) {
    return undefined;
  }
  return runtime;
}

export function isLanguageSupported(languageId: string): boolean {
  return registry.has(languageId.toLowerCase());
}

export function getSupportedLanguages(): string[] {
  return Array.from(registry.keys());
}

export function getPinnedRuntimeVersion(languageId: string): string | undefined {
  return registry.get(languageId.toLowerCase())?.version;
}
