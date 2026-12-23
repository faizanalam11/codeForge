import "./setup-dom";
import { describe, expect, it } from "bun:test";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExecutionState, ExecutionStatus } from "../../compiler/types";
import {
  AssistantMessage,
  CODE_BLOCK_RE,
  extractCodeBlocks,
  parseMessageSegments,
} from "../components/AssistantMessage";
import { buildAssistPayload, detectMode } from "../hooks/useAssistant";
import { DEFAULT_CONTEXT_SELECTION } from "../types";

function createMockExecution(status: ExecutionStatus): ExecutionState {
  return {
    executionId: "exec-test-123",
    status,
    snapshot: {
      idempotencyKey: "test-idem-key",
      language: "python",
      runtimeVersion: "3.12",
      source: "print('hello world')",
      stdin: "",
      submittedAt: 1700000000000,
    },
    stdout: "",
    stderr: "",
    result: null,
  };
}

describe("detectMode", () => {
  it("returns 'general' when execution is null", () => {
    expect(detectMode(null)).toBe("general");
  });

  it("returns 'general' when execution status is 'QUEUED'", () => {
    const execution = createMockExecution("QUEUED");
    expect(detectMode(execution)).toBe("general");
  });

  it("returns 'general' when execution status is 'RUNNING'", () => {
    const execution = createMockExecution("RUNNING");
    expect(detectMode(execution)).toBe("general");
  });

  it("returns 'general' when execution status is 'CANCELLED'", () => {
    const execution = createMockExecution("CANCELLED");
    expect(detectMode(execution)).toBe("general");
  });

  it("returns 'general' when execution status is 'INFRASTRUCTURE_ERROR'", () => {
    const execution = createMockExecution("INFRASTRUCTURE_ERROR");
    expect(detectMode(execution)).toBe("general");
  });

  it("returns 'debug' when execution status is 'COMPILATION_FAILED'", () => {
    const execution = createMockExecution("COMPILATION_FAILED");
    expect(detectMode(execution)).toBe("debug");
  });

  it("returns 'debug' when execution status is 'EXITED_NON_ZERO'", () => {
    const execution = createMockExecution("EXITED_NON_ZERO");
    expect(detectMode(execution)).toBe("debug");
  });

  it("returns 'debug' when execution status is 'TIMED_OUT'", () => {
    const execution = createMockExecution("TIMED_OUT");
    expect(detectMode(execution)).toBe("debug");
  });

  it("returns 'debug' when execution status is 'OUTPUT_LIMIT_EXCEEDED'", () => {
    const execution = createMockExecution("OUTPUT_LIMIT_EXCEEDED");
    expect(detectMode(execution)).toBe("debug");
  });

  it("returns 'review' when execution status is 'SUCCEEDED'", () => {
    const execution = createMockExecution("SUCCEEDED");
    expect(detectMode(execution)).toBe("review");
  });
});

describe("Fenced code block extraction", () => {
  it("extracts standard fenced code blocks", () => {
    const message =
      "Here is a fix:\n```python\nprint('fixed')\n```\nHope that helps!";
    const blocks = extractCodeBlocks(message);
    expect(blocks).toEqual(["print('fixed')\n"]);
  });

  it("extracts code blocks with CRLF line endings (\\r\\n)", () => {
    const message = "```go\r\npackage main\r\n```";
    const blocks = extractCodeBlocks(message);
    expect(blocks).toEqual(["package main\r\n"]);
  });

  it("extracts multiple code blocks in a single message", () => {
    const message =
      "First step:\n```bash\nbun install\n```\nSecond step:\n```typescript\nconsole.log('ready');\n```";
    const blocks = extractCodeBlocks(message);
    expect(blocks).toEqual(["bun install\n", "console.log('ready');\n"]);
  });

  it("returns empty array when message has no fenced code blocks", () => {
    const message =
      "This is a message with inline `code` but no fenced code blocks.";
    expect(extractCodeBlocks(message)).toEqual([]);
    expect(extractCodeBlocks("")).toEqual([]);
  });

  it("handles code blocks with or without language identifiers", () => {
    const withLang = "```javascript\nconst a = 10;\n```";
    const withoutLang = "```\nplain text code block\n```";

    expect(extractCodeBlocks(withLang)).toEqual(["const a = 10;\n"]);
    expect(extractCodeBlocks(withoutLang)).toEqual([
      "plain text code block\n",
    ]);

    const combined =
      "Code with lang:\n```typescript\nlet x = 1;\n```\nCode without lang:\n```\necho hello\n```";
    expect(extractCodeBlocks(combined)).toEqual([
      "let x = 1;\n",
      "echo hello\n",
    ]);
  });

  it("verifies the regex pattern directly against code blocks", () => {
    const regex = new RegExp(CODE_BLOCK_RE);
    const content = "```python\nfoo()\n```";
    const match = regex.exec(content);
    expect(match).not.toBeNull();
    expect(match?.[1]).toBe("python");
    expect(match?.[2]).toBe("foo()\n");
  });
});

