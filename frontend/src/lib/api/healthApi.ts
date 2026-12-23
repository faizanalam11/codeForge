import { httpClient } from "./httpClient";

export interface HealthResponse {
  status: "ok" | "degraded";
}

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await httpClient.get<HealthResponse>("/v1/health", { signal });
  return response.data;
}
