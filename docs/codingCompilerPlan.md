# Coding Compiler — Product & Engineering Plan

> **Project type:** AI-assisted online multi-language compiler  
> **Primary engineering focus:** Secure, isolated execution of untrusted code  
> **Document status:** Initial architecture and implementation plan  
> **Last updated:** 22 November 2026
> **Source of truth:** This file contains the complete product plan and frontend engineering standards. The repository skill at `.agents/skills/codeforge/SKILL.md` operationalizes these rules for AI coding agents.

---

## 1. Product Definition

Build an online compiler where a user can select a programming language, write a single source file, provide standard input (stdin), execute the program, and inspect compilation errors, standard output (stdout), standard error (stderr), exit status, and resource usage.

The product also includes an AI chat assistant. Users can ask questions, generate code, understand code, debug errors, optimize implementations, and request test cases. The assistant responds in chat with explanations and code blocks. Users decide whether to copy generated code into the editor.

The compiler and AI assistant are separate capabilities:

- The **compiler** accepts and executes source code through the secure execution platform.
- The **AI assistant** generates or explains code but does not execute it or mutate the editor.
- The **execution platform** treats every submitted program as untrusted, regardless of whether a human or AI authored it.

### 1.1 Core user journey

1. Open the compiler.
2. Select a supported language and runtime version.
3. Write or paste code in the editor.
4. Optionally provide stdin.
5. Select **Run**.
6. See queue/execution status and streamed or final output.
7. Review compile errors, runtime errors, exit code, and resource usage.
8. Optionally use the AI chat to generate, explain, debug, optimize, or test code.
9. Copy AI-generated code from chat into the editor when desired.

### 1.2 Product principles

- Fast path to writing and running a single source file.
- No requirement to create an account for the initial compiler experience unless abuse controls or product requirements demand it.
- Strong isolation between user code and the platform.
- AI remains optional: compiler execution must work when the AI provider is unavailable.
- No automatic execution of AI-generated code.
- No permanent storage of source code by default.
- Prefer the simplest architecture that meets explicit reliability and security requirements.

---

## 2. Scope and Non-Goals

### 2.1 In scope

**Online compiler**

- Monaco-based code editor.
- Language and runtime-version selector.
- Single-file source submissions.
- Optional stdin.
- Asynchronous code execution.
- Compilation and runtime error reporting.
- stdout and stderr capture.
- Execution status, exit code, duration, and resource-limit outcomes.
- Cancellation where supported by the execution lifecycle.
- Per-request and per-user/IP rate limits and concurrency limits.

**AI chat assistant**

- Natural-language code generation.
- Code explanation.
- Debugging assistance using user-provided source and errors.
- Code optimization guidance.
- Edge-case analysis and test-case generation.
- Language conversion.
- Streaming chat responses.
- Copyable code blocks.
- Optional context from the editor, selected code, compiler error, or execution output.

**Execution infrastructure**

- Admission control and job queueing.
- Worker agents and scheduling.
- Language runtime registry.
- Compilation and execution supervision.
- Per-execution sandbox isolation.
- CPU, memory, process, filesystem, time, and output limits.
- Network isolation.
- Cleanup, recovery, and observability.

### 2.2 Explicitly out of scope for the initial product

- Saved snippets or snippet libraries.
- Persistent projects or workspaces.
- Multi-file project management.
- Cloud IDE environments or long-lived terminals.
- Git integration.
- Collaborative editing.
- Debugger UI and breakpoints.
- User-managed package installation.
- Automatic insertion, appending, or replacement of editor contents by AI.
- Automatic execution of AI-generated code.
- Arbitrary user-selected Docker images, shell commands, compiler commands, or runtime configuration.

These are deliberate exclusions, not implicit future commitments.

---

## 3. System Boundaries

The platform consists of three principal components.

### 3.1 Compiler frontend

Responsibilities:

- Editor and language-selection UI.
- stdin input area.
- Run and cancel interactions.
- Execution status and result presentation.
- AI chat interface.
- Explicit selection of context to share with AI.
- Copy code from AI chat into the clipboard.

The frontend is not trusted. All request validation, authorization, quota enforcement, and runtime selection must happen server-side.

### 3.2 AI service

Responsibilities:

- Authenticate and rate-limit AI requests.
- Build language-aware prompts and context.
- Call the configured model provider.
- Stream or return assistant responses.
- Validate structured model output where structured output is used.
- Keep provider credentials server-side.

The AI service must not have access to sandbox management, worker hosts, production credentials, or execution commands. It must never claim that code was compiled or run unless the execution platform actually did so.

### 3.3 Code execution platform (System B)

This is the security-critical subsystem and should be independently designed and deployable.

Responsibilities:

1. Validate execution requests.
2. Apply admission control and quotas.
3. Create and track execution jobs.
4. Queue and schedule work.
5. Select a trusted runtime definition.
6. Create an isolated execution environment.
7. Stage source code and stdin into the sandbox.
8. Compile where required.
9. Execute the program under hard resource limits.
10. Capture bounded stdout/stderr and exit information.
11. Publish status and output events.
12. Terminate processes and destroy the sandbox.
13. Reconcile abandoned jobs and orphaned resources.

The execution platform must not depend on projects, snippets, or persistent user workspaces.

---

## 4. High-Level Architecture

```text
                         COMPILER FRONTEND
                 +-------------------------------+
                 | Monaco Editor | stdin | Output|
                 | Language UI  | Run    | Status|
                 | AI Chat      | Copy code     |
                 +---------------+---------------+
                                 |
                  +--------------+--------------+
                  |                             |
             Execution API                   AI API
                  |                             |
          Validation / Quotas             Context Builder
                  |                             |
          Admission Control               Prompt Builder
                  |                             |
            Job Queue                    Model Provider
                  |                             |
            Scheduler                         Chat UI
                  |
             Worker Agent
                  |
        Sandbox Provider Interface
                  |
        Fresh Isolated Sandbox
         +--------+---------+
         | Compile (if any) |
         | Execute          |
         | Capture output   |
         +--------+---------+
                  |
         Cleanup / Reconciliation
                  |
       Execution Events / Result
                  |
              Frontend
```

### 4.1 Control plane and data plane

**Control plane** decides whether a request is accepted, where it should run, and how its state is tracked. It includes the Execution API, admission controller, queue/scheduler, job coordinator, and operational metadata.

**Data plane** runs the untrusted program. It includes worker agents, sandbox provisioning, process supervision, and the isolated runtime.

A compromise of an execution sandbox must not provide access to the control plane, other executions, application secrets, databases, or queue credentials.

### 4.2 Initial deployment shape

Start with a small number of independently deployable components:

- Compiler/Execution API.
- AI API.
- Worker agent.
- Redis-backed queue.
- Sandbox runtime on dedicated Linux worker infrastructure.
- Optional short-lived event transport for output/status streaming.

Do not create a separate microservice for every module. A modular monolith is appropriate for the API layer; worker and sandbox boundaries remain independently deployable because they have different trust and scaling requirements.

---

## 5. Technology Direction

These are initial choices to validate with a working prototype and benchmarks, not immutable commitments.

| Area | Initial direction | Notes |
|---|---|---|
| Frontend | React + TypeScript + Vite, run with Bun | Single-page compiler experience; keep UI and feature logic separated |
| Editor | Monaco Editor | Mature code-editor component with accessibility support enabled |
| HTTP client | Axios | One configured client, typed feature API modules, cancellation and normalized errors |
| Server state | TanStack React Query | Query caching, request deduplication, mutations, cancellation and invalidation |
| Icons | Lucide React | Consistent icon family with accessible labels for icon-only controls |
| Styling | CSS design tokens and component classes | Minimal editorial/technical design system; no UI framework required initially |
| Backend APIs | TypeScript + Fastify, run with Bun | Typed API and request validation |
| AI API | TypeScript, run with Bun | Separate provider integration and quotas |
| Package manager / app runtime | Bun | Use `bun install` and Bun scripts for frontend/backend development and execution |
| Queue | Redis + BullMQ | Suitable for initial asynchronous scheduling |
| Execution metadata | Redis initially; evaluate PostgreSQL | Depends on durability, audit, and recovery requirements |
| Worker | TypeScript on Bun initially; benchmark Go later | Keep worker responsibilities small and explicit |
| Sandbox development | Docker | Local development and early integration only |
| Production isolation | Evaluate gVisor and Firecracker | Select based on threat model, compatibility, performance, and operational capability |
| Realtime output | SSE initially or WebSocket if interactive stdin is required | Choose based on interaction requirements |
| Metrics | Prometheus + Grafana | Queue, worker, sandbox, and API health |
| Logging | Structured JSON logs | Never include source code or secrets |