describe("parseMessageSegments (Structured message and code card rendering)", () => {
  it("parses message with no code blocks into a single text segment", () => {
    const content = "Here is some plain advice without code.";
    const segments = parseMessageSegments(content);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({
      type: "text",
      content: "Here is some plain advice without code.",
    });
  });

  it("returns empty array for empty string", () => {
    expect(parseMessageSegments("")).toEqual([]);
  });

  it("separates text and code block with language identifier", () => {
    const content =
      "Diagnosed error:\n```cpp\nint mid = l + (r - l) / 2;\n```\nTry that instead.";
    const segments = parseMessageSegments(content);
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({
      type: "text",
      content: "Diagnosed error:\n",
    });
    expect(segments[1]).toEqual({
      type: "code",
      language: "cpp",
      content: "int mid = l + (r - l) / 2;\n",
      index: 0,
    });
    expect(segments[2]).toEqual({
      type: "text",
      content: "\nTry that instead.",
    });
  });

  it("assigns distinct sequential index to multiple code blocks", () => {
    const content =
      "First finding:\n```cpp\n// fix 1\n```\nSecond finding:\n```cpp\n// fix 2\n```";
    const segments = parseMessageSegments(content);
    expect(segments).toHaveLength(4);
    const codeSegments = segments.filter((s) => s.type === "code");
    expect(codeSegments).toHaveLength(2);
    expect(codeSegments[0].index).toBe(0);
    expect(codeSegments[0].content).toBe("// fix 1\n");
    expect(codeSegments[1].index).toBe(1);
    expect(codeSegments[1].content).toBe("// fix 2\n");
  });

  it("handles streaming trailing unclosed code block when isStreaming is true", () => {
    const content = "Thinking...\n```python\ndef solve():";
    const segments = parseMessageSegments(content, true);
    expect(segments).toHaveLength(2);
    expect(segments[0].type).toBe("text");
    expect(segments[1].type).toBe("code");
    if (segments[1].type === "code") {
      expect(segments[1].language).toBe("python");
      expect(segments[1].content).toBe("def solve():");
    }
  });
});

describe("HTML sanitization security (DOMPurify integration)", () => {
  function renderAndSanitize(markdownContent: string): string {
    const rawHtml = marked.parse(markdownContent) as string;
    return DOMPurify.sanitize(rawHtml);
  }

  it("strips <script>alert('xss')</script> from markdown rendered output", () => {
    const maliciousInput =
      "Check this out: <script>alert('xss')</script>";
    const sanitized = renderAndSanitize(maliciousInput);

    expect(sanitized).not.toContain("<script");
    expect(sanitized).not.toContain("</script>");
  });

  it("strips dangerous event handlers like <img src=\"x\" onerror=\"alert(1)\">", () => {
    const maliciousInput = '<img src="x" onerror="alert(1)">';
    const sanitized = renderAndSanitize(maliciousInput);

    expect(sanitized).not.toContain("onerror");
    expect(sanitized).not.toContain("alert(1)");
  });

  it("strips javascript: URLs and dangerous iframe injections", () => {
    const maliciousLink = '[click here](javascript:alert("pwned"))';
    const sanitized = renderAndSanitize(maliciousLink);
    expect(sanitized).not.toContain("javascript:");

    const maliciousIframe = '<iframe src="http://evil.com"></iframe>';
    const sanitizedIframe = renderAndSanitize(maliciousIframe);
    expect(sanitizedIframe).not.toContain("<iframe");
  });

  it("preserves safe markdown elements like <strong>, <code>, <pre>, <p>", () => {
    const safeMarkdown =
      "<p>This is a paragraph.</p>\n\n**Bold statement** and `inline code`.\n\n```python\ndef solution():\n    return 42\n```";
    const sanitized = renderAndSanitize(safeMarkdown);

    expect(sanitized).toContain("<strong>Bold statement</strong>");
    expect(sanitized).toContain("<code>inline code</code>");
    expect(sanitized).toContain("<pre><code");
    expect(sanitized).toContain("def solution():");
    expect(sanitized).toContain("<p>");
  });
});

describe("buildAssistPayload", () => {
  it("omits editor, stdin, and output when every context toggle is off", () => {
    const payload = buildAssistPayload({
      userPrompt: "Explain heaps",
      language: "python",
      source: "print('secret')",
      stdin: "hidden",
      execution: createMockExecution("SUCCEEDED"),
      selectedCode: "print('sel')",
      contextSelection: DEFAULT_CONTEXT_SELECTION,
      history: [],
    });

    expect(payload.context).toBeUndefined();
    expect(payload.languageVersion).toBe("3.12");
  });

  it("includes only the opted-in editor context", () => {
    const payload = buildAssistPayload({
      userPrompt: "Review this",
      language: "python",
      source: "print('secret')",
      stdin: "hidden",
      execution: null,
      selectedCode: "",
      contextSelection: { ...DEFAULT_CONTEXT_SELECTION, editor: true },
      history: [{ role: "user", content: " earlier" }],
    });

    expect(payload.context?.editorContent).toBe("print('secret')");
    expect(payload.context?.stdin).toBeUndefined();
    expect(payload.history).toEqual([{ role: "user", content: " earlier" }]);
  });
});

describe("AssistantMessage copy-only transfer", () => {
  it("renders a Copy action and does not offer Apply into the editor", () => {
    const markup = renderToStaticMarkup(
      createElement(AssistantMessage, {
        message: {
          id: "msg-copy-1",
          role: "assistant",
          content: "```python\nprint('copy me')\n```",
          isStreaming: false,
        },
        onCopy: () => undefined,
      })
    );

    expect(markup).toContain("Copy code");
    expect(markup).toContain("Copy python snippet to clipboard");
    expect(markup).not.toContain("Apply");
  });
});
