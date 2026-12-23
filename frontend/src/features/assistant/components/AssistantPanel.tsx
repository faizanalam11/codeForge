import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bot, Code2, Lightbulb, MessageCircle, Sparkles } from "lucide-react";
import type { editor } from "monaco-editor";
import type { ExecutionState } from "../../compiler/types";
import { useAssistant } from "../hooks/useAssistant";
import { AssistantMessage } from "./AssistantMessage";
import type { AssistContextSelection } from "../types";

const promptIdeas = [
  {
    icon: Code2,
    title: "Build an implementation",
    description: "Turn an idea into a clean starting point.",
  },
  {
    icon: Lightbulb,
    title: "Find the hidden edge cases",
    description: "Pressure-test logic before you hit Run.",
  },
  {
    icon: MessageCircle,
    title: "Explain a compiler error",
    description: "Understand the cause, not just the fix.",
  },
];

const contextOptions: Array<{
  key: keyof AssistContextSelection;
  label: string;
}> = [
  { key: "selection", label: "Selected code" },
  { key: "editor", label: "Full editor" },
  { key: "stdin", label: "Stdin" },
  { key: "output", label: "Last run output" },
];

export interface AssistantPanelProps {
  execution: ExecutionState | null;
  workspace: { language: string; source: string; stdin: string };
  editorRef: React.RefObject<editor.IStandaloneCodeEditor | null>;
  maxHeight?: number | null;
}

export function AssistantPanel({
  execution,
  workspace,
  editorRef,
  maxHeight,
}: AssistantPanelProps) {
  const {
    messages,
    isStreaming,
    error,
    mode,
    contextSelection,
    setContextFlag,
    copyFeedback,
    sendPrompt,
    copyCodeBlock,
    clearMessages,
  } = useAssistant(execution, editorRef);

  const [composerText, setComposerText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  const handleSubmit = (event?: React.FormEvent) => {
    if (event) {
      event.preventDefault();
    }
    const trimmed = composerText.trim();
    if (!trimmed || isStreaming) return;
    setComposerText("");
    void sendPrompt(trimmed, workspace);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      handleSubmit();
    }
  };

  const renderModePill = () => {
    if (!execution) return null;
    switch (mode) {
      case "debug":
        return <span className="mode-pill mode-debug">● Debug Partner</span>;
      case "review":
        return <span className="mode-pill mode-review">● Code Reviewer</span>;
      case "general":
        return <span className="mode-pill mode-general">● General</span>;
      default:
        return null;
    }
  };

  return (
    <aside
      className="assistant-panel"
      aria-labelledby="assistant-heading"
      style={
        maxHeight
          ? { height: `${maxHeight}px`, maxHeight: `${maxHeight}px` }
          : undefined
      }
    >
      <div className="assistant-header">
        <div className="assistant-heading-group">
          <span className="assistant-mark" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <div>
            <h2 id="assistant-heading" className="panel-title">
              Thinking partner
            </h2>
            <p className="panel-caption">AI assistant · Separate from execution</p>
          </div>
        </div>

        <div className="assistant-header-controls">
          {renderModePill()}
          {messages.length > 0 && (
            <button
              type="button"
              className="assistant-clear-btn"
              onClick={clearMessages}
              title="Clear conversation"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className={messages.length === 0 ? "assistant-content" : "assistant-content messages-list"}>
        {messages.length === 0 ? (
          <>
            <div className="assistant-intro">
              <span className="intro-kicker">
                <Bot size={13} aria-hidden="true" /> Thinking partner
              </span>
              <h3>
                Make the next<br />
                <em>good decision.</em>
              </h3>
              <p>
                Write a single file, test your thinking, and ask for a second
                opinion when you need one.
              </p>
            </div>

            <div className="prompt-ideas" aria-label="Example assistant prompts">
              {promptIdeas.map(({ icon: Icon, title, description }, index) => (
                <div
                  className="prompt-idea"
                  key={title}
                  role="button"
                  tabIndex={0}
                  onClick={() => setComposerText(title)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setComposerText(title);
                    }
                  }}
                >
                  <span className="prompt-idea-icon">
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <span className="prompt-idea-index">0{index + 1}</span>
                    <h4>{title}</h4>
                    <p>{description}</p>
                  </div>
                  <ArrowUpRight
                    className="prompt-idea-arrow"
                    size={15}
                    aria-hidden="true"
                  />
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            {messages.map((m) => (
              <AssistantMessage
                key={m.id}
                message={m}
                onCopy={(code) => {
                  void copyCodeBlock(code);
                }}
              />
            ))}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {error && <div className="assistant-error" role="alert">⚠ {error}</div>}
      {copyFeedback && (
        <div className="assistant-copy-feedback" role="status">
          {copyFeedback}
        </div>
      )}

      <form
        className="assistant-composer"
        aria-label="AI assistant message composer"
        onSubmit={handleSubmit}
      >
        <fieldset className="context-toggles">
          <legend>Include context</legend>
          {contextOptions.map((option) => (
            <label key={option.key} className="context-toggle">
              <input
                type="checkbox"
                checked={contextSelection[option.key]}
                onChange={(event) => setContextFlag(option.key, event.target.checked)}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        <label className="visually-hidden" htmlFor="assistant-message">
          Message the AI assistant
        </label>
        <textarea
          id="assistant-message"
          value={composerText}
          onChange={(event) => setComposerText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything about your code…"
          rows={3}
        />
        <div className="composer-bottom">
          <span>Context is sent only when a box above is checked.</span>
          <button
            type="submit"
            disabled={composerText.trim() === "" || isStreaming}
            aria-label="Send message"
            title={isStreaming ? "Thinking…" : "Send message"}
          >
            <ArrowUpRight size={17} aria-hidden="true" />
          </button>
        </div>
      </form>
    </aside>
  );
}
