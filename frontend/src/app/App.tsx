import { useEffect, useRef, useState } from "react";
import type { editor } from "monaco-editor";
import { ApplicationHeader } from "../components/ApplicationHeader";
import { AssistantPanel } from "../features/assistant/components/AssistantPanel";
import { CompilerPanel } from "../features/compiler/components/CompilerPanel";
import { useBackendHealth } from "../features/compiler/hooks/useBackendHealth";
import { useCompilerWorkspace } from "../features/compiler/hooks/useCompilerWorkspace";
import { useExecution } from "../features/compiler/hooks/useExecution";

export default function App() {
  const workspace = useCompilerWorkspace();
  const healthQuery = useBackendHealth();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const compilerContainerRef = useRef<HTMLElement | null>(null);
  const [compilerHeight, setCompilerHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = compilerContainerRef.current;
    if (!el) return;

    const updateHeight = () => {
      // Synchronize height on desktop screens (width > 850px)
      if (window.innerWidth > 850) {
        setCompilerHeight(el.offsetHeight);
      } else {
        setCompilerHeight(null);
      }
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    window.addEventListener("resize", updateHeight);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateHeight);
    };
  }, []);

  const apiStatus = healthQuery.isPending
    ? "checking"
    : healthQuery.isSuccess
      ? "online"
      : "offline";

  const executionHook = useExecution(workspace, apiStatus);

  return (
    <div className="app-shell">
      <ApplicationHeader apiStatus={apiStatus} />

      <main id="main-content" className="main-content">
        <div className="workspace-grid">
          <CompilerPanel
            language={workspace.language}
            source={workspace.source}
            stdin={workspace.stdin}
            onLanguageChange={workspace.changeLanguage}
            onSourceChange={workspace.setSource}
            onStdinChange={workspace.setStdin}
            executionHook={executionHook}
            editorRef={editorRef}
            containerRef={compilerContainerRef}
          />
          <AssistantPanel
            execution={executionHook.execution}
            workspace={{
              language: workspace.language,
              source: workspace.source,
              stdin: workspace.stdin,
            }}
            editorRef={editorRef}
            maxHeight={compilerHeight}
          />
        </div>

        <footer className="page-footer">
          <span>CODEFORGE <span aria-hidden="true">·</span> BUILT FOR CLEAR THINKING</span>
          <span>NO SNIPPET LIBRARY <span aria-hidden="true">·</span> NO PERSISTENT PROJECTS</span>
        </footer>
      </main>
    </div>
  );
}