### 5.1 Bun development and runtime standard

Use **Bun as the package manager and JavaScript/TypeScript runtime** for the product's frontend tooling, backend API, AI API, and initial TypeScript worker. Do not use npm, Yarn, or pnpm for normal project install/run workflows. Commit the Bun lockfile (`bun.lock`) so dependency resolution is reproducible.

The frontend and backend live in a Bun workspace monorepo at `faizan/codeforge/`. The frontend uses React + TypeScript + Vite, Axios for HTTP, and TanStack React Query for server state:

```text
faizan/
└── codeforge/
    ├── frontend/       # React + TypeScript + Vite + Monaco + Axios + React Query
    ├── backend/        # Fastify API running on Bun
    ├── docs/           # Single canonical product and engineering plan
    ├── .agents/skills/codeforge/SKILL.md  # Reusable project-specific coding skill
    ├── package.json    # Bun workspace root and shared scripts
    ├── bun.lock        # Generated by `bun install`
    └── README.md
```

From the `codeforge` root, install dependencies and start both apps concurrently:

```bash
bun install
bun run dev
```

The root `dev` script runs the `dev` scripts of the `@codeforge/frontend` and `@codeforge/backend` workspaces in parallel. The expected local endpoints are:

- Frontend: `http://127.0.0.1:5173`
- Backend health check: `http://127.0.0.1:3001/v1/health`

Run either app independently when needed:

```bash
bun run dev:frontend
bun run dev:backend
```

Use `bun run typecheck` and `bun run build` from the repository root for validation. The frontend Vite CLI should be launched with Bun (`bun run --bun vite ...`) rather than allowing its Node shebang to select another runtime. The backend should use Bun directly, e.g. `bun --watch run src/server.ts` in development and `bun run src/server.ts` in the start script.

**Important boundary:** Bun runs our application services; it is not the sandbox for arbitrary user submissions. User programs must execute inside the separately isolated sandbox using the selected, pinned language runtime (Python, GCC/G++, JVM, Node.js, Go, etc.). Never execute submitted source code inside the API process or the Bun worker host outside the sandbox.

### 5.2 Important technology caveats

- Docker containers share the host kernel and must not automatically be treated as a sufficient security boundary for hostile multi-tenant workloads.
- gVisor and Firecracker provide different isolation models; neither removes the need for host hardening, resource limits, network policy, and security testing.
- BullMQ/Redis delivery must be treated as at-least-once. The system must tolerate duplicate delivery and worker crashes.
- PostgreSQL should be introduced when durable execution records, transactional outbox delivery, auditability, or product requirements justify it. Do not add it merely by habit.
- If durable metadata is required, use a transactional outbox to avoid losing a job between committing a database record and publishing it to Redis.
- Keep runtime definitions and sandbox-provider interfaces independent of the API framework and queue implementation.

---

## 6. Execution API and Request Contract

### 6.1 Submit execution

`POST /v1/executions`

Example request:

```json
{
  "language": "cpp",
  "runtimeVersion": "cpp17",
  "source": "#include <iostream>\nint main() { return 0; }",
  "stdin": ""
}
```

Example response:

```http
HTTP/1.1 202 Accepted
Content-Type: application/json
```

```json
{
  "executionId": "exec_123",
  "status": "QUEUED"
}
```

The endpoint must return promptly. It must not keep the request open while the program compiles and executes.

### 6.2 Other endpoints

```http
GET  /v1/executions/:executionId
POST /v1/executions/:executionId/cancel
GET  /v1/executions/:executionId/events
```

The events endpoint may use SSE for one-way output/status streaming. Use WebSockets if the product later requires interactive stdin during execution, terminal-like bidirectional communication, or other full-duplex behavior.

### 6.3 Request validation

Validate on the server:

- Supported language identifier.
- Allowlisted runtime version.
- Source size and stdin size.
- Request content type and schema.
- User/IP rate limits and active execution quotas.
- Maximum queue admission limits.
- Authentication and authorization where applicable.

Never accept from the client:

- Arbitrary shell commands.
- Executable paths.
- Arbitrary compiler arguments.
- Arbitrary container images.
- Host filesystem paths or mounts.
- Sandbox resource limits beyond an approved policy tier.
- Network enablement without a separately designed policy.

The server maps the user-facing language/version identifier to a trusted runtime definition.

---

## 7. Execution Lifecycle and State Machine

### 7.1 Lifecycle

```text
REQUEST_RECEIVED
      |
      v
VALIDATING
      |
      v
ADMISSION_CHECK
      |
      v
QUEUED
      |
      v
STARTING
      |
      v
SANDBOX_CREATED
      |
      v
PREPARING
      |
      v
COMPILING (when required)
      |
      v
RUNNING
      |
      v
FINALIZING
      |
      v
CLEANUP
      |
      v
TERMINAL RESULT
```

Not every language needs a compilation phase. Interpreted runtimes can transition from preparation to running.

### 7.2 Suggested states

```typescript
type ExecutionStatus =
  | "QUEUED"
  | "STARTING"
  | "PREPARING"
  | "COMPILING"
  | "RUNNING"
  | "SUCCEEDED"
  | "COMPILATION_FAILED"
  | "EXITED_NON_ZERO"
  | "TIMED_OUT"
  | "MEMORY_LIMIT_EXCEEDED"
  | "CPU_LIMIT_EXCEEDED"
  | "OUTPUT_LIMIT_EXCEEDED"
  | "CANCELLED"
  | "INFRASTRUCTURE_ERROR";
```

Terminal statuses must not transition back to active states. State transitions should be validated and applied atomically by the authoritative execution coordinator.

### 7.3 Distinguish failure classes

- **Compilation failure:** The compiler rejects the submitted source.
- **Runtime failure:** The user's program exits unsuccessfully or fails at runtime.
- **Resource-limit result:** The program exceeds a configured execution limit.
- **Infrastructure failure:** The worker, sandbox provider, queue, or platform fails.

Do not report user-code errors as infrastructure failures. Do not automatically retry arbitrary user code after it has started.

---

## 8. Sandbox and Process Supervision Architecture

This is the highest-priority security component.

### 8.1 Threat model

Assume submitted programs are malicious. They may attempt to:

- Read host files or other users' files.
- Read environment variables or credentials.
- Execute shell commands or spawn child processes.
- Consume unlimited CPU or memory.
- Create process/thread explosions.
- Fill temporary storage.
- Flood stdout/stderr.
- Access internal services, cloud metadata endpoints, or the public internet.
- Exploit compiler/runtime vulnerabilities.
- Escape the sandbox or attack the worker host.

### 8.2 Sandbox policy

Each submission gets a fresh, isolated execution environment. The environment must be destroyed after the run or any failure.

Minimum controls to design and test:

- Non-root execution.
- No privileged containers.
- No Docker socket mounted into the sandbox.
- No production credentials or cloud credentials.
- No host filesystem mounts except carefully controlled, minimal, read-only runtime assets where unavoidable.
- Ephemeral, execution-specific workspace.
- Read-only runtime filesystem where possible.
- Strict writable workspace and temporary-directory quotas.
- Dropped Linux capabilities.
- Seccomp and appropriate namespace restrictions.
- CPU quota and wall-clock deadline.
- Hard memory limit.
- PID/process limit.
- File-size and disk quota.
- Bounded stdout/stderr.
- Default-deny network egress enforced outside the guest process.
- Protection against access to host and cloud metadata endpoints.
- Host-controlled termination of the entire sandbox and all descendants.
- Cleanup verification and orphan reconciliation.

A read-only root filesystem by itself is not complete filesystem isolation. Writable mounts, symlinks, mount propagation, temporary directories, and permissions must also be controlled.

### 8.3 Isolation technology evaluation

