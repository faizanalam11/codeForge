import { useCallback, useRef, useState } from "react";
import type { editor } from "monaco-editor";
import { getLanguage, type LanguageId } from "../../compiler/languages";
import type { ExecutionState } from "../../compiler/types";
import type {
  AssistContextSelection,
  AssistMode,
  AssistantMessageItem,
  AssistPayload,
} from "../types";
import { DEFAULT_CONTEXT_SELECTION } from "../types";

export function detectMode(execution: ExecutionState | null): AssistMode {
  if (!execution) return "general";
  switch (execution.status) {
    case "COMPILATION_FAILED":
    case "EXITED_NON_ZERO":
    case "TIMED_OUT":
    case "MEMORY_LIMIT_EXCEEDED":
    case "OUTPUT_LIMIT_EXCEEDED":
      return "debug";
    case "SUCCEEDED":
      return "review";
    default:
      return "general";
  }
}

function selectedEditorText(
  editorRef: React.RefObject<editor.IStandaloneCodeEditor | null>
): string {
  const instance = editorRef.current;
  const model = instance?.getModel();
  const selection = instance?.getSelection();
  if (!instance || !model || !selection || selection.isEmpty()) {
    return "";
  }
  return model.getValueInRange(selection);
}

export function buildAssistPayload(input: {
  userPrompt: string;
  language: string;
  source: string;
  stdin: string;
  execution: ExecutionState | null;
  selectedCode: string;
  contextSelection: AssistContextSelection;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): AssistPayload {
  const language = getLanguage(input.language as LanguageId);
  const context: NonNullable<AssistPayload["context"]> = {};

  if (input.contextSelection.selection && input.selectedCode.trim().length > 0) {
    context.selectedCode = input.selectedCode;
  } else if (input.contextSelection.editor) {
    context.editorContent = input.source;
  }

  if (input.contextSelection.stdin && input.stdin.length > 0) {
    context.stdin = input.stdin;
  }

  if (input.contextSelection.output && input.execution) {
    const output = [input.execution.stdout, input.execution.stderr]
      .filter((part) => part.length > 0)
      .join("\n");
    if (input.execution.status === "COMPILATION_FAILED") {
      context.compilerError = input.execution.stderr;
    } else if (output.length > 0) {
      context.executionOutput = output;
    }
  }

  return {
    mode: detectMode(input.execution),
    language: language.id,
    languageVersion: language.runtimeVersion,
    userPrompt: input.userPrompt,
    history: input.history,
    context: Object.keys(context).length > 0 ? context : undefined,
    exitCode: input.contextSelection.output
      ? (input.execution?.result?.exitCode ?? null)
      : undefined,
  };
}

export interface UseAssistantReturn {
  messages: AssistantMessageItem[];
  isStreaming: boolean;
  error: string | null;
  mode: AssistMode;
  contextSelection: AssistContextSelection;
  setContextFlag: (key: keyof AssistContextSelection, value: boolean) => void;
  copyFeedback: string | null;
  sendPrompt: (
    userPrompt: string,
    workspace: { language: string; source: string; stdin: string }
  ) => Promise<void>;
  copyCodeBlock: (code: string) => Promise<void>;
  clearMessages: () => void;
}

export function useAssistant(
  execution: ExecutionState | null,
  editorRef: React.RefObject<editor.IStandaloneCodeEditor | null>
): UseAssistantReturn {
  const [messages, setMessages] = useState<AssistantMessageItem[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [contextSelection, setContextSelection] = useState<AssistContextSelection>(
    DEFAULT_CONTEXT_SELECTION
  );
  const abortControllerRef = useRef<AbortController | null>(null);

  const setContextFlag = useCallback(
    (key: keyof AssistContextSelection, value: boolean) => {
      setContextSelection((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const sendPrompt = useCallback(
    async (
      userPrompt: string,
      workspace: { language: string; source: string; stdin: string }
    ) => {
      const trimmedPrompt = userPrompt.trim();
      if (!trimmedPrompt) return;

      abortControllerRef.current?.abort();
      setError(null);

      const history = messages
        .filter((message) => !message.isStreaming && message.content.trim().length > 0)
        .map((message) => ({ role: message.role, content: message.content }));

      const payload = buildAssistPayload({
        userPrompt: trimmedPrompt,
        language: workspace.language,
        source: workspace.source,
        stdin: workspace.stdin,
        execution,
        selectedCode: selectedEditorText(editorRef),
        contextSelection,
        history,
      });

      const userMessage: AssistantMessageItem = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmedPrompt,
        isStreaming: false,
      };

      const assistantMessageId = crypto.randomUUID();
      const assistantPlaceholder: AssistantMessageItem = {
        id: assistantMessageId,
        role: "assistant",
        content: "",
        isStreaming: true,
      };

      setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const response = await fetch("/api/v1/assist", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CodeForge-Request": "1",
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!response.ok) {
          let errorMessage = `Request failed: ${response.status} ${response.statusText}`;
          try {
            const errorBody: unknown = await response.json();
            if (
              errorBody &&
              typeof errorBody === "object" &&
              "message" in errorBody &&
              typeof (errorBody as { message: unknown }).message === "string"
            ) {
              errorMessage = (errorBody as { message: string }).message;
            }
          } catch {
            // response was not JSON
          }
          setMessages((prev) => prev.filter((m) => m.id !== assistantMessageId));
          setError(errorMessage);
          setIsStreaming(false);
          return;
        }

        if (!response.body) {
          setMessages((prev) => prev.filter((m) => m.id !== assistantMessageId));
          throw new Error("No response body received from server");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const lines = frame.split("\n");
            const eventLine = lines.find((l) => l.startsWith("event: "));
            const dataLine = lines.find((l) => l.startsWith("data: "));
            if (!eventLine || !dataLine) continue;

            const eventType = eventLine.slice(7).trim();
            const rawData = dataLine.slice(6).trim();

            if (eventType === "token") {
              try {
                const parsed: unknown = JSON.parse(rawData);
                if (
                  parsed &&
                  typeof parsed === "object" &&
                  "text" in parsed &&
                  typeof (parsed as { text: unknown }).text === "string"
                ) {
                  const tokenText = (parsed as { text: string }).text;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantMessageId
                        ? { ...m, content: m.content + tokenText }
                        : m
                    )
                  );
                }
              } catch {
                // Ignore malformed token JSON
              }
            } else if (eventType === "done") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, isStreaming: false }
                    : m
                )
              );
            } else if (eventType === "error") {
              try {
                const parsed: unknown = JSON.parse(rawData);
                if (
                  parsed &&
                  typeof parsed === "object" &&
                  "message" in parsed &&
                  typeof (parsed as { message: unknown }).message === "string"
                ) {
                  setError((parsed as { message: string }).message);
                } else {
                  setError(rawData || "An error occurred");
                }
              } catch {
                setError(rawData || "An error occurred");
              }
              setMessages((prev) =>
                prev.filter(
                  (m) => !(m.id === assistantMessageId && m.content === "")
                )
              );
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessageId ? { ...m, isStreaming: false } : m
          )
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setMessages((prev) =>
          prev.filter(
            (m) => !(m.id === assistantMessageId && m.content === "")
          )
        );
        const message =
          err instanceof Error ? err.message : "Failed to connect to assistant";
        setError(message);
      } finally {
        if (abortControllerRef.current === controller) {
          setIsStreaming(false);
        }
      }
    },
    [execution, editorRef, contextSelection, messages]
  );

  const copyCodeBlock = useCallback(async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopyFeedback("Copied to clipboard");
    } catch {
      setCopyFeedback("Could not copy code");
    }
    window.setTimeout(() => setCopyFeedback(null), 2000);
  }, []);

  const clearMessages = useCallback(() => {
    abortControllerRef.current?.abort();
    setMessages([]);
    setError(null);
    setIsStreaming(false);
  }, []);

  return {
    messages,
    isStreaming,
    error,
    mode: detectMode(execution),
    contextSelection,
    setContextFlag,
    copyFeedback,
    sendPrompt,
    copyCodeBlock,
    clearMessages,
  };
}
