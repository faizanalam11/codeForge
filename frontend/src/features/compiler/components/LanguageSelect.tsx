import { useState, useRef, useEffect, useCallback } from "react";
import { Check, ChevronDown } from "lucide-react";
import { languages, type LanguageId, getLanguage } from "../languages";

interface LanguageSelectProps {
  value: LanguageId;
  onChange: (languageId: LanguageId) => void;
  disabled?: boolean;
}

export function LanguageSelect({ value, onChange, disabled }: LanguageSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const selectedLanguage = getLanguage(value);

  const handleToggle = useCallback(() => {
    if (!disabled) {
      setIsOpen((prev) => !prev);
    }
  }, [disabled]);

  const handleSelect = useCallback(
    (languageId: LanguageId) => {
      onChange(languageId);
      setIsOpen(false);
      triggerRef.current?.focus();
    },
    [onChange]
  );

  // Close on outside click or Escape key
  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="language-select-container" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`language-select-trigger ${isOpen ? "open" : ""}`}
        onClick={handleToggle}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Select programming language"
        disabled={disabled}
      >
        <span className="language-select-label">{selectedLanguage.label}</span>
        <ChevronDown
          size={13}
          className={`language-chevron ${isOpen ? "rotated" : ""}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          className="language-dropdown-menu"
          role="listbox"
          aria-label="Programming languages"
        >
          {languages.map((item) => {
            const isSelected = item.id === value;

            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`language-dropdown-item ${isSelected ? "selected" : ""}`}
                onClick={() => handleSelect(item.id)}
              >
                <div className="language-item-content">
                  <span className="language-item-name">{item.label}</span>
                </div>
                {isSelected && (
                  <Check size={13} className="language-check-icon" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