| Technology | Role | Considerations |
|---|---|---|
| Docker | Local development and early prototype | Shares host kernel; hardening is necessary and it is not automatically an adequate hostile multi-tenant boundary |
| gVisor | Candidate production sandbox | Additional application-kernel isolation; evaluate syscall compatibility, overhead, and operations |
| Firecracker | Candidate higher-assurance microVM boundary | Guest kernel isolation; requires VM image, boot, networking, and lifecycle operations |

Decision: build a provider abstraction, prototype Docker locally, and evaluate gVisor and Firecracker against the actual threat model before production launch. Do not claim production isolation until adversarial tests validate the deployed configuration.

### 8.4 Sandbox provider boundary

```typescript
interface SandboxProvider {
  create(config: SandboxConfig): Promise<SandboxInstance>;
  execute(
    sandboxId: string,
    command: ExecutionCommand
  ): Promise<ProcessHandle>;
  terminate(sandboxId: string): Promise<void>;
  destroy(sandboxId: string): Promise<void>;
}
```

This is an orchestration interface, not a claim that providers have equivalent security. Each implementation must pass its own configuration and conformance tests.

### 8.5 Process supervision

The worker host agent retains ultimate authority to terminate the sandbox. A restricted supervisor within the sandbox may manage compiler/program processes, stdin, stdout, and stderr, but it must not be able to weaken host-enforced limits.

Process handling requirements:

- Invoke trusted executables with argument arrays; never interpolate user input into shell commands.
- Use a fixed working directory inside the sandbox.
- Use allowlisted compiler flags and runtime configuration.
- Track process groups or equivalent sandbox-level process ownership.
- Enforce both wall-clock and CPU limits.
- Terminate the complete process tree or destroy the whole sandbox on timeout/cancellation.
- Bound and stream output rather than buffering unbounded data in memory.
- Treat compiler binaries and source parsers as attack surface; compile inside the isolated environment.

### 8.6 Initial resource profiles

The following are prototype starting values only. Benchmark and adjust by runtime and workload before production.

| Resource | Prototype starting policy |
|---|---:|
| Program wall-clock timeout | 5 seconds |
| Memory | 128 MB for lightweight runtimes; runtime-specific profiles required |
| CPU | 1 vCPU quota |
| Process count | 32 |
| Workspace disk | 50 MB |
| Combined stdout/stderr | 1 MB |
| Concurrent runs per identity | 2 |

Separate compilation and execution profiles. JVM startup and native compilation may require more resources than a small interpreted program. Users must not be allowed to raise limits arbitrarily.

---

## 9. Language Runtime Architecture

Use a runtime registry and language-specific adapters. Do not scatter language-specific `if/else` logic through the worker or API.

### 9.1 Initial language candidates

| Language | Execution strategy |
|---|---|
| Python | Run interpreter on source file |
| JavaScript | Run Node.js on source file |
| C | Compile with approved GCC toolchain, then execute binary |
| C++ | Compile with approved G++ standard/toolchain, then execute binary |
| Java | Compile with `javac`, then execute using JVM |
| Go | Build with approved Go toolchain, then execute binary |
| TypeScript | Add after deciding and pinning the transpilation/runtime strategy |

Start with one interpreted runtime and one compiled runtime to validate the architecture before adding all languages.

### 9.2 Runtime contract

```typescript
interface RuntimeDefinition {
  id: string;
  version: string;
  capabilities: RuntimeCapabilities;
  prepare(context: RuntimeContext): Promise<void>;
  compile?(context: RuntimeContext): Promise<CompileResult>;
  execute(context: RuntimeContext): Promise<ProcessResult>;
}

interface RuntimeCapabilities {
  compilation: boolean;
  interactiveInput: boolean;
}
```

Refine the interface as real runtime behavior becomes clear. Avoid forcing every language to implement meaningless methods.

### 9.3 Trusted runtime configuration

Runtime definitions should specify:

- Pinned image/toolchain identifier and digest.
- Executable path.
- Fixed compiler flags.
- Source and output file names.
- Working directory.
- Build timeout and run timeout policy.
- Resource profile.
- Supported language standard/version.

Do not use floating `latest` tags in production. Record the exact runtime/toolchain version for each execution.

### 9.4 Safe process invocation

Use a process API that accepts an executable and argument array without invoking a shell.

Example configuration:

```typescript
const compileCommand = {
  executable: "/usr/bin/g++",
  args: [
    "-std=c++17",
    "-O2",
    "/workspace/main.cpp",
    "-o",
    "/workspace/program"
  ],
  cwd: "/workspace"
};
```

The example is a trusted server-side command definition. The user must not control the executable, output path, or arbitrary flags. The compiler itself runs inside the sandbox.

---

## 10. Queueing, Admission Control, and Scheduling

### 10.1 Admission control vs scheduling

These are separate responsibilities:

- **Admission controller:** Determines whether a request can be accepted under current policy and capacity constraints.
- **Scheduler:** Determines which eligible worker/pool should execute an accepted job.

A queued job is not a guarantee that a worker has already been reserved.

### 10.2 Initial queue

Use Redis + BullMQ for the initial asynchronous job queue.

Queue payloads should contain minimal metadata and short-lived source references where applicable:

```typescript
interface ExecutionJob {
  executionId: string;
  attemptId: string;
  language: string;
  runtimeVersion: string;
  sourceReference: string;
  stdinReference?: string;
  resourceProfile: string;
}
```

For a small prototype, bounded source and stdin may be carried in a queue payload. This must be reconsidered before production because Redis persistence, backups, logs, and job retention can retain source. Prefer private short-lived object storage or another controlled transient-input channel for larger payloads.

### 10.3 At-least-once delivery and idempotency

Assume jobs can be delivered more than once.

Use:

- Stable execution IDs.
- Separate attempt IDs.
- Worker leases/heartbeats.
- Monotonically increasing fencing tokens where needed.
- Atomic state transitions.
- Sandbox ownership tracking.
- Duplicate-active-execution detection.
- Orphan reconciliation.

Do not automatically retry a program after it has started unless the system can establish that the previous attempt is no longer running and retry is safe under the execution policy.

### 10.4 Worker pools

Initially, a shared worker pool is acceptable. As workload differences become measurable, separate pools for interpreted runtimes, native compilation, and JVM workloads. Scale using queue wait time, queue depth, worker capacity, memory pressure, and sandbox startup latency—not CPU utilization alone.

---

## 11. Output, Events, and Cancellation

### 11.1 Event model

```typescript
type ExecutionEvent =
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "STATUS";
      status: ExecutionStatus;
    }
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "STDOUT" | "STDERR";
      data: string;
    }
  | {
      eventId: string;
      executionId: string;
      sequence: number;
      type: "COMPLETED";
      exitCode: number;
      durationMs: number;
    };
```

### 11.2 Output controls

- Stream bounded chunks.
- Enforce a combined output-byte limit.
- Do not buffer unlimited output in memory.
- Apply backpressure or terminate when limits are reached.
- Preserve event ordering with sequence numbers.
- Support reconnection using short-lived event retention or a final result snapshot.
- Do not expose one execution's events to another user.
- Treat output as untrusted text in the frontend; never render it as raw HTML.

### 11.3 Cancellation

Cancellation must terminate the actual sandbox/process tree, not merely change a database or queue status.

Handle races between completion and cancellation with authoritative atomic state transitions. Whichever terminal transition wins is final. A cancellation request after completion must not turn a completed execution into `CANCELLED`.

For the first version, stdin can be supplied before execution. Interactive stdin while a program is running is a separate capability that may justify WebSockets and additional process-supervision work.

---

## 12. Temporary Data and Privacy

There is no snippet-saving or project-persistence feature.

### 12.1 Source-code lifecycle

- Accept source only for the requested execution.
- Keep it only in memory or controlled short-lived storage as needed to dispatch the job.
- Stage it into an execution-specific ephemeral workspace.
- Remove temporary input after execution/cleanup.
- Apply TTL/expiration as a fallback if a deletion workflow fails.
- Do not include source in logs, traces, metrics, analytics, or error reports.
- Avoid durable queue payloads containing source unless retention and backup behavior are explicitly understood and accepted.

### 12.2 AI context lifecycle

When a user chooses to provide editor content or a selection to AI, that content is transmitted to the configured model provider. Explain this clearly in the product's privacy notice/context controls.

