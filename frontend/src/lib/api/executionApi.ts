import { httpClient } from "./httpClient";
import type { ExecutionResult, ExecutionStatus } from "../../features/compiler/types";

export interface SubmitExecutionRequestPayload {
  idempotencyKey: string;
  language: string;
  runtimeVersion: string;
  source: string;
  stdin?: string;
}

export interface SubmitExecutionResponse {
  executionId: string;
  status: "QUEUED" | ExecutionStatus;
}

export interface ExecutionDetailsResponse {
  executionId: string;
  status: ExecutionStatus;
  snapshot: {
    language: string;
    runtimeVersion: string;
    submittedAt: string;
  };
  result?: ExecutionResult | null;
}

export async function submitExecution(
  payload: SubmitExecutionRequestPayload,
  signal?: AbortSignal
): Promise<SubmitExecutionResponse> {
  const response = await httpClient.post<SubmitExecutionResponse>(
    "/v1/executions",
    payload,
    { signal }
  );
  return response.data;
}

export async function getExecution(
  executionId: string,
  signal?: AbortSignal
): Promise<ExecutionDetailsResponse> {
  const response = await httpClient.get<ExecutionDetailsResponse>(
    `/v1/executions/${executionId}`,
    { signal }
  );
  return response.data;
}

export async function cancelExecution(
  executionId: string,
  signal?: AbortSignal
): Promise<void> {
  await httpClient.post(`/v1/executions/${executionId}/cancel`, {}, { signal });
}
