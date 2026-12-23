/**
 * Sanitizes output from process execution (stdout/stderr) by stripping
 * absolute host paths, OS temporary workspace directories, and sensitive user path prefixes.
 */
export function sanitizeOutputPaths(
  text: string,
  workspacePath?: string,
  _sourceFileName?: string
): string {
  if (!text) return "";

  let result = text;

  // 1. If explicit workspacePath is provided, strip it with both Windows (\) and POSIX (/) separators
  if (workspacePath) {
    const backslashPath = workspacePath.replace(/\//g, "\\");
    const forwardSlashPath = workspacePath.replace(/\\/g, "/");

    const escapedBackslash = backslashPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedForward = forwardSlashPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    result = result.replace(new RegExp(`${escapedBackslash}[\\\\/]?`, "gi"), "");
    result = result.replace(new RegExp(`${escapedForward}[\\\\/]?`, "gi"), "");
  }

  // 2. Generic pattern matching for any codeforge workspace directory
  // Windows: C:\anything\...\codeforge-exec-[id]\
  result = result.replace(
    /[a-zA-Z]:[\\/](?:[^ \r\n"':]+[\\/])*codeforge-exec-[a-zA-Z0-9_-]+[\\/]/gi,
    ""
  );

  // Unix: /anything/.../codeforge-exec-[id]/
  result = result.replace(
    /\/(?:[^ \r\n"':]+[\\/])*codeforge-exec-[a-zA-Z0-9_-]+[\\/]/gi,
    ""
  );

  // Standalone: codeforge-exec-[id]/
  result = result.replace(
    /codeforge-exec-[a-zA-Z0-9_-]+[\\/]/gi,
    ""
  );

  return result;
}
