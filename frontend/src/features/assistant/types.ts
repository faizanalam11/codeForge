export type AssistMode = "debug" | "review" | "general";

export interface AssistantMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  isStreaming: boolean;
}

export interface AssistContextSelection {
  selection: boolean;
  editor: boolean;
  stdin: boolean;
  output: boolean;
}

export interface AssistPayload {
  mode: AssistMode;
  language: string;
  languageVersion: string;
  userPrompt: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  context?: {
    selectedCode?: string;
    editorContent?: string;
    stdin?: string;
    compilerError?: string;
    executionOutput?: string;
  };
  exitCode?: number | null;
}

export const DEFAULT_CONTEXT_SELECTION: AssistContextSelection = {
  selection: false,
  editor: false,
  stdin: false,
  output: false,
};
