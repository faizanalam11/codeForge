import { describe, expect, it } from "bun:test";
import { sanitizeOutputPaths } from "../shared/pathSanitizer";

describe("sanitizeOutputPaths", () => {
  it("strips Windows backslash workspace path from syntax error", () => {
    const raw = `C:\\Users\\faiza\\AppData\\Local\\Temp\\codeforge-exec-exec_99c193df9d7b\\main.js:2
    console.log("Hello, world!"kmkmk);
    ^^^^^^^^^^^^^^^^^^

SyntaxError: missing ) after argument list`;

    const sanitized = sanitizeOutputPaths(
      raw,
      "C:\\Users\\faiza\\AppData\\Local\\Temp\\codeforge-exec-exec_99c193df9d7b",
      "main.js"
    );

    expect(sanitized).toBe(`main.js:2
    console.log("Hello, world!"kmkmk);
    ^^^^^^^^^^^^^^^^^^

SyntaxError: missing ) after argument list`);
  });

  it("strips forward-slash workspace path from stack trace", () => {
    const raw = `    at Object.<anonymous> (C:/Users/faiza/AppData/Local/Temp/codeforge-exec-exec_123/main.js:1:7)`;
    const sanitized = sanitizeOutputPaths(
      raw,
      "C:\\Users\\faiza\\AppData\\Local\\Temp\\codeforge-exec-exec_123",
      "main.js"
    );

    expect(sanitized).toBe(`    at Object.<anonymous> (main.js:1:7)`);
  });

  it("strips path using generic pattern when workspacePath is not passed", () => {
    const raw = `File "C:\\Users\\john\\AppData\\Local\\Temp\\codeforge-exec-exec_abc123\\main.py", line 12, in foo`;
    const sanitized = sanitizeOutputPaths(raw);

    expect(sanitized).toBe(`File "main.py", line 12, in foo`);
  });

  it("strips Unix /tmp/codeforge-exec paths", () => {
    const raw = `File "/tmp/codeforge-exec-exec_abc123/main.py", line 5, in <module>`;
    const sanitized = sanitizeOutputPaths(raw);

    expect(sanitized).toBe(`File "main.py", line 5, in <module>`);
  });
});