- Send only the context needed for the request.
- Do not silently attach the whole editor to every chat message.
- Keep provider credentials server-side.
- Apply provider-specific data-retention settings and review contractual/privacy terms.
- Do not log conversation source code or secrets.
- Define whether chat history is session-only or persisted; default to session-only for the initial version unless a product requirement changes this.

### 12.3 Operational metadata

Potential short-lived metadata includes execution ID, runtime, status, timestamps, exit code, duration, resource usage, and failure category. Define a retention period before production. Do not confuse retaining operational metadata with retaining source code.

---

## 13. AI Chat Assistant

### 13.1 Responsibilities

- Generate code from a natural-language request.
- Explain code and algorithms.
- Debug code using supplied source and compiler/runtime output.
- Suggest optimizations and explain trade-offs.
- Identify edge cases.
- Generate tests and expected outputs.
- Convert code between supported languages.

The assistant responds in the chat panel with prose and code blocks. The user uses an explicit **Copy Code** action if they want to transfer generated code to the editor.

### 13.2 Explicitly prohibited AI behavior

- No direct editor mutation.
- No automatic append or replacement.
- No automatic execution.
- No direct sandbox or worker access.
- No arbitrary shell/tool execution.
- No claims that generated code was tested unless the compiler actually executed it.

### 13.3 Context contract

```typescript
interface ChatRequest {
  conversationId: string;
  message: string;
  language: string;
  languageVersion: string;
  context?: {
    selectedCode?: string;
    editorContent?: string;
    compilerError?: string;
    executionOutput?: string;
  };
}
```

Context is optional and should be explicit. Examples:

- Explain selected code: send only the selection.
- Debug compiler error: send relevant source and compiler error.
- Generate a new algorithm: send prompt and language/version; editor context is not necessarily required.
- Optimize an implementation: send the relevant source and any necessary constraints.

### 13.4 AI response handling

Use streaming chat responses for a responsive experience. If structured code artifacts are used, validate their schema and language metadata. Do not rely on fragile regular-expression extraction of Markdown fences for the primary code contract.

Model output is untrusted. It must never be executed automatically. The user can copy it into the editor and explicitly submit it through the ordinary execution API.

### 13.5 AI security and cost controls

- Authenticate requests and apply rate limits.
- Enforce context size and token budgets.
- Enforce response-size and generation-time limits.
- Keep provider API keys on the server.
- Treat editor content as untrusted data; prompt injection in comments or source must not override system rules.
- Do not expose secrets or internal prompts through error messages.
- Handle provider timeouts and outages gracefully.
- Keep the compiler operational without the AI provider.

---

## 14. Frontend Architecture and Engineering Standards

This section summarizes the frontend architecture. The complete, normative frontend design and engineering standard is consolidated in **Appendix A — Full Frontend Engineering Standard** at the end of this document. There is no separate frontend standards document; this plan is the single source of truth for product and engineering decisions.

### 14.1 Main layout

- Minimal, distinctive online compiler workspace.
- Monaco editor as the dominant surface.
- Language/runtime selector.
- Run button and optional cancel button.
- stdin panel.
- Output panel with stdout, stderr, exit status, and resource information.
- AI chat panel with conversational responses and copyable code blocks.
- No snippet library, saved projects, editor auto-insertion, or persistent workspace.

### 14.2 Visual design direction

- Use deliberate typography pairings rather than generic system-font-only styling. Starter pairing: Fraunces for display, DM Sans for interface text, and IBM Plex Mono for technical metadata.
- Use a restrained warm-neutral palette, deep evergreen primary accent, and a small clay/rust accent. Avoid predictable purple gradients and generic SaaS dashboard styling.
- Create spatial interest with asymmetrical editor/chat proportions, considered alignment, editorial labels, and occasional grid-breaking composition without sacrificing usability.
- Add visual depth through subtle texture, layered surfaces, low-contrast borders, and restrained shadows—not decorative noise around the editor.
- Use orchestrated, short motion for hierarchy and feedback. Prefer transform/opacity. Scroll-triggered reveals are optional for supporting content only; essential editor controls must never depend on scrolling or animation.
- Respect `prefers-reduced-motion` and preserve the interface when motion is disabled.

### 14.3 State ownership

| State | Suggested owner |
|---|---|
| Editor document, cursor, selection, undo history | Monaco model/editor |
| Selected language/version and stdin | Local React state or compiler feature hook |
| Panel visibility and small UI controls | React component state |
| Backend health, execution status/result | TanStack React Query |
| Execution submission/cancellation | TanStack Query mutations and execution API module |
| Streaming execution events | Dedicated SSE/WebSocket event client |
| AI chat draft and transient stream state | Feature-local React state or a focused reducer/store |
| Non-streaming AI request lifecycle | TanStack Query mutation |

Do not send every editor keystroke into global state or to the server. Do not persist editor source or chat history by default.

### 14.4 Axios and TanStack React Query

- Use one configured Axios instance with a base URL, timeout, and consistent error normalization.
- Keep endpoint functions in feature API modules; JSX components and hooks should not construct raw HTTP requests.
- Use TanStack Query for remote/server state, deduplication, caching, mutations, cancellation, and invalidation—not as a global state store for editor text.
- Centralize query keys and QueryClient configuration.
- Avoid `useEffect`-based ad hoc data fetching when a query can express the operation.
- Do not automatically retry execution submission unless the endpoint supports idempotency keys.
- Use SSE or Fetch streaming for token/event streams; don't force streaming protocols through ordinary Axios JSON helpers.

### 14.5 Component architecture and clean code

- Keep JSX declarative and presentation-focused. Put business rules, API orchestration, state transitions, validation, and complex transformations in hooks/services.
- Use feature-oriented modules for compiler and AI assistant.
- Keep language metadata in one source of truth (language id, display name, Monaco language, filename, runtime version, starter source).
- Avoid large components, nested conditional logic in JSX, inline API calls, and duplicated request/error handling.
- Apply DRY where behavior or domain knowledge is genuinely shared; do not introduce abstractions for one trivial use case.
- Use strict TypeScript and avoid `any` or unsafe type assertions.
- Keep Monaco isolated from unrelated component rerenders and avoid broad context updates for keystroke-level data.

### 14.6 Accessibility and keyboard support

- Target WCAG 2.2 AA; use semantic HTML before ARIA.
- Provide a skip link and meaningful landmarks/headings.
- Give every input/select an accessible name and connect help/error text through `aria-describedby`.
- Ensure all actions are keyboard-operable, preserve logical tab order, and show visible focus.
- Configure Monaco accessibility support and test actual keyboard/screen-reader behavior; do not assume the editor is accessible by configuration alone.
- Announce important status changes with restrained live regions. Do not announce every streamed output token.
- Never use color alone to communicate status; respect zoom/reflow, contrast, and target-size requirements.
- Support reduced motion. Dialogs/popovers must manage and restore focus and support Escape where appropriate.

### 14.7 React performance rules

Use Vercel's 70 React/Next.js performance rules across eight categories as a review reference: eliminating waterfalls (`async-`), bundle optimization (`bundle-`), server-side performance (`server-`), client-side data fetching (`client-`), rerender optimization (`rerender-`), rendering performance (`rendering-`), JavaScript performance (`js-`), and advanced patterns (`advanced-`). The upstream reference is [Vercel React Best Practices](https://github.com/vercel/vercel-plugin/tree/main/skills/react-best-practices).

This repository currently uses React + Vite as a client-rendered SPA. Next.js-specific Server Component, RSC serialization, `React.cache()`, `next/dynamic`, and `next/font` rules are not direct requirements and must not be copied mechanically. Apply relevant React/client/API principles and revisit SSR-specific rules only if the architecture changes to Next.js or another SSR framework.

Priority order: eliminate waterfalls and unnecessary bundle weight first; then optimize data fetching and rendering; only then consider lower-impact JavaScript micro-optimizations. Measure before adding memoization or complexity.

### 14.8 Frontend safety

- Render compiler output and AI output as text/escaped content, not raw HTML.
- Sanitize or safely render Markdown from the AI.
- Treat editor content and AI output as untrusted data.
- Handle disconnects, duplicate events, late events, and cancelled requests.
- Dispose Monaco models, subscriptions, event listeners, and realtime connections correctly.
- Do not store provider secrets in the browser.
- Never automatically execute AI-generated code.

