import { LIMITS } from "../config/limits";

export class OutputCollector {
  private stdoutBuffer: string[] = [];
  private stderrBuffer: string[] = [];
  private totalBytes = 0;
  private truncated = false;
  private readonly maxBytes: number;

  constructor(maxBytes = LIMITS.MAX_OUTPUT_BYTES) {
    this.maxBytes = maxBytes;
  }

  get isTruncated(): boolean {
    return this.truncated;
  }

  appendStdout(chunk: string): { chunkToEmit: string; shouldHalt: boolean } {
    return this.append(chunk, this.stdoutBuffer);
  }

  appendStderr(chunk: string): { chunkToEmit: string; shouldHalt: boolean } {
    return this.append(chunk, this.stderrBuffer);
  }

  getStdout(): string {
    return this.stdoutBuffer.join("");
  }

  getStderr(): string {
    return this.stderrBuffer.join("");
  }

  private append(
    chunk: string,
    targetBuffer: string[]
  ): { chunkToEmit: string; shouldHalt: boolean } {
    if (this.truncated) {
      return { chunkToEmit: "", shouldHalt: true };
    }

    const chunkBytes = Buffer.byteLength(chunk, "utf-8");

    if (this.totalBytes + chunkBytes > this.maxBytes) {
      this.truncated = true;
      const remainingBytes = Math.max(0, this.maxBytes - this.totalBytes);

      if (remainingBytes > 0) {
        const partial = Buffer.from(chunk, "utf-8")
          .subarray(0, remainingBytes)
          .toString("utf-8");
        targetBuffer.push(partial);
        this.totalBytes += Buffer.byteLength(partial, "utf-8");
        return { chunkToEmit: partial, shouldHalt: true };
      }

      return { chunkToEmit: "", shouldHalt: true };
    }

    targetBuffer.push(chunk);
    this.totalBytes += chunkBytes;
    return { chunkToEmit: chunk, shouldHalt: false };
  }
}
