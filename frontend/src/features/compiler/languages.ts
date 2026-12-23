export const languages = [
  {
    id: "python",
    label: "Python 3.12",
    runtimeVersion: "3.12",
    editorLanguage: "python",
    fileName: "main.py",
    timeoutMs: 10_000,
    starterCode: `def main():\n    print("Hello, world!")\n\nif __name__ == "__main__":\n    main()\n`,
  },
  {
    id: "javascript",
    label: "JavaScript 22",
    runtimeVersion: "22",
    editorLanguage: "javascript",
    fileName: "main.js",
    timeoutMs: 10_000,
    starterCode: `function main() {\n  console.log("Hello, world!");\n}\n\nmain();\n`,
  },
  {
    id: "cpp",
    label: "C++17 (GCC)",
    runtimeVersion: "17",
    editorLanguage: "cpp",
    fileName: "main.cpp",
    timeoutMs: 10_000,
    starterCode: `#include <iostream>\n\nint main() {\n    std::cout << "Hello, world!" << std::endl;\n    return 0;\n}\n`,
  },
  {
    id: "go",
    label: "Go 1.23",
    runtimeVersion: "1.23",
    editorLanguage: "go",
    fileName: "main.go",
    timeoutMs: 10_000,
    starterCode: `package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("Hello, world!")\n}\n`,
  },
] as const;

export type LanguageId = (typeof languages)[number]["id"];

export function getLanguage(languageId: LanguageId) {
  const language = languages.find((item) => item.id === languageId);

  if (!language) {
    throw new Error(`Unsupported language: ${languageId}`);
  }

  return language;
}
