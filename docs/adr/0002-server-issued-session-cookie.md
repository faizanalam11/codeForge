# Server-issued HttpOnly session cookie

**Executions** are owned by a **Session**. We issue that session as an HttpOnly cookie from the API, because a client-chosen `X-Session-ID` is not identity and `EventSource` cannot send custom headers. The Vite `/api` proxy keeps the browser on one origin so the cookie can authenticate submit, get, cancel, and event streams.

## Considered Options

- Keep the client `X-Session-ID` header and only check that it matches. Rejected: the client can mint or rotate the value, and SSE still cannot send it.
- Put a session token in the SSE query string. Rejected: URLs leak into logs and browser history.
- Scope ownership to localhost IP only. Rejected: every local client would share one identity.

## Consequences

CORS must allow credentials. Get, cancel, and events reject a **Session** that did not submit the **Execution**. The frontend stops inventing session ids in `sessionStorage`.
