import Editor from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import {
  Braces,
  CheckCircle2,
  CircleDot,
  Clock,
  Loader2,
  Play,
  Square,
  Terminal,
  XCircle,
} from "lucide-react";
import { getLanguage, type LanguageId } from "../languages";
import type { ExecutionHook } from "../hooks/useExecution";
import { sanitizeOutput } from "../utils/sanitizeOutput";
import { useTheme } from "../../../features/theme/ThemeProvider";
import { LanguageSelect } from "./LanguageSelect";

interface CompilerPanelProps {
  language: LanguageId;
  source: string;
  stdin: string;
  onLanguageChange: (language: LanguageId) => void;
  onSourceChange: (source: string) => void;
  onStdinChange: (stdin: string) => void;
  executionHook: ExecutionHook;
  editorRef?: React.RefObject<editor.IStandaloneCodeEditor | null>;
  containerRef?: React.RefObject<HTMLElement | null>;
}

export function CompilerPanel({
  language,
  source,
  stdin,
  onLanguageChange,
  onSourceChange,
  onStdinChange,
  executionHook,
  editorRef,
  containerRef,
}: CompilerPanelProps) {
  const selectedLanguage = getLanguage(language);
  const { resolvedTheme } = useTheme();
  const { execution, isExecuting, canRun, hasEditorChanged, handleRun, cancel } =
    executionHook;

  const renderStatusBadge = () => {
    if (!execution) {
      return <span>Waiting for run</span>;
    }

    switch (execution.status) {
      case "QUEUED":
        return <span className="status-badge status-queued">Queued…</span>;
      case "COMPILING":
        return (
          <span className="status-badge status-running">
            <Loader2 size={11} className="spin-icon" aria-hidden="true" /> Compiling…
          </span>
        );
      case "RUNNING":
        return (
          <span className="status-badge status-running">
            <Loader2 size={11} className="spin-icon" aria-hidden="true" /> Running…
          </span>
        );
      case "COMPILATION_FAILED":
        return (
          <span className="status-badge status-error">
            <XCircle size={11} aria-hidden="true" />
            Compilation failed ({execution.result?.durationMs ?? 0}ms)
          </span>
        );
      case "SUCCEEDED":
        return (
          <span className="status-badge status-success">
            <CheckCircle2 size={11} aria-hidden="true" />
            Completed ({execution.result?.durationMs ?? 0}ms)
          </span>
        );
      case "EXITED_NON_ZERO":
        return (
          <span className="status-badge status-error">
            <XCircle size={11} aria-hidden="true" />
            Exit {execution.result?.exitCode ?? 1} ({execution.result?.durationMs ?? 0}ms)
          </span>
        );
      case "TIMED_OUT":
        return (
          <span className="status-badge status-error">
            <Clock size={11} aria-hidden="true" /> Timed out ({Math.round(selectedLanguage.timeoutMs / 1000)}s)
          </span>
        );
      case "MEMORY_LIMIT_EXCEEDED":
        return (
          <span className="status-badge status-error">
            <XCircle size={11} aria-hidden="true" /> Memory limit exceeded
          </span>
        );
      case "OUTPUT_LIMIT_EXCEEDED":
        return (
          <span className="status-badge status-error">
            <XCircle size={11} aria-hidden="true" /> Output cap exceeded (1MB)
          </span>
        );
      case "CANCELLED":
        return <span className="status-badge status-cancelled">Cancelled</span>;
      case "INFRASTRUCTURE_ERROR":
        return <span className="status-badge status-error">System error</span>;
      default:
        return <span>{execution.status}</span>;
    }
  };

  return (
    <section
      ref={containerRef as React.RefObject<HTMLElement>}
      className="compiler-panel"
      aria-labelledby="editor-heading"
    >
      <div className="panel-toolbar">
        <div className="panel-heading-group">
          <span className="section-index">01</span>
          <div>
            <h2 id="editor-heading" className="panel-title">Editor</h2>
            <p className="panel-caption">One source file · In-memory only</p>
          </div>
        </div>

        <div className="toolbar-controls">
          <LanguageSelect
            value={language}
            onChange={onLanguageChange}
            disabled={isExecuting}
          />

          {isExecuting && (
            <button
              className="cancel-button"
              type="button"
              onClick={cancel}
              title="Stop current execution"
            >
              <Square size={12} fill="currentColor" aria-hidden="true" />
              Cancel
            </button>
          )}

          <button
            className="run-button"
            type="button"
            disabled={!canRun}
            onClick={handleRun}
            title={canRun ? "Run code (⌘ ↵)" : (executionHook.runDisabledReason ?? "Run code")}
          >
            {isExecuting ? (
              <Loader2 size={14} className="spin-icon" aria-hidden="true" />
            ) : (
              <Play size={14} fill="currentColor" aria-hidden="true" />
            )}
            {isExecuting ? "Running…" : "Run code"}
            <span className="shortcut-hint" aria-hidden="true">⌘ ↵</span>
          </button>
        </div>
      </div>

      <div className="editor-meta" aria-hidden="true">
        <span><Braces size={13} /> {selectedLanguage.fileName}</span>
        <span>
          {selectedLanguage.label} · runtime {selectedLanguage.runtimeVersion}
        </span>
      </div>

      <div className="editor-frame" role="region" aria-label="Source code editor">
        <Editor
          height="100%"
          language={selectedLanguage.editorLanguage}
          theme={resolvedTheme === "dark" ? "vs-dark" : "vs"}
          value={source}
          onChange={(value) => onSourceChange(value ?? "")}
          onMount={(editorInstance) => {
            if (editorRef) {
              editorRef.current = editorInstance;
            }
          }}
          options={{
            automaticLayout: true,
            accessibilitySupport: "on",
            ariaLabel: "Source code editor. Use keyboard shortcuts for navigation and editing.",
            minimap: { enabled: false },
            fontSize: 14,
            fontFamily: "'IBM Plex Mono', 'SFMono-Regular', Consolas, monospace",
            lineNumbers: "on",
            scrollBeyondLastLine: false,
            tabSize: 4,
            wordWrap: "off",
            padding: { top: 20, bottom: 20 },
            renderLineHighlight: "gutter",
            guides: { indentation: true },
            bracketPairColorization: { enabled: true },
          }}
        />
      </div>

      <div className="input-output-grid">
        <section className="io-section" aria-labelledby="stdin-heading">
          <div className="io-heading-row">
            <h3 id="stdin-heading"><Terminal size={14} aria-hidden="true" /> Standard input</h3>
            <span>stdin</span>
          </div>
          <label className="visually-hidden" htmlFor="stdin-input">Program standard input</label>
          <textarea
            id="stdin-input"
            className="stdin-input"
            value={stdin}
            onChange={(event) => onStdinChange(event.target.value)}
            placeholder="Type input your program should read…"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </section>

        <section className="io-section output-section" aria-labelledby="output-heading">
          <div className="io-heading-row">
            <h3 id="output-heading"><CircleDot size={13} aria-hidden="true" /> Output</h3>
            {renderStatusBadge()}
          </div>

          {!execution ? (
            <div className="output-placeholder" role="status" aria-live="polite">
              <span className="output-prompt" aria-hidden="true">›</span>
              <p>Your program's output will appear here.</p>
              <small>Click Run code or press ⌘ ↵ to execute.</small>
            </div>
          ) : (
            <div className="output-console-wrapper">
              <div
                className="output-console"
                role="region"
                aria-label="Execution output"
                tabIndex={0}
              >
                {execution.stdout && (
                  <pre className="console-stdout">{sanitizeOutput(execution.stdout)}</pre>
                )}
                {execution.stderr && (
                  <pre className="console-stderr">{sanitizeOutput(execution.stderr)}</pre>
                )}
                {!execution.stdout && !execution.stderr && execution.status === "RUNNING" && (
                  <span className="console-placeholder-text">Executing code…</span>
                )}
                {!execution.stdout &&
                  !execution.stderr &&
                  execution.status === "SUCCEEDED" && (
                    <span className="console-placeholder-text">
                      [Process finished with no output]
                    </span>
                  )}
              </div>

              {hasEditorChanged && (
                <div className="output-stale-notice" role="status">
                  <span className="stale-dot" aria-hidden="true" />
                  <span>Editor modified since this execution snapshot</span>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="compiler-footer">
        <p>
          <span className="footer-led" aria-hidden="true" />
          Source stays in this browser session
        </p>

        <span className="footer-shortcut-hint">
          Press <kbd>⌘ ↵</kbd> or <kbd>Ctrl ↵</kbd> to run
        </span>
      </div>
    </section>
  );
}
