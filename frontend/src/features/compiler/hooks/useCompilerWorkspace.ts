import { useCallback, useState } from "react";
import { getLanguage, type LanguageId } from "../languages";

export function useCompilerWorkspace() {
  const [language, setLanguage] = useState<LanguageId>("python");
  const [source, setSource] = useState<string>(getLanguage("python").starterCode);
  const [stdin, setStdin] = useState("");

  const changeLanguage = useCallback((nextLanguage: LanguageId) => {
    if (nextLanguage === language) return;

    const currentStarterCode = getLanguage(language).starterCode;
    const sourceWasEdited = source.trim() !== currentStarterCode.trim();

    if (sourceWasEdited) {
      const shouldDiscard = window.confirm(
        "Changing language replaces the current source with a new starter program. Continue?",
      );

      if (!shouldDiscard) return;
    }

    setLanguage(nextLanguage);
    setSource(getLanguage(nextLanguage).starterCode);
    setStdin("");
  }, [language, source]);

  return {
    language,
    source,
    stdin,
    setSource,
    setStdin,
    changeLanguage,
  };
}

export type CompilerWorkspace = ReturnType<typeof useCompilerWorkspace>;
