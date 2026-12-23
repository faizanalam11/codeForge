import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { cancelExecution, submitExecution } from "../../../lib/api/executionApi";
import { getErrorMessage } from "../../../lib/api/httpClient";
import { getLanguage } from "../languages";
import type { CompilerWorkspace } from "./useCompilerWorkspace";
import {
  isTerminalStatus,
  type ExecutionEvent,
  type ExecutionState,
  type SubmissionSnapshot,
} from "../types";

function computeHash(language: string, source: string, stdin = ""): string {
  let hash = 0;
  const str = `${language}\0${source}\0${stdin}`;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return String(hash);
}

function isAssistantTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest(".assistant-panel"));
}

export function useExecution(
  workspace: CompilerWorkspace,
  apiStatus: "checking" | "online" | "offline"
) {
  const [execution, setExecution] = useState<ExecutionState | null>(null);

  const pendingKeyRef = useRef<string | null>(null);
  const lastSubmittedHashRef = useRef<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const currentHash = computeHash(workspace.language, workspace.source, workspace.stdin);

  const hasEditorChanged =
    lastSubmittedHashRef.current !== null &&
    currentHash !== lastSubmittedHashRef.current;

  const isExecuting = Boolean(execution && !isTerminalStatus(execution.status));

  const submitMutation = useMutation({
    mutationFn: (variables: {
      idempotencyKey: string;
      language: string;
      runtimeVersion: string;
      source: string;
      stdin?: string;
    }) => submitExecution(variables),
    retry: false,
    onSuccess: (data, variables) => {
      pendingKeyRef.current = null;
      lastSubmittedHashRef.current = currentHash;

      const snapshot: SubmissionSnapshot = {
        idempotencyKey: variables.idempotencyKey,
        language: variables.language,
        runtimeVersion: variables.runtimeVersion,
        source: variables.source,
        stdin: variables.stdin ?? "",
        submittedAt: Date.now(),
      };

      setExecution({
        executionId: data.executionId,
        status: data.status === "QUEUED" ? "QUEUED" : data.status,
        snapshot,
        stdout: "",
        stderr: "",
        result: null,
      });
    },
    onError: (error) => {
      const message = getErrorMessage(error);
      setExecution({
        executionId: `err_${Date.now()}`,
        status: "INFRASTRUCTURE_ERROR",
        snapshot: {
          idempotencyKey: pendingKeyRef.current ?? "",
          language: workspace.language,
          runtimeVersion: getLanguage(workspace.language).runtimeVersion,
          source: workspace.source,
          stdin: workspace.stdin,
          submittedAt: Date.now(),
        },
        stdout: "",
        stderr: message,
        result: {
          exitCode: 1,
          signal: null,
          stdout: "",
          stderr: message,
          durationMs: 0,
          outputTruncated: false,
        },
      });
    },
  });

  const cancel = useCallback(async () => {
    if (!execution || isTerminalStatus(execution.status)) return;

    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    try {
      await cancelExecution(execution.executionId);
    } catch {
      // 409 Conflict means it already finished, safe to ignore
    }

    setExecution((prev) =>
      prev
        ? {
            ...prev,
            status: "CANCELLED",
            result: prev.result ?? {
              exitCode: null,
              signal: "SIGKILL",
              stdout: prev.stdout,
              stderr: prev.stderr ? `${prev.stderr}\n[Cancelled by user]` : "[Cancelled by user]",
              durationMs: 0,
              outputTruncated: false,
            },
          }
        : null
    );
  }, [execution]);

  const handleRun = useCallback(async () => {
    if (workspace.source.trim().length === 0) return;
    if (apiStatus !== "online") return;
    if (submitMutation.isPending) return;
    if (execution && !isTerminalStatus(execution.status)) return;

    const languageDef = getLanguage(workspace.language);

    if (!pendingKeyRef.current) {
      pendingKeyRef.current = crypto.randomUUID();
    }

    submitMutation.mutate({
      idempotencyKey: pendingKeyRef.current,
      language: workspace.language,
      runtimeVersion: languageDef.runtimeVersion,
      source: workspace.source,
      stdin: workspace.stdin,
    });
  }, [workspace, apiStatus, submitMutation, execution]);

  const activeExecutionId = execution?.executionId;
  const isTerminal = execution ? isTerminalStatus(execution.status) : true;

  useEffect(() => {
    if (!activeExecutionId || isTerminal) {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }

    const sseUrl = `/api/v1/executions/${activeExecutionId}/events`;
    const es = new EventSource(sseUrl, { withCredentials: true });
    eventSourceRef.current = es;

    const closeStream = () => {
      es.close();
      if (eventSourceRef.current === es) {
        eventSourceRef.current = null;
      }
    };

    es.onerror = () => {
      closeStream();
    };

    const handleEvent = (eventData: ExecutionEvent) => {
      if (eventData.type === "STATUS") {
        setExecution((prev) => (prev ? { ...prev, status: eventData.status } : null));
        if (isTerminalStatus(eventData.status)) {
          closeStream();
        }
      } else if (eventData.type === "STDOUT") {
        setExecution((prev) =>
          prev ? { ...prev, stdout: prev.stdout + eventData.data } : null
        );
      } else if (eventData.type === "STDERR") {
        setExecution((prev) =>
          prev ? { ...prev, stderr: prev.stderr + eventData.data } : null
        );
      } else if (eventData.type === "COMPLETED") {
        setExecution((prev) =>
          prev
            ? {
                ...prev,
                status: eventData.status,
                result: {
                  exitCode: eventData.exitCode,
                  signal: null,
                  stdout: prev.stdout,
                  stderr: prev.stderr,
                  durationMs: eventData.durationMs,
                  outputTruncated: eventData.outputTruncated,
                },
              }
            : null
        );
        closeStream();
      } else if (eventData.type === "SNAPSHOT") {
        setExecution((prev) =>
          prev
            ? {
                ...prev,
                status: eventData.status,
                stdout: eventData.result?.stdout ?? prev.stdout,
                stderr: eventData.result?.stderr ?? prev.stderr,
                result: eventData.result ?? prev.result,
              }
            : null
        );
        if (isTerminalStatus(eventData.status)) {
          closeStream();
        }
      }
    };

    es.addEventListener("STATUS", (e) => {
      try { handleEvent(JSON.parse(e.data)); } catch { /* ignore */ }
    });
    es.addEventListener("STDOUT", (e) => {
      try { handleEvent(JSON.parse(e.data)); } catch { /* ignore */ }
    });
    es.addEventListener("STDERR", (e) => {
      try { handleEvent(JSON.parse(e.data)); } catch { /* ignore */ }
    });
    es.addEventListener("COMPLETED", (e) => {
      try { handleEvent(JSON.parse(e.data)); } catch { /* ignore */ }
    });
    es.addEventListener("SNAPSHOT", (e) => {
      try { handleEvent(JSON.parse(e.data)); } catch { /* ignore */ }
    });

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [activeExecutionId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        if (isAssistantTarget(event.target)) return;
        event.preventDefault();
        void handleRun();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRun]);

  const canRun =
    workspace.source.trim().length > 0 &&
    apiStatus === "online" &&
    !submitMutation.isPending &&
    !isExecuting;

  const runDisabledReason =
    workspace.source.trim().length === 0
      ? "Write some code first"
      : apiStatus !== "online"
        ? "Backend service is offline"
        : submitMutation.isPending || isExecuting
          ? "An execution is already running"
          : undefined;

  return {
    execution,
    isExecuting,
    canRun,
    runDisabledReason,
    hasEditorChanged,
    handleRun,
    cancel,
    submitMutation,
  };
}

export type ExecutionHook = ReturnType<typeof useExecution>;
