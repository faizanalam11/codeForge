import { Sparkles } from "lucide-react";

export function AssistantSkeleton() {
  return (
    <div
      className="assistant-skeleton"
      role="status"
      aria-label="Thinking partner is formulating a response"
      aria-busy="true"
    >
      <div className="skeleton-header">
        <Sparkles size={13} className="skeleton-icon" aria-hidden="true" />
        <span className="skeleton-label">Thinking</span>
        <span className="skeleton-dots" aria-hidden="true">
          <span className="skeleton-dot" />
          <span className="skeleton-dot" />
          <span className="skeleton-dot" />
        </span>
      </div>
      <div className="skeleton-body" aria-hidden="true">
        <div className="skeleton-line skeleton-line-lg" />
        <div className="skeleton-line skeleton-line-md" />
        <div className="skeleton-line skeleton-line-sm" />
      </div>
    </div>
  );
}
