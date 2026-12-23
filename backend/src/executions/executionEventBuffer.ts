import { LIMITS } from "../config/limits";
import type { ExecutionEvent, ExecutionEventInput } from "./types";

function truncateUtf8(str: string, maxBytes: number): string {
  const buf = Buffer.from(str, "utf-8");
  if (buf.length <= maxBytes) return str;
  return buf.subarray(0, maxBytes).toString("utf-8");
}

export class ExecutionEventBuffer {
  private events: ExecutionEvent[] = [];
  private nextSequence = 0;
  private currentBytes = 0;
  private readonly maxEvents: number;
  private readonly maxBytes: number;

  constructor(
    maxEvents = LIMITS.SSE_MAX_BUFFER_EVENTS,
    maxBytes = LIMITS.SSE_MAX_BUFFER_BYTES
  ) {
    this.maxEvents = maxEvents;
    this.maxBytes = maxBytes;
  }

  get latestSequence(): number {
    return this.nextSequence;
  }

  push(rawEvent: ExecutionEventInput): ExecutionEvent {
    let event = { ...rawEvent, sequence: this.nextSequence++ } as ExecutionEvent;
    let eventSize = this.estimateSize(event);

    // Handle oversized single event
    if (eventSize > this.maxBytes) {
      if (event.type === "STDOUT" || event.type === "STDERR") {
        const allowedBytes = Math.max(0, this.maxBytes - 256);
        event.data = truncateUtf8(event.data, allowedBytes);
        event.truncated = true;
        eventSize = this.estimateSize(event);
      }
    }

    // Evict oldest events until both count and byte limits are satisfied
    while (
      this.events.length > 0 &&
      (this.events.length >= this.maxEvents || this.currentBytes + eventSize > this.maxBytes)
    ) {
      this.evictOldest();
    }

    this.events.push(event);
    this.currentBytes += eventSize;
    return event;
  }

  /**
   * Replay events since the given sequence ID.
   * Returns null if requested sequence is older than the oldest retained event
   * (replay gap), indicating the caller should send a full snapshot instead.
   */
  replaySince(lastSequence: number | null): ExecutionEvent[] | null {
    if (lastSequence === null || lastSequence === undefined || Number.isNaN(lastSequence)) {
      return [...this.events];
    }

    if (this.events.length === 0) {
      return [];
    }

    const oldestSequence = this.events[0].sequence;
    if (lastSequence < oldestSequence - 1) {
      // Replay gap: client missed events that have already been evicted
      return null;
    }

    return this.events.filter((e) => e.sequence > lastSequence);
  }

  private evictOldest(): void {
    const removed = this.events.shift();
    if (removed) {
      this.currentBytes -= this.estimateSize(removed);
    }
  }

  private estimateSize(event: ExecutionEvent): number {
    if (event.type === "STDOUT" || event.type === "STDERR") {
      return 128 + Buffer.byteLength(event.data, "utf-8");
    }
    return 256;
  }
}
