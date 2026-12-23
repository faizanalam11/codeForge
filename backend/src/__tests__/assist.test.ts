import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app";
import { MAX_SOURCE_CHARS } from "../assistant/assistConfig";
import { buildSystemPrompt, buildUserMessage } from "../assistant/assistService";
import type { AssistMode, AssistPayload } from "../assistant/assistTypes";

describe("assistService - buildSystemPrompt", () => {
  it("returns non-empty string for each mode: 'debug', 'review', 'general'", () => {
    const modes: AssistMode[] = ["debug", "review", "general"];
    for (const mode of modes) {
      const prompt = buildSystemPrompt(mode);
      expect(typeof prompt).toBe("string");
      expect(prompt.trim().length).toBeGreaterThan(0);
    }
  });

  it("'debug' prompt contains instructions regarding diagnosing errors or root cause", () => {
    const prompt = buildSystemPrompt("debug");
    expect(prompt.toLowerCase()).toMatch(/diagnos(e|ing)|root cause/);
  });

  it("'review' prompt contains instructions regarding code review or improvements", () => {
    const prompt = buildSystemPrompt("review");
    expect(prompt.toLowerCase()).toMatch(/code review|improvement/);
  });

  it("'general' prompt contains instructions regarding programming assistant or Python/JS/Go", () => {
    const prompt = buildSystemPrompt("general");
    expect(prompt).toMatch(/programming assistant/i);
    expect(prompt).toMatch(/Python.*JavaScript.*Go|Python/i);
  });
});

describe("assistService - buildUserMessage", () => {
  const basePayload: AssistPayload = {
    mode: "debug",
    language: "python",
    languageVersion: "3.12",
    exitCode: 1,
    userPrompt: "Why did this fail?",
    context: {
      editorContent: 'print("hello world")',
      stdin: "sample stdin",
      compilerError: "sample stderr",
      executionOutput: "sample stdout",
    },
  };

  it("formats source with triple-backticks and language tag", () => {
    const message = buildUserMessage(basePayload);
    expect(message).toContain('```python\nprint("hello world")\n```');
  });

  it("includes formatted stdin and output sections when provided", () => {
    const message = buildUserMessage(basePayload);
    expect(message).toContain("sample stdin");
    expect(message).toContain("sample stdout");
    expect(message).toContain("sample stderr");
  });

  it("omits context sections when context is empty", () => {
    const message = buildUserMessage({
      ...basePayload,
      context: {},
    });
    expect(message).not.toContain("**Stdin");
    expect(message).not.toContain("**Editor");
    expect(message).not.toContain("**Execution output");
  });

  it("includes exit code when non-null", () => {
    const message = buildUserMessage({
      ...basePayload,
      exitCode: 1,
    });
    expect(message).toContain("**Exit code:** 1");
  });

  it("omits exit code section when exitCode is null", () => {
    const message = buildUserMessage({
      ...basePayload,
      exitCode: null,
    });
    expect(message).not.toContain("**Exit code:**");
  });

  it("truncates source to MAX_SOURCE_CHARS and appends [source truncated] when exceeding limit", () => {
    const oversizedSource = "a".repeat(MAX_SOURCE_CHARS + 500);
    const message = buildUserMessage({
      ...basePayload,
      context: { editorContent: oversizedSource },
    });
    const expectedTruncated = `${"a".repeat(MAX_SOURCE_CHARS)}\n[source truncated]`;
    expect(message).toContain(expectedTruncated);
    expect(message).not.toContain("a".repeat(MAX_SOURCE_CHARS + 1));
  });

  it("does not attach editor content unless context includes it", () => {
    const message = buildUserMessage({
      mode: "general",
      language: "python",
      languageVersion: "3.12",
      userPrompt: "Hello",
    });
    expect(message).not.toContain("print(");
  });

  it("appends ---\\n${payload.userPrompt} at the end", () => {
    const message = buildUserMessage(basePayload);
    expect(message.endsWith(`---\n${basePayload.userPrompt}`)).toBe(true);
  });
});

describe("POST /v1/assist Integration Tests", () => {
  let app: FastifyInstance;
  const originalEnvApiKey = process.env.GEMINI_API_KEY;

  beforeAll(async () => {
    app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
  }, 30_000);

  afterAll(async () => {
    if (originalEnvApiKey !== undefined) {
      process.env.GEMINI_API_KEY = originalEnvApiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
    if (app) {
      await app.close();
    }
  }, 30_000);

  beforeEach(() => {
    if (originalEnvApiKey !== undefined) {
      process.env.GEMINI_API_KEY = originalEnvApiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  });

  const validPayload = {
    mode: "debug",
    language: "python",
    languageVersion: "3.12",
    userPrompt: "Explain this code",
    context: {
      editorContent: 'print("hello")',
    },
    exitCode: 0,
  };

  const defaultHeaders = {
    host: "127.0.0.1:3001",
    origin: "http://127.0.0.1:5173",
    "x-codeforge-request": "1",
  };

  it("rejects request without CSRF protection header (X-CodeForge-Request: 1) with status 403", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: {
        host: "127.0.0.1:3001",
        origin: "http://127.0.0.1:5173",
      },
      payload: validPayload,
    });

    expect(response.statusCode).toBe(403);
    const body = JSON.parse(response.body);
    expect(body.statusCode).toBe(403);
    expect(body.error).toBe("Forbidden");
    expect(body.message).toContain("X-CodeForge-Request");
  });

  it("rejects missing mode in body with status 400", async () => {
    const { mode: _unused, ...payloadWithoutMode } = validPayload;
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: payloadWithoutMode,
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe("Bad Request");
    expect(body.message).toContain("mode");
  });

  it("rejects invalid mode (e.g. 'magic') with status 400", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: {
        ...validPayload,
        mode: "magic",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe("Bad Request");
    expect(body.message).toContain("mode");
  });

  it("rejects invalid language (e.g. 'rust') with status 400", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: {
        ...validPayload,
        language: "rust",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe("Bad Request");
    expect(body.message).toContain("language");
  });

  it("rejects empty userPrompt (\"\") with status 400", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: {
        ...validPayload,
        userPrompt: "",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe("Bad Request");
    expect(body.message).toContain("userPrompt");
  });

  it("rejects userPrompt that exceeds 2000 characters with status 400", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: {
        ...validPayload,
        userPrompt: "a".repeat(2001),
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe("Bad Request");
    expect(body.message).toContain("userPrompt");
  });

  it("rejects a mismatched languageVersion with status 400", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: {
        ...validPayload,
        languageVersion: "2.7",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.message).toContain("languageVersion");
  });

  it("returns status 503 with Service Unavailable when process.env.GEMINI_API_KEY is 'REPLACE_WITH_YOUR_KEY'", async () => {
    process.env.GEMINI_API_KEY = "REPLACE_WITH_YOUR_KEY";

    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: validPayload,
    });

    expect(response.statusCode).toBe(503);
    const body = JSON.parse(response.body);
    expect(body).toEqual({
      statusCode: 503,
      error: "Service Unavailable",
      message: "AI service is not configured.",
    });
  });

  it("returns status 503 with Service Unavailable when process.env.GEMINI_API_KEY is unset", async () => {
    delete process.env.GEMINI_API_KEY;

    const response = await app.inject({
      method: "POST",
      url: "/v1/assist",
      headers: defaultHeaders,
      payload: validPayload,
    });

    expect(response.statusCode).toBe(503);
    const body = JSON.parse(response.body);
    expect(body).toEqual({
      statusCode: 503,
      error: "Service Unavailable",
      message: "AI service is not configured.",
    });
  });
});
