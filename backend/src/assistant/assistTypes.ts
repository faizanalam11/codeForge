export type AssistMode = "debug" | "review" | "general";

export interface AssistHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AssistContext {
  selectedCode?: string;
  editorContent?: string;
  stdin?: string;
  compilerError?: string;
  executionOutput?: string;
}

export interface AssistPayload {
  mode: AssistMode;
  language: string;
  languageVersion: string;
  userPrompt: string;
  history?: AssistHistoryTurn[];
  context?: AssistContext;
  exitCode?: number | null;
}
