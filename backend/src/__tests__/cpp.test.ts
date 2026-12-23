import { describe, expect, it } from "bun:test";
import { promises as fs } from "fs";
import { buildApp } from "../app";
import { runDocker } from "../execution-providers/dockerCli";
import { workspaceManager } from "../execution-providers/workspaceManager";
import { cookieHeaders, issueSessionCookie } from "./sessionTestHelper";

async function waitForTerminal(
  app: Awaited<ReturnType<typeof buildApp>>,
  cookie: string,
  executionId: string
) {
  let details: {
    status: string;
    result?: { stdout?: string; stderr?: string; exitCode?: number | null };
  } | null = null;

  for (let i = 0; i < 240; i++) {
    await new Promise((r) => setTimeout(r, 500));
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

describe("C++ Runtime Integration Tests", () => {
  it("compiles and executes valid C++ code successfully", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: `test-cpp-hello-${Date.now()}`,
        language: "cpp",
        runtimeVersion: "17",
        source: `
#include <iostream>

int main() {
    std::cout << "Hello from CodeForge C++!" << std::endl;
    return 0;
}
        `,
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("SUCCEEDED");
    expect(details?.result?.stdout).toContain("Hello from CodeForge C++!");
    expect(details?.result?.exitCode).toBe(0);
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("compiles bits/stdc++.h programs without hitting the runtime memory cap", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: `test-cpp-bits-${Date.now()}`,
        language: "cpp",
        runtimeVersion: "17",
        source: `
#include <bits/stdc++.h>
using namespace std;

int main() {
    for(int ind = 0; ind < 10; ind = ind + 2){
        cout<<ind<<" ";
    }cout<<endl;
    return 0;
}
        `,
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("SUCCEEDED");
    expect(details?.result?.stdout?.trim()).toBe("0 2 4 6 8");
    expect(details?.result?.exitCode).toBe(0);
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("handles C++ stdin and STL algorithm sorting", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: `test-cpp-stdin-${Date.now()}`,
        language: "cpp",
        runtimeVersion: "17",
        source: `
#include <iostream>
#include <vector>
#include <algorithm>

int main() {
    int n;
    if (!(std::cin >> n)) return 0;
    std::vector<int> nums(n);
    for (int i = 0; i < n; i++) {
        std::cin >> nums[i];
    }
    std::sort(nums.begin(), nums.end());
    for (int i = 0; i < n; i++) {
        std::cout << nums[i] << (i + 1 < n ? " " : "");
    }
    std::cout << std::endl;
    return 0;
}
        `,
        stdin: "5 42 17 99 3 8",
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("SUCCEEDED");
    expect(details?.result?.stdout?.trim()).toBe("3 8 17 42 99");
    expect(details?.result?.exitCode).toBe(0);
    await app.close();
  }, 180000);

  it("reports compiler errors as COMPILATION_FAILED with sanitized diagnostics", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: `test-cpp-compile-error-${Date.now()}`,
        language: "cpp",
        runtimeVersion: "17",
        source: `
#include <iostream>

int main() {
    this_variable_does_not_exist = 42;
    return 0;
}
        `,
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("COMPILATION_FAILED");
    expect(details?.result?.exitCode).not.toBe(0);
    expect(details?.result?.stderr).toContain("this_variable_does_not_exist");
    expect(details?.result?.stderr).not.toContain("codeforge-exec-");
    expect(details?.result?.stderr).toContain("main.cpp");
    expect(await waitForSandboxCleanup(submitBody.executionId)).toBe(true);
    await app.close();
  }, 180000);

  it("handles non-zero runtime exit code", async () => {
    const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
    const cookie = await issueSessionCookie(app);
    const submitResponse = await app.inject({
      method: "POST",
      url: "/v1/executions",
      headers: cookieHeaders(cookie, { "x-codeforge-request": "1" }),
      payload: {
        idempotencyKey: `test-cpp-exit42-${Date.now()}`,
        language: "cpp",
        runtimeVersion: "17",
        source: `
int main() {
    return 42;
}
        `,
      },
    });

    expect(submitResponse.statusCode).toBe(202);
    const submitBody = JSON.parse(submitResponse.body);
    const details = await waitForTerminal(app, cookie, submitBody.executionId);

    expect(details?.status).toBe("EXITED_NON_ZERO");
    expect(details?.result?.exitCode).toBe(42);
    await app.close();
  }, 180000);

  it("AI assistant accepts C++ payload in POST /v1/assist schema", async () => {
    const originalKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "REPLACE_WITH_YOUR_KEY";
    try {
      const app = await buildApp({ frontendOrigin: "http://127.0.0.1:5173" });
      const response = await app.inject({
        method: "POST",
        url: "/v1/assist",
        headers: {
          host: "127.0.0.1:3001",
          origin: "http://127.0.0.1:5173",
          "x-codeforge-request": "1",
        },
        payload: {
          mode: "debug",
          language: "cpp",
          languageVersion: "17",
          userPrompt: "How do I fix this syntax error?",
          context: {
            editorContent: "#include <iostream>\nint main() { return 0; }",
            compilerError: "main.cpp:3: error: expected ';' before '}' token",
          },
          exitCode: 1,
        },
      });

      expect(response.statusCode).not.toBe(400);
      expect(response.statusCode).toBe(503);
      await app.close();
    } finally {
      if (originalKey !== undefined) {
        process.env.GEMINI_API_KEY = originalKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
    }
  });
});
