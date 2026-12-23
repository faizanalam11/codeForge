/**
 * Strips host filesystem paths and temporary execution directories from compiler output.
 */
export function sanitizeOutput(text: string): string {
  if (!text) return "";

  let result = text;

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