---

## 15. Reliability and Failure Handling

| Failure scenario | Expected behavior |
|---|---|
| Redis unavailable | Reject or defer new execution requests safely; do not silently lose accepted work |
| Worker crashes | Detect expired lease, reconcile sandbox, classify attempt, and recover according to retry policy |
| Host crashes | Replace/dispose host and clean up orphaned resources |
| Sandbox fails to start | Report controlled infrastructure error; clean partial resources |
| Compiler returns non-zero | Return compilation error, not infrastructure error |
| Program exits non-zero | Return runtime result and exit code |
| Infinite loop | Enforce deadline and terminate sandbox |
| Memory exhaustion | Enforce hard memory limit and report resource-limit result |
| PID explosion | Enforce process limit and terminate sandbox |
| Output flood | Enforce output cap and stop or truncate according to policy |
| User disconnects | Execution continues or is cancelled according to explicit product policy; result remains retrievable for its short retention window |
| Duplicate queue delivery | Prevent duplicate active attempts using execution identity and leases |
| Cancel races with completion | Apply atomic terminal-state transition |
| AI provider unavailable | Show controlled AI error; compiler continues to function |
| AI stream disconnects | Allow safe reconnect/retry where supported; do not duplicate chat messages |
| Temporary source deletion fails | Expiration/reconciler removes it; alert on repeated cleanup failures |

### 15.1 Orphan reconciliation

A separate reconciler should inspect:

- Executions with expired worker leases.
- Sandboxes without a valid active owner.
- Jobs marked running without a live worker.
- Incomplete sandbox destruction.
- Temporary source objects past retention deadline.

The reconciler must establish that an old attempt is no longer active before requeuing work. It must not blindly retry expired jobs.

### 15.2 Idempotent cleanup

Sandbox destruction and temporary-data deletion should be safe to repeat. Cleanup should be attempted on success, compile failure, runtime failure, timeout, cancellation, and infrastructure failure.

---

## 16. Security Requirements

Security is an architectural property, not a middleware checkbox.

### 16.1 API and abuse protection

- Authentication or appropriately designed anonymous identity controls.
- Per-user/IP request rate limits.
- Per-identity active-execution quotas.
- Queue admission limits.
- Request/body size limits.
- Language/runtime allowlists.
- Strict schema validation.
- Secure CORS and security headers.
- Do not trust client-supplied user IDs or resource profiles.

### 16.2 Worker and host hardening

- Dedicated worker hosts or an equivalently isolated execution environment.
- Minimal worker identity and permissions.
- No database or broad cloud credentials on sandbox hosts.
- Restricted control-plane access.
- Host kernel and runtime patching.
- Runtime image scanning and provenance controls.
- Network segmentation and default-deny policies.
- Host monitoring for unexpected process, network, or filesystem behavior.

### 16.3 Security test corpus

Include tests for:

1. Empty source.
2. Invalid syntax.
3. Infinite loop.
4. Memory exhaustion.
5. Fork/process bomb.
6. Large stdout.
7. Large stderr.
8. Binary or invalidly encoded output.
9. Non-zero exit code.
10. Compiler timeout.
11. Runtime timeout.
12. Filesystem traversal attempts.
13. Symlink and archive extraction attacks if file/archive inputs are introduced.
14. Host file access attempts.
15. Environment-variable inspection.
16. Network access attempts.
17. Private IP and metadata endpoint access attempts.
18. Cross-execution filesystem access attempts.
19. Malicious compiler input.
20. Sandbox escape test cases appropriate to the selected runtime.
21. Duplicate job delivery.
22. Worker crash during compile and during execution.
23. Cancellation during compile and execution.
24. Temporary-input cleanup failures.

Run security tests against the actual deployed sandbox configuration, not just a local Docker development environment.

---

## 17. Observability and Operational Metrics

### 17.1 API metrics

- Request rate and latency (p50/p95/p99).
- Validation and admission rejection rates.
- HTTP error rate.
- Authentication failures.
- Active executions by policy tier.

### 17.2 Queue and worker metrics

- Queue depth.
- Oldest queued job age.
- Queue wait time.
- Job retries and duplicate deliveries.
- Worker heartbeat failures.
- Active executions per worker.
- Worker capacity and saturation.
- Dead-letter or failed-job count.

### 17.3 Sandbox and runtime metrics

- Sandbox startup latency.
- Compilation duration.
- Program execution duration.
- CPU and peak memory usage.
- Timeout rate.
- Memory/PID/output-limit violations.
- Cleanup latency and cleanup failure rate.
- Orphaned sandbox count.
- Runtime-specific failure rate.

### 17.4 AI metrics

- Generation/chat request rate.
- Provider latency and error rate.
- Token usage and estimated cost.
- Context and response size.
- Cancellation and timeout rates.
- Rate-limit rejections.

Never place source code, stdin, API keys, prompts containing private code, or full AI conversations in metric labels or ordinary logs. Use correlation IDs and carefully controlled metadata.

---

## 18. Testing Strategy

| Test layer | Coverage |
|---|---|
| Unit | Request validation, state transitions, runtime registry, resource policy, prompt/context construction |
| Integration | API + queue, worker + sandbox provider, event delivery, temporary input lifecycle |
| End-to-end | Submit code, compile, execute, stream/return results, cancel, clean up |
| Security | Isolation, filesystem, network, resource exhaustion, sandbox escape, cross-tenant access |
| Load | Concurrent submissions, queue pressure, worker saturation, output streaming, cleanup under load |
| Failure injection | Redis interruption, worker kill, host loss, provider timeout, sandbox creation/destruction failure |

### 18.1 Initial end-to-end test matrix

- Python valid program.
- C++ valid program with stdin.
- Compile error.
- Runtime error.
- Non-zero exit.
- Empty input and empty source.
- Timeout.
- Memory limit.
- Output limit.
- Cancel while queued.
- Cancel during compilation.
- Cancel during execution.
- Browser disconnect and reconnect.
- Worker crash.
- Duplicate job delivery.
- Cleanup after every terminal path.

---

## 19. Deployment and Infrastructure Plan

### 19.1 Initial topology

```text
Internet
   |
TLS / Reverse Proxy
   |
Compiler API ---------------- AI API
   |                            |
Redis / Queue                Model Provider
   |
Dedicated Worker Network
   |
Worker Hosts
   |
Isolated Sandboxes
```

### 19.2 Trust boundaries

- Public APIs must not execute source code directly.
- Worker hosts must be separated from application/database trust domains.
- Sandboxes must have no access to Redis, PostgreSQL, internal APIs, host management endpoints, or cloud metadata.
- Only the worker agent should have the narrowly scoped permission needed to create/manage sandboxes.
- Realtime event access must be authenticated and scoped to the requesting execution.

### 19.3 Production readiness work

- TLS and secret management.
- Hardened worker images and host configuration.
- Pinned runtime images and toolchains.
- CI/CD with security scanning.
- Database/Redis backup and recovery policy where applicable.
- Worker draining and deployment strategy.
- Resource and cost monitoring.
- Incident response and sandbox compromise runbook.

---

## 20. Phased Implementation Roadmap

### Phase 0 — Requirements and design

**Tasks**

- Confirm first supported languages and versions.
- Define source/stdin/output size limits.
- Define execution timeout and resource profiles.
- Write threat model and trust-boundary diagram.
- Decide anonymous vs authenticated usage and quotas.
- Decide source, output, and execution-metadata retention.
- Select event transport for V1.

**Exit criteria**

- Agreed API contracts.
- Documented job state machine.
- Documented sandbox threat model.
- Approved prototype resource policies.

### Phase 1 — Single-runtime vertical slice

**Tasks**

- Set up repository and TypeScript conventions.
- Implement Execution API.
- Implement one interpreted runtime (Python is a suitable candidate).
- Implement local sandbox provider for development.
- Implement process supervision and bounded output capture.
- Implement wall-clock, CPU, memory, PID, and output limits to the extent supported by the development environment.
- Implement cleanup on success and failure.
- Build a minimal editor and result UI.

**Exit criteria**

