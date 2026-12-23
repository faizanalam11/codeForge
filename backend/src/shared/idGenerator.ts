import { randomBytes } from "crypto";

export function generateExecutionId(): string {
  // e.g. exec_7f9a2b1c4d5e
  return `exec_${randomBytes(6).toString("hex")}`;
}
