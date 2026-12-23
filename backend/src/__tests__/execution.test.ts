import { describe, expect, it } from "bun:test";
import { promises as fs } from "fs";
import { buildApp } from "../app";
import { runDocker } from "../execution-providers/dockerCli";
import { workspaceManager } from "../execution-providers/workspaceManager";
import { cookieHeaders, issueSessionCookie } from "./sessionTestHelper";

async function waitForTerminal(
  app: Awaited<ReturnType<typeof buildApp>>,
  cookie: string,
  executionId: string,
  attempts = 240,
  delayMs = 500
) {
  let details: {
    status: string;
    result?: { stdout?: string; stderr?: string; exitCode?: number | null };
  } | null = null;

  for (let i = 0; i < attempts; i++) {
    await new Promise((r) => setTimeout(r, delayMs));
    const getResponse = await app.inject({
      method: "GET",
      url: `/v1/executions/${executionId}`,
      headers: cookieHeaders(cookie),
    });
    details = JSON.parse(getResponse.body);
    if (
      details &&
      details.status !== "QUEUED" &&
      details.status !== "RUNNING" &&
      details.status !== "COMPILING"
    ) {
      break;
    }
  }

  return details;
}

async function waitForSandboxCleanup(executionId: string, attempts = 40, delayMs = 500) {
  for (let i = 0; i < attempts; i++) {
    const listed = await runDocker(
      ["ps", "-aq", "--filter", `label=codeforge.executionId=${executionId}`],
      { timeoutMs: 60_000 }
    );
    const workspacePath = workspaceManager.getWorkspacePath(executionId);
    let workspaceExists = true;
    try {
      await fs.stat(workspacePath);
    } catch {
      workspaceExists = false;
    }
    if (listed.stdout.trim().length === 0 && !workspaceExists) {
      return true;
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

describe("Execution API Integration Tests", () => {
  it("issues an HttpOnly session cookie", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const response = await app.inject({
      method: "GET",
      url: "/v1/health",
      headers: { host: "127.0.0.1:3001" },
    });
    const setCookie = String(response.headers["set-cookie"] ?? "");
    expect(setCookie).toContain("codeforge_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");
    await app.close();
  });

  it("rejects request without CSRF protection header", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie),
      payload: {
        idempotencyKey: "test-csrf-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "print('hello')",
      },
    });

    expect(response.statusCode).toBe(403);
    const body = JSON.parse(response.body);
    expect(body.message).toContain("X-CodeForge-Request");
    await app.close();
  });

  it("rejects empty source code with 400", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-empty-source-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "   ",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.message).toContain("source must be a non-empty string");
    await app.close();
  });

  it("rejects unsupported language with 400", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-unsupported-lang-1",
        language: "java",
        runtimeVersion: "21",
        source: "public class Main {}",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.message).toContain("Unsupported language");
    await app.close();
  }, 30_000);

  it("rejects a mismatched runtime version with 400", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-bad-version-1",
        language: "cpp",
        runtimeVersion: "14",
        source: "int main() { return 0; }",
      },
    });

    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it("executes Python code and retrieves output", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-python-run-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "print('Hello from CodeForge Python test!')",
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("SUCCEEDED");
    expect(details?.result?.stdout).toContain("Hello from CodeForge Python test!");
    expect(details?.result?.exitCode).toBe(0);
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("does not allow another session to read an execution", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const ownerCookie = await issueSessionCookie(app);
    const otherCookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(ownerCookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-owner-session-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "print('owned')",
      },
    });
    const submitBody = JSON.parse(submitResponse.body);

    const foreignGet = await app.inject({
      method: "GET",
      url: `/v1/executions/${submitBody.executionId}`,
      headers: cookieHeaders(otherCookie),
    });
    expect(foreignGet.statusCode).toBe(404);
    await waitForTerminal(app, ownerCookie, submitBody.executionId);
    await app.close();
  }, 180000);

  it("executes JavaScript code with stdin and EOF", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-js-stdin-1",
        language: "javascript",
        runtimeVersion: "22",
        source: `
const fs = require('fs');
const input = fs.readFileSync(0, 'utf-8');
console.log('Echo:', input.trim());
        `,
        stdin: "CodeForge Rocks",
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("SUCCEEDED");
    expect(details?.result?.stdout).toContain("Echo: CodeForge Rocks");
    await app.close();
  }, 180000);

  it("executes Go code successfully", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-go-exec-1",
        language: "go",
        runtimeVersion: "1.23",
        source: `package main\nimport "fmt"\nfunc main() {\n    fmt.Println("Hello from Go!")\n}\n`,
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId, 360, 500);

    expect(details?.status).toBe("SUCCEEDED");
    expect(details?.result?.stdout).toContain("Hello from Go!");
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 240000);

  it("times out an infinite loop", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-timeout-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "while True:\n    pass\n",
      },
    });
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);
    expect(details?.status).toBe("TIMED_OUT");
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("cancels a running execution", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-cancel-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "import time\ntime.sleep(20)\nprint('done')\n",
      },
    });
    const submitBody = JSON.parse(submitResponse.body);
    await new Promise((r) => setTimeout(r, 1500));
    const cancelResponse = await app.inject({
      method: "POST",
      url: `/v1/executions/${submitBody.executionId}/cancel`,
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
    });
    expect(cancelResponse.statusCode).toBe(200);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);
    expect(details?.status).toBe("CANCELLED");
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("enforces the output limit", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: "test-output-limit-1",
        language: "python",
        runtimeVersion: "3.12",
        source: "print('x' * 2000000)\n",
      },
    });
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);
    expect(details?.status).toBe("OUTPUT_LIMIT_EXCEEDED");
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("handles idempotency: returns original execution for duplicate key", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const key = "test-idempotency-key-dup";

    const res1 = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: key,
        language: "python",
        runtimeVersion: "3.12",
        source: "print('first')",
      },
    });

    const res2 = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: key,
        language: "python",
        runtimeVersion: "3.12",
        source: "print('first')",
      },
    });

    expect(res1.statusCode).toBe(202);
    expect(res2.statusCode).toBe(202);
    const body1 = JSON.parse(res1.body);
    const body2 = JSON.parse(res2.body);
    expect(body1.executionId).toBe(body2.executionId);
    await waitForTerminal(app, cookie, body1.executionId);
    await app.close();
  }, 180000);

  it("handles idempotency conflict: rejects same key with different payload", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const key = "test-idempotency-key-conflict";

    const res1 = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: key,
        language: "python",
        runtimeVersion: "3.12",
        source: "print('original')",
      },
    });
    expect(res1.statusCode).toBe(202);

    const conflictRes = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: key,
        language: "python",
        runtimeVersion: "3.12",
        source: "print('altered')",
      },
    });

    expect(conflictRes.statusCode).toBe(409);
    const body = JSON.parse(conflictRes.body);
    expect(body.message).toContain("Idempotency key was previously used with a different submission payload.");
    const body1 = JSON.parse(res1.body);
    await waitForTerminal(app, cookie, body1.executionId);
    await app.close();
  }, 180000);
});
