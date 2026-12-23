# CodeForge

CodeForge is a single-file online compiler with a conversational coding assistant. This glossary is the shared language for executions, sessions, isolation, and assistant transfer of code.

## Language

**Execution**:
One submitted run of a single source file in a chosen **Runtime**, from admission through a terminal result.
_Avoid_: Job, run, compile request

**Session**:
The server-issued identity that owns **Executions** started from one browser workspace.
_Avoid_: User, account, client id

**Sandbox**:
A fresh isolated environment in which untrusted submitted code is compiled and run, then destroyed.
_Avoid_: Local process, host runner, container as a synonym for any process

**Runtime**:
A server-owned language and pinned version that maps to a trusted toolchain.
_Avoid_: Compiler flags, image chosen by the client

**Copy**:
The assistant action that places generated code on the clipboard so the user can paste it.
_Avoid_: Apply, insert, replace editor

**Context**:
The optional editor, selection, stdin, or last **Execution** output a user explicitly includes with an assistant request.
_Avoid_: Automatic editor dump, silent attach
