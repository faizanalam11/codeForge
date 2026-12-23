export const queryKeys = {
  system: {
    health: ["system", "health"] as const,
  },
  executions: {
    all: ["executions"] as const,
    detail: (executionId: string) => ["executions", executionId] as const,
  },
} as const;