A user can submit Python source and stdin, execute in an isolated development environment, see output/status, and verify cleanup.

### Phase 2 — First compiled runtime

**Tasks**

- Add C++ or C as the first compiled runtime.
- Separate compilation and execution phases.
- Return compiler diagnostics distinctly from runtime errors.
- Add trusted runtime registry and pinned toolchain configuration.

**Exit criteria**

Both interpreted and compiled execution use the same lifecycle and sandbox boundary.

### Phase 3 — Distributed execution

**Tasks**

- Integrate Redis + BullMQ.
- Implement worker agent and job claiming.
- Add admission control and concurrency limits.
- Add execution/attempt IDs, leases, heartbeats, and state reconciliation.
- Add cancellation and orphan cleanup.
- Decide whether PostgreSQL and transactional outbox are required for the chosen durability target.

**Exit criteria**

Execution is asynchronous and survives expected worker/queue failure modes without duplicate active executions or abandoned sandboxes.

### Phase 4 — Production sandbox evaluation

**Tasks**

- Evaluate gVisor and Firecracker.
- Deploy worker hosts in a dedicated network/trust domain.
- Enforce default-deny networking.
- Harden filesystems, capabilities, syscalls, and host permissions.
- Run adversarial and resource-exhaustion tests.

**Exit criteria**

The selected sandbox configuration passes documented security and isolation tests. No production launch based solely on a successful Docker demo.

### Phase 5 — More languages and streaming

**Tasks**

- Add JavaScript/Node.js.
- Add Java.
- Add Go.
- Add remaining prioritized languages.
- Add status and output streaming.
- Add reconnection and event sequencing.
- Add runtime-specific resource profiles.

**Exit criteria**

Each supported runtime passes the common conformance test suite and language-specific tests.

### Phase 6 — AI chat assistant

**Tasks**

- Implement separate AI API.
- Add model-provider abstraction.
- Add language-aware prompt/context builder.
- Add chat streaming.
- Add code generation, explanation, debugging, optimization, and test-generation flows.
- Add copyable code blocks.
- Add context controls for selected code, full editor content, and execution/compiler output.
- Add rate limits, token budgets, privacy disclosure, and provider failure handling.

**Exit criteria**

AI chat works independently of the compiler, generated code is never automatically inserted or executed, and the compiler remains functional if the AI provider is down.

### Phase 7 — Production readiness and scale

**Tasks**

- Load testing and capacity benchmarks.
- Worker autoscaling based on queue and resource metrics.
- Runtime image patching and scanning.
- Alerts and dashboards.
- Incident response runbooks.
- Retention/deletion verification.
- Backup, recovery, and deployment-drain testing.

**Exit criteria**

Operational SLOs, capacity limits, security controls, and incident procedures are documented and validated.

---

## 21. Production Acceptance Criteria

The product is not production-ready merely because a Hello World program runs.

### Functional

- Every advertised language/version works with documented constraints.
- Compilation failures and runtime failures are distinguishable.
- stdin, stdout, and stderr work correctly within limits.
- Status, exit code, and duration are reported correctly.
- Cancellation works for queued and active jobs.

### Security

- User code cannot access host secrets or another execution's files.
- Sandbox network access follows default-deny policy.
- CPU, memory, PID, disk, time, and output limits are enforced outside untrusted code.
- Compiler and runtime execute inside the sandbox.
- No privileged container or host management socket is exposed.
- The worker can terminate an unresponsive or malicious sandbox.

### Reliability

- Duplicate queue deliveries do not create concurrent duplicate active executions.
- Worker crashes are detected and reconciled.
- Cleanup runs on every terminal path.
- Orphaned sandboxes and temporary source are detected and removed.
- Output streaming handles slow clients and reconnects safely.

### Privacy

- No snippet or project persistence exists.
- Source code is not logged.
- Temporary source is deleted or expires under a defined policy.
- AI context is shared with the provider only under explicit, understandable context behavior.
- Execution and chat retention policies are documented.

### Operations

- Queue backlog, worker health, sandbox startup, execution duration, cleanup, and resource-limit events are observable.
- Alerts exist for abnormal execution volume, worker instability, cleanup failures, and suspected isolation violations.
- Runtime images and hosts have a patching process.

---

## 22. Open Architectural Decisions

Resolve these through prototypes, threat-model review, and benchmarks rather than guesswork.

1. **Anonymous vs authenticated execution:** What abuse controls and identity model are required for launch?
2. **First language set:** Which one interpreted and one compiled language form the initial vertical slice?
3. **Sandbox selection:** Does gVisor meet our required threat model and compatibility needs, or is Firecracker necessary from the start?
4. **Worker implementation:** Is TypeScript sufficient for process supervision, or do benchmarks/operational needs justify Go?
5. **Execution durability:** Must accepted jobs survive Redis loss/restart? If yes, use durable metadata and an outbox-backed dispatch flow.
6. **Source transport:** Bounded queue payload vs private short-lived object storage; define retention and backup behavior.
7. **Output delivery:** SSE for one-way output vs WebSocket for interactive stdin.
8. **Cancellation policy:** Does execution continue after browser disconnect, or should it be cancelled after a grace period?
9. **Resource profiles:** Establish per-runtime compile/run budgets from measurements.
10. **AI conversation retention:** Session-only history vs persisted chat; default to session-only until a clear product requirement exists.
11. **AI provider:** Select provider based on output quality, structured response support, streaming, privacy terms, latency, and cost.
12. **Execution result retention:** Decide how long operational metadata and output remain retrievable without retaining source code.

---

## 23. Recommended Immediate Next Steps

Do not start by building every language or polishing the full frontend.

1. Freeze the initial language set and execution limits.
2. Write the sandbox threat model and trust boundaries.
3. Define the execution request, status, result, and event contracts.
4. Prototype one runtime in a fresh sandbox.
5. Prove timeout, memory/PID/output limits, cancellation, and cleanup.
6. Add one compiled runtime to validate the compile/run lifecycle.
7. Introduce queueing and worker recovery only after the local execution lifecycle is correct.
8. Evaluate production isolation before accepting hostile public workloads.
9. Add the AI chat as an independent capability after the compiler path is reliable.

**Guiding principle:** Build a secure and observable execution platform first. The editor and AI chat are product interfaces around that platform; neither should weaken or bypass its security boundary.


---

## 24. Repository Scaffold and Bun Commands

The initial repository scaffold is located at:

```text
/mnt/data/faizan/codeforge/
```

The product directory name `codeforge` is a working name. Rename it if a different product name is selected. The repository contains separate `frontend` and `backend` workspaces, this single canonical plan at `docs/codingCompilerPlan.md`, and a reusable project skill at `.agents/skills/codeforge/SKILL.md`.

### 24.1 Workspace commands

Run these commands from the `codeforge` root:

| Command | Purpose |
|---|---|
| `bun install` | Install all workspace dependencies and generate `bun.lock` |
| `bun run dev` | Start frontend and backend concurrently |
| `bun run dev:frontend` | Start only the frontend |
| `bun run dev:backend` | Start only the backend |
| `bun run typecheck` | Type-check both workspaces |
| `bun run build` | Build both workspaces |

### 24.2 Initial scaffold contents

**Frontend**

- React + TypeScript + Vite, executed with Bun.
- Monaco Editor with language selection and in-memory editor state.
- Axios client and TanStack React Query provider/query client.
- Feature-oriented components/hooks/services; declarative JSX and logic outside view components.
- Accessible semantic layout, keyboard navigation, visible focus, and reduced-motion support.
- Minimal editorial design direction: Fraunces + DM Sans + IBM Plex Mono; warm neutrals, evergreen and restrained clay accent; asymmetrical editor/chat composition.
- Follow all visual, React architecture, Axios, TanStack Query, DRY, accessibility, keyboard, motion, and performance rules consolidated in Appendix A.
- stdin and output panel placeholders.
- AI chat panel placeholder; code stays in chat and is copied manually by the user.
- Vite proxy from `/api/*` to the backend.
- Run and AI submit controls remain disabled until their secure APIs are implemented.

**Backend**

- Fastify application running on Bun.
- Restricted local CORS origin.
- Request body size limit and structured logging with sensitive headers redacted.
- `GET /v1/health` endpoint.
- Graceful shutdown handling.

