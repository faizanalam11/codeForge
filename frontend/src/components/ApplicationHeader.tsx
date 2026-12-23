import { Activity, Code2, Moon, Sun } from "lucide-react";
import { useTheme } from "../features/theme/ThemeProvider";

interface ApplicationHeaderProps {
  apiStatus: "checking" | "online" | "offline";
}

const statusLabels = {
  checking: "Checking API",
  online: "API available",
  offline: "API unavailable",
} as const;

export function ApplicationHeader({ apiStatus }: ApplicationHeaderProps) {
  const { resolvedTheme, toggleTheme } = useTheme();

  return (
    <header className="topbar">
      <a className="brand-lockup" href="#main-content" aria-label="CodeForge home">
        <span className="brand-mark" aria-hidden="true">
          <Code2 size={18} strokeWidth={1.8} />
        </span>
        <span className="brand-copy">
          <span className="brand-name">CodeForge</span>
          <span className="brand-tagline">
            Think it through. <em>Then make it run.</em>
          </span>
        </span>
      </a>

      <div className="topbar-actions">
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          title={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
          aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
        >
          {resolvedTheme === "dark" ? (
            <Sun size={15} aria-hidden="true" />
          ) : (
            <Moon size={15} aria-hidden="true" />
          )}
        </button>

        <div className={`service-status ${apiStatus}`} role="status" aria-live="polite">
          <Activity size={14} aria-hidden="true" />
          <span>{statusLabels[apiStatus]}</span>
        </div>
      </div>
    </header>
  );
}
