import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";
import type { AssistantMessageItem } from "../types";
import { AssistantSkeleton } from "./AssistantSkeleton";

export const CODE_BLOCK_RE = /```(\w*)\r?\n([\s\S]*?)```/g;

export function extractCodeBlocks(content: string): string[] {
  const blocks: string[] = [];
  const regex = new RegExp(CODE_BLOCK_RE);
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    blocks.push(match[2]);
  }
  return blocks;
}

export interface TextSegment {
  type: "text";
  content: string;
}

export interface CodeSegment {
  type: "code";
  language: string;
  content: string;
  index: number;
}

export type MessageSegment = TextSegment | CodeSegment;

export function parseMessageSegments(
  content: string,
  isStreaming = false
): MessageSegment[] {
  if (!content) return [];

  const segments: MessageSegment[] = [];
  const regex = /```(\w*)\r?\n([\s\S]*?)(?:```|$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let codeBlockIndex = 0;

  while ((match = regex.exec(content)) !== null) {
    const matchedFull = match[0];
    const isClosed = matchedFull.endsWith("```");

    if (!isClosed && !isStreaming) {
      break;
    }

    if (match.index > lastIndex) {
      const textBefore = content.slice(lastIndex, match.index);
      if (textBefore.length > 0) {
        segments.push({ type: "text", content: textBefore });
      }
    }

    const language = match[1] || "";
    const code = match[2];
    segments.push({
      type: "code",
      language,
      content: code,
      index: codeBlockIndex++,
    });

    lastIndex = match.index + matchedFull.length;

    if (!isClosed) {
      break;
    }
  }

  if (lastIndex < content.length) {
    const trailingText = content.slice(lastIndex);
    if (trailingText.length > 0) {
      segments.push({ type: "text", content: trailingText });
    }
  }

  return segments;
}

export interface AssistantMessageProps {
  message: AssistantMessageItem;
  onCopy: (code: string) => void;
}

export function AssistantMessage({ message, onCopy }: AssistantMessageProps) {
  if (message.role === "user") {
    return <div className="message-user">{message.content}</div>;
  }

  // When assistant message is streaming and has not received any token content yet:
  if (message.isStreaming && !message.content) {
    return (
      <div className="message-assistant message-assistant-thinking">
        <AssistantSkeleton />
      </div>
    );
  }

  const segments = useMemo(
    () => parseMessageSegments(message.content, message.isStreaming),
    [message.content, message.isStreaming]
  );

  return (
    <div className="message-assistant">
      {segments.map((segment, index) => {
        if (segment.type === "code") {
          return (
            <div key={`code-${segment.index}`} className="code-block-card">
              <div className="code-block-header">
                <span className="code-block-lang">
                  {segment.language || "code"}
                </span>
                <button
                  type="button"
                  className="copy-code-btn"
                  onClick={() => onCopy(segment.content)}
                  aria-label={`Copy ${segment.language || "code"} snippet to clipboard`}
                  title="Copy this snippet to the clipboard"
                >
                  Copy code
                </button>
              </div>
              <pre className="code-block-pre">
                <code>{segment.content}</code>
              </pre>
            </div>
          );
        }

        const rawHtml = marked.parse(segment.content) as string;
        const sanitizedHtml = DOMPurify.sanitize(rawHtml);

        return (
          <div
            key={`text-${index}`}
            className="assistant-prose"
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        );
      })}

      {message.isStreaming && (
        <span className="streaming-cursor" aria-hidden="true">
          ▌
        </span>
      )}
    </div>
  );
}
