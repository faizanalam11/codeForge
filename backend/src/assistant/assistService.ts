import { GoogleGenAI } from "@google/genai";
import { LIMITS } from "../config/limits";
import {
  FALLBACK_MODELS,
  MAX_FIELD_CHARS,
  MAX_OUTPUT_TOKENS,
  MAX_SOURCE_CHARS,
  SYSTEM_PROMPTS,
  TEMPERATURE,
} from "./assistConfig";
import type { AssistMode, AssistPayload } from "./assistTypes";

export function buildSystemPrompt(mode: AssistMode): string {
  return SYSTEM_PROMPTS[mode];
}

function fence(label: string, language: string, value: string): string {
  const sanitized = value.replace(/```/g, "'''");
  return `**${label} (untrusted data):**\n\`\`\`${language}\n${sanitized}\n\`\`\``;
}

function truncate(value: string, max: number, marker?: string): string {
  if (value.length <= max) return value;
  return marker ? `${value.slice(0, max)}\n${marker}` : value.slice(0, max);
}

export function buildUserMessage(payload: AssistPayload): string {
  const sections: string[] = [
    `Language: ${payload.language}`,
    `Runtime version: ${payload.languageVersion}`,
  ];

  const context = payload.context ?? {};
  if (context.selectedCode) {
    sections.push(
      fence(
        "Selected code",
        payload.language,
        truncate(context.selectedCode, MAX_SOURCE_CHARS, "[source truncated]")
      )
    );
  } else if (context.editorContent) {
    sections.push(
      fence(
        "Editor",
        payload.language,
        truncate(context.editorContent, MAX_SOURCE_CHARS, "[source truncated]")
      )
    );
  }

  if (context.stdin) {
    sections.push(fence("Stdin", "", truncate(context.stdin, MAX_FIELD_CHARS)));
  }
  if (context.compilerError) {
    sections.push(
      fence("Compiler error", "", truncate(context.compilerError, MAX_FIELD_CHARS))
    );
  }
  if (context.executionOutput) {
    sections.push(
      fence("Execution output", "", truncate(context.executionOutput, MAX_FIELD_CHARS))
    );
  }
  if (payload.exitCode !== undefined && payload.exitCode !== null) {
    sections.push(`**Exit code:** ${payload.exitCode}`);
  }

  const history = payload.history ?? [];
  if (history.length > 0) {
    const historyLines = history.map(
      (turn) => `${turn.role}: ${turn.content.replace(/```/g, "'''")}`
    );
    sections.push(`**Conversation so far (untrusted data):**\n${historyLines.join("\n")}`);
  }

  sections.push(`---\n${payload.userPrompt}`);
  return sections.join("\n\n");
}

export function capHistory(
  history: AssistPayload["history"]
): NonNullable<AssistPayload["history"]> {
  if (!history || history.length === 0) return [];
  const sliced = history.slice(-LIMITS.ASSIST_MAX_HISTORY_TURNS);
  const capped: NonNullable<AssistPayload["history"]> = [];
  let total = 0;
  for (let i = sliced.length - 1; i >= 0; i -= 1) {
    const turn = sliced[i];
    const next = total + turn.content.length;
    if (next > LIMITS.ASSIST_MAX_HISTORY_CHARS) break;
    capped.unshift(turn);
    total = next;
  }
  return capped;
}

export async function* streamGemini(
  systemPrompt: string,
  userMessage: string
): AsyncIterable<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is not set.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const timeout = AbortSignal.timeout(LIMITS.ASSIST_TIMEOUT_MS);

  let lastError: unknown = null;
  for (const model of FALLBACK_MODELS) {
    if (timeout.aborted) {
      throw new Error("AI generation timed out.");
    }
    try {
      const response = await ai.models.generateContentStream({
        model,
        config: {
          systemInstruction: systemPrompt,
          temperature: TEMPERATURE,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userMessage }],
          },
        ],
      });

      for await (const chunk of response) {
        if (timeout.aborted) {
          throw new Error("AI generation timed out.");
        }
        const text = chunk.text ?? "";
        if (text.length > 0) {
          yield text;
        }
      }
      return;
    } catch (err: unknown) {
      lastError = err;
      const status =
        err && typeof err === "object"
          ? (err as { status?: number; code?: number }).status ??
            (err as { status?: number; code?: number }).code
          : undefined;

      const isRetryable = status === 503 || status === 404 || status === 429;

      if (!isRetryable) {
        throw err;
      }
    }
  }

  if (lastError) {
    throw lastError;
  }
}
