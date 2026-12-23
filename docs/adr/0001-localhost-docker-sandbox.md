# Local Docker sandbox for the localhost prototype

CodeForge treats every submitted program as untrusted, including on a developer machine. We decided that localhost execution is acceptable only inside a fresh Docker sandbox with network denied and resource limits enforced, because `LocalProcessProvider` runs programs as host processes and is not a **Sandbox**. Docker is the local development boundary from the product plan; it is not production isolation for hostile multi-tenant workloads.

## Considered Options

- Keep `LocalProcessProvider` for trusted localhost use. Rejected: submitted code can reach the API host, including secrets on that host.
- Harden host processes with extra limits only. Rejected: the plan requires an isolated environment, not a better process wrapper.
- Jump straight to gVisor or Firecracker. Rejected for this slice: those remain production evaluations after the local Docker provider exists.

## Consequences

The API still admits **Executions**, but compilation and running happen in Docker. The control plane must not execute user source on the host. Public launch still requires a stronger isolation evaluation.