### 24.3 Scaffold limitations

This is a starter scaffold, not a completed compiler. The execution API, Redis/BullMQ queue, worker agent, sandbox provider, language adapters, AI provider integration, and streaming endpoints still need to be implemented. Do not expose a Run endpoint that executes user source code until the sandbox and resource-enforcement requirements in this plan are implemented and tested.

No source code, snippets, projects, or chat history are persisted by the scaffold. The current sample editor content exists only in frontend memory.

### 24.4 Bun references

- [Bun runtime documentation](https://bun.com/docs/runtime) — running TypeScript and package scripts, watch mode, and workspace script execution.
- [Bun install documentation](https://bun.sh/docs/pm/cli/install) — workspace installation and lockfile generation.
- [Vite releases](https://vite.dev/releases) — supported Vite release lines.

---

# Appendix A — Full Frontend Engineering Standard

> Applies to `frontend/` in the CodeForge repository. The current frontend is a React + TypeScript + Vite single-page application. Bun is the package manager and development runtime.

#### A.1 Product and visual direction

Build a **minimal, distinctive developer workspace**. Minimalism means clear hierarchy, deliberate spacing, low visual noise, and fast access to the editor—not a generic template. Design decisions must be grounded in CodeForge's actual job: helping a developer write, run, inspect, and understand a single source file.

#### Design process

Before a substantial UI build or redesign:

1. **Read the brief and inspect the product.** Identify the primary user, core task, important information, interaction states, constraints, and what makes this product different. The editor and execution feedback are the product's defining surfaces; do not design CodeForge like a marketing site or generic analytics dashboard.
2. **Choose a coherent visual concept.** State the visual direction in one sentence. Define a compact token system: a small named color palette (typically 4–6 colors), typography roles, spacing rhythm, radii, borders, elevation, and motion principles. Choose typefaces for their actual role and readability; do not select a font pairing merely because it is fashionable.
3. **Compose the working layout first.** Sketch the hierarchy and responsive behavior before adding decorative detail. The editor must remain the dominant surface; language selection, stdin, Run state, output, and AI chat must be discoverable. Use asymmetry only when it improves hierarchy or workflow.
4. **Build, inspect, and critique.** Compare the implementation against the brief and the chosen concept. Identify generic, decorative, inaccessible, or confusing choices; revise them. When browser screenshots are available, inspect desktop and narrow/mobile layouts rather than relying only on source code.
5. **Check the whole experience.** Review loading, empty, error, running, completed, timeout, and disabled states—not just the ideal state.

#### Visual principles

- Establish a clear visual identity that fits a technical workspace. Avoid defaulting to familiar AI/SaaS tropes, template chrome, generic dashboard cards, or a landing-page hero.
- Use typography with intention: a small number of typefaces, clear roles, readable interface sizes, and restrained display styling. Keep line lengths comfortable (generally under about 80 characters for prose). Monaco owns source-code typography.
- Use a compact, coherent palette with sufficient contrast. Color should communicate hierarchy or state, not decorate every surface. Never communicate status through color alone.
- Make structural elements earn their place. Dividers, labels, panels, tabs, and metadata should clarify relationships or actions rather than imitate an editorial template.
- Use depth sparingly through surfaces, borders, texture, or shadows when they reinforce grouping and focus. Avoid decorative effects that compete with code readability.
- Avoid repetitive card grids. Use a card only when it represents a meaningful group, state, or interaction boundary.
- Do not rely on generic visual shortcuts such as purple gradients, neon glows, excessive glassmorphism, gratuitous all-caps labels, decorative eyebrow text, or an accent color on an arbitrary single word.
- Keep the compiler an application, not a marketing page. The editor, Run control, stdin, output, and chat composer must be available immediately; no animation or reveal may gate core work.

#### Motion and interaction

- Motion should explain a state change, provide feedback, or clarify spatial relationships. If it does none of these, remove it.
- Prefer `transform` and `opacity`; avoid animating layout-affecting properties.
- Keep transitions restrained. Avoid constant motion, parallax, and attention-seeking loops in the workspace.
- Respect `prefers-reduced-motion`; the interface must remain understandable and fully usable without animation.
- Do not add scroll-triggered reveals to essential controls. If a reveal is used for secondary content, prevent layout shifts and ensure content remains available when motion is reduced or JavaScript is unavailable.

#### Content and UX writing

- Treat interface copy as functional product content, not decoration. Use plain language, active voice, and concise verbs.
- Name the same action consistently across the interface. Prefer explicit labels such as **Run**, **Cancel**, **Copy code**, and **Clear output** over vague or clever wording.
- Make empty states explain the next useful action. Make errors explain what happened and, where possible, how to recover.
- Distinguish compilation errors, runtime errors, timeouts, resource-limit termination, cancellation, and infrastructure failures in both wording and presentation.
- Do not use labels, metadata, or helper text solely to create visual texture.

#### Design review checklist

- [ ] The visual concept is grounded in the compiler workflow, not a generic template.
- [ ] The editor is visually dominant and immediately discoverable.
- [ ] Language selection, stdin, Run state, output, and AI chat have clear hierarchy.
- [ ] Typography, color, spacing, and surface treatments form one coherent system.
- [ ] Every decorative element has a clear purpose; remove visual clichés and filler copy.
- [ ] Loading, empty, error, running, completed, and constrained states are designed.
- [ ] Layout works at narrow widths without hiding essential controls.
- [ ] Contrast, keyboard focus, reduced motion, and responsive reflow remain intact.

#### A.1.1 Design reference

Use the [Anthropic frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) as an additional design-review reference. Apply its high-level practices—brief-led visual direction, distinctive but coherent typography, purposeful structure, restrained motion, responsive critique, and useful interface copy—through the CodeForge-specific rules above. This is an adapted project standard, not a requirement to copy its examples, visual defaults, or implementation verbatim.

#### A.2 Frontend stack and data flow

| Concern | Standard | Responsibility |
|---|---|---|
| UI | React + TypeScript | Components and local interaction state |
| Build/dev | Vite executed with Bun | SPA development and bundling |
| Editor | Monaco | Source editing and language syntax support |
| HTTP | Axios | Centralized HTTP client, timeouts, headers, response/error handling |
| Server state | TanStack React Query | Query caching, request deduplication, retries, mutations, invalidation, cancellation |
| Icons | Lucide React | Consistent, accessible icon primitives |
| Styling | CSS design tokens and component classes | Visual consistency and responsive behavior |

#### Axios rules

- Create one configured Axios instance in `src/lib/api/httpClient.ts`.
- Put endpoint functions in feature-oriented API modules; components must not call Axios directly.
- Set an explicit timeout and use `AbortSignal` for cancellable requests where supported.
- Normalize errors centrally without leaking stack traces, tokens, request bodies, or source code.
- Keep authentication and provider secrets out of browser code. If authentication is introduced, follow the chosen secure cookie/token architecture; never hardcode credentials.
- Do not add response interceptors unless they solve a specific cross-cutting problem. Avoid hidden retries in interceptors.

#### TanStack Query rules

- Use React Query for **remote/server state**, not as a global store for editor keystrokes or transient chat composition.
- Centralize the `QueryClient` and query-key factory.
- Use `useQuery` for read operations such as health/status and `useMutation` for submissions such as execution and AI requests.
- Use query cancellation (`signal`) when supported; invalidate only the affected query keys after mutations.
- Set deliberate `staleTime`, `gcTime`, retry, and refetch policies per resource where defaults are not appropriate.
- Do not automatically retry non-idempotent execution submission unless the API supports an idempotency key. The initial mutation default is `retry: 0`.
- Avoid duplicate fetching in `useEffect`; use the query cache and query keys.
- AI streaming should use an explicit streaming transport (SSE or Fetch `ReadableStream`) and a dedicated stream state handler. Do not force an event stream through ordinary Axios JSON response handling. TanStack Query may still orchestrate the mutation/lifecycle.

#### State ownership

- Monaco owns the editor model, cursor, selections, and undo history.
- React local state owns transient UI state (selected language, stdin, open panel, composer draft).
- TanStack Query owns server state (health, execution status/results, non-streaming API responses).
- A focused reducer or small store may own live chat/stream state if the interaction complexity justifies it.
- Do not mirror the entire editor document into several stores. Do not persist source code or chat history by default.

#### A.3 Component and code architecture

Use feature-oriented modules and keep rendering components focused.

```text
frontend/src/
├── app/
│   ├── App.tsx
│   ├── Providers.tsx
│   └── queryClient.ts
├── components/
│   ├── layout/
│   └── ui/
├── features/
│   ├── compiler/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── api/
│   │   ├── config/
│   │   └── types.ts
│   └── assistant/
│       ├── components/
│       ├── hooks/
│       ├── api/
│       └── types.ts
├── lib/
│   ├── api/
│   ├── query/
│   └── utils/
├── styles/
└── main.tsx
```

The actual scaffold may add or remove folders as modules become real; do not create empty abstractions just to match a diagram.

#### Separation of concerns

- Keep JSX declarative. JSX should describe structure and bind already-prepared data/handlers, not implement business rules.
- Put orchestration and state transitions in custom hooks or feature services.
- Put API access in API modules, request/response types in feature contracts, language metadata in a single configuration source, and reusable formatting/validation in utilities.
- Keep components small enough to explain with one responsibility. Split by behavior or stable UI boundary, not by arbitrary line count.
- Avoid inline API calls, complex nested ternaries, large `.map()` transformations, validation logic, and non-trivial branching inside JSX.
- Keep language metadata (id, display label, Monaco language, filename, runtime version, starter code) in one source of truth.
- Follow DRY for genuine repeated knowledge/behavior. Do not build generic frameworks or abstractions for one trivial use case; duplication is preferable to a premature abstraction that obscures intent.
- Use strict TypeScript. Avoid `any`, unsafe type assertions, and duplicate domain types across frontend layers.
- Keep effects for synchronization with external systems. Put user-triggered actions in event handlers and derive values during render when possible.

#### A.4 Accessibility and keyboard interaction

Target **WCAG 2.2 AA** for the user-facing workflow. Prefer native HTML semantics before adding ARIA.

#### Required patterns

- Use semantic landmarks: one primary `<main>`, meaningful `<header>`, `<nav>` where navigation exists, `<section>` with headings, and `<aside>` for supporting AI chat.
- Provide a skip link to the compiler workspace.
- Every input and select must have a programmatic label. Helper and error text must be connected with `aria-describedby`.
- All interactive elements must be operable by keyboard and have a visible `:focus-visible` state.
- Do not use clickable `<div>`/`<span>` elements where `<button>`, `<a>`, `<select>`, or another native control is appropriate.
- Preserve logical tab order. Avoid positive `tabIndex` values. Use arrow-key patterns only for controls that follow the relevant ARIA interaction pattern.
- Configure Monaco accessibility support and an accessible label. Do not claim the editor is fully accessible without testing it with keyboard navigation and screen readers.
- Announce important execution state changes with a restrained `role="status"` or `aria-live="polite"` region. Do not announce every streamed stdout token/character; provide a concise completion/status announcement and let users navigate the output region.
- Do not communicate status by color alone. Pair color with text and/or an icon with an accessible name.
- Ensure text contrast, focus indicators, target sizes, zoom/reflow, and error states meet WCAG 2.2 AA expectations.
- Respect `prefers-reduced-motion`. Never require motion to understand status or complete an action.
- Dialogs/popovers must manage focus correctly, close with Escape when appropriate, and restore focus to the trigger.
- Copy-code controls need descriptive accessible names and success/failure feedback that does not rely on color alone.

#### Keyboard requirements

- Every control in the compiler and assistant must be reachable and usable without a pointer.
- Native select, button, textarea, and link keyboard behavior should be preserved.
- Monaco's built-in keyboard navigation must remain available; do not intercept editor keys globally without a documented reason.
- Any custom shortcut (for example, Run) must be documented, avoid collisions with browser/editor shortcuts, and have a pointer-accessible equivalent.
- Test at least keyboard-only operation, visible focus, screen-reader labels/status, zoom at 200%, and reduced-motion mode.

#### A.5 Performance standards: Vercel React Best Practices

Use Vercel's **70 React/Next.js performance rules across eight priority categories** as a code-review and refactoring reference: [Vercel React Best Practices](https://github.com/vercel/vercel-plugin/tree/main/skills/react-best-practices).

| Priority | Category | Impact | Prefix | CodeForge application |
|---:|---|---|---|---|
| 1 | Eliminating waterfalls | Critical | `async-` | Start independent requests in parallel; defer awaits until required; avoid sequential API dependencies |
| 2 | Bundle-size optimization | Critical | `bundle-` | Lazy-load Monaco and heavy AI/Markdown features where practical; avoid barrel imports; load optional tools only when opened |
| 3 | Server-side performance | High | `server-` | Mostly not applicable to the current Vite SPA; apply relevant principles to Fastify APIs. Revisit React Server Components and `React.cache()` only if adopting Next.js/SSR |
| 4 | Client-side data fetching | Medium-high | `client-` | Use TanStack Query for deduplication, caching, cancellation and deliberate refetch policies; avoid ad hoc fetch effects |
| 5 | Re-render optimization | Medium | `rerender-` | Keep state local; avoid broad context updates; derive state without effects; memoize only measured expensive work |
| 6 | Rendering performance | Medium | `rendering-` | Keep Monaco isolated from unrelated rerenders; animate transform/opacity; virtualize long conversation/output histories if they become large |
| 7 | JavaScript performance | Low-medium | `js-` | Use early exits and `Map`/`Set` for repeated lookups; avoid repeated expensive transformations; optimize after profiling |
| 8 | Advanced patterns | Low | `advanced-` | Use stable external subscriptions and one-time initialization only where a concrete lifecycle problem requires them |

Apply the rules by impact, not as a checklist of mandatory micro-optimizations. Measure real bottlenecks before introducing memoization or complexity. This repository uses React + Vite, not Next.js: Next-specific Server Component, RSC serialization, `next/dynamic`, `React.cache()`, and `next/font` rules must not be copied mechanically into the SPA. Use the equivalent Vite/React mechanism where relevant.

#### Specific performance rules for this product

- Load Monaco lazily or through a deferred feature boundary if bundle measurements show it dominates initial loading. Keep a stable loading placeholder with reserved dimensions to prevent layout shift.
- Avoid recreating large Monaco option objects or expensive editor configuration on every parent render; extract stable configuration where appropriate.
- Keep editor keystrokes local to the editor/feature boundary; never trigger React Query requests on every keystroke.
- Debounce only actual expensive remote/editor operations. Do not debounce core typing or introduce latency into editor input.
- Do not parse/render the full AI conversation repeatedly for every streamed token. Batch/throttle display updates and isolate the active streaming message.
- For long conversation/output histories, use virtualization only after the size warrants it; preserve screen-reader access and stable focus behavior.
- Use direct imports for icons/components where possible. Avoid importing entire utility libraries for a single helper.
- Use `Promise.all` for independent API operations; preserve sequencing only where one request genuinely depends on another.
- Treat performance budgets as measured targets. Record bundle size, initial load, interaction latency, and editor responsiveness before claiming improvements.

#### A.6 Motion and visual behavior

- Prefer `transform` and `opacity` for animation; avoid animating `width`, `height`, `top`, `left`, or other layout-affecting properties.
- Keep transitions short and meaningful; avoid parallax, constant motion, and attention-grabbing looping effects in the workspace.
- Support reduced motion and keep every workflow understandable without animation.
- Reserve scroll-triggered reveals for supporting/secondary content. The editor, Run control, stdin, output, and chat composer must be available immediately and must not depend on a scroll animation firing.

#### A.7 Frontend quality gates

Every frontend change should be reviewed for:

1. Correctness and TypeScript safety.
2. Separation of concerns and readable JSX.
3. API access through the configured Axios client and feature API modules.
4. Server-state handling through TanStack Query where appropriate.
5. Keyboard and screen-reader operability.
6. Responsive behavior and reduced-motion support.
7. Bundle/render performance, guided by the eight Vercel rule categories.
8. No accidental source-code persistence or logging.

Before a release, run type-check, production build, automated component tests, keyboard/accessibility checks, and a browser-level smoke test. Do not claim these have passed until they are executed in the Bun environment.
