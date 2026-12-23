# CodeForge (working name)

An AI-assisted online multi-language compiler. The product has a single-file compiler UI, a separate AI chat assistant, and a Docker-backed local execution path.

> The name `CodeForge` is a working name and can be changed before launch.

This repository is a **localhost-only prototype**. Submitted programs run in a fresh Docker sandbox on the developer machine. Docker is a development isolation boundary, not a production hostile multi-tenant sandbox. Do not expose the API beyond localhost.

The canonical product contract remains [`docs/codingCompilerPlan.md`](docs/codingCompilerPlan.md). Domain language is in [`GLOSSARY.md`](GLOSSARY.md).

## Repository layout

```text
codeforge/
├── frontend/   # React + TypeScript + Monaco, run with Bun
├── backend/    # Fastify API, run with Bun
├── docs/       # Product and engineering plan, plus ADRs
├── GLOSSARY.md
└── package.json
```

## Requirements

- Bun 1.4.5 or a compatible newer stable Bun release.
- Docker Engine or Docker Desktop, running locally.
- Host access to pull the pinned sandbox images on first run:
  - `python:3.12-slim-bookworm`
  - `node:22-bookworm-slim`
  - `gcc:14-bookworm`
  - `golang:1.23-bookworm`

Bun is the package manager and application runtime for the frontend tooling and backend API. It is **not** the sandbox for submitted user programs.

## Install dependencies

From this directory:

```bash
bun install
```

## Run frontend and backend together

From this directory:

```bash
bun run dev
```

This starts both workspace development servers concurrently:

- Frontend: <http://localhost:5173>
- Backend health endpoint: <http://localhost:3001/v1/health>

## Run separately

Terminal 1:

```bash
bun run dev:backend
```

Terminal 2:

```bash
bun run dev:frontend
```

## Build and type-check

```bash
bun run typecheck
bun run build
```

## Tests

```bash
bun test frontend/src/features/assistant/__tests__/assist.test.ts
bun test backend/src/__tests__/
```

Backend execution tests require Docker and the pinned images.

## Current prototype status

Implemented:

- Monaco editor, language selector with pinned runtime versions, stdin, Run, Cancel, and streamed output.
- Asynchronous execution API with session cookies, SSE, idempotency, and owner-scoped get/cancel/events.
- Local Docker sandbox for Python 3.12, JavaScript 22, C++17, and Go 1.23, with network denied and memory/PID/disk/time/output limits.
- Distinct compilation failures (`COMPILATION_FAILED`) versus runtime exits.
- AI chat with copyable code blocks, default-off context toggles, and in-memory conversation turns.
- Compiler Run remains available when the AI provider is not configured.

Still outstanding against the plan:

- Queue, worker, and Redis scheduling.
- Production isolation evaluation (gVisor/Firecracker).
- Java and additional runtime versions.
- Hostile multi-tenant public hosting.
- No source-code persistence, snippets, projects, or chat-history persistence.

See [`docs/codingCompilerPlan.md`](docs/codingCompilerPlan.md) for the full engineering plan.
