import { useQuery } from "@tanstack/react-query";
import { getHealth } from "../../../lib/api/healthApi";
import { queryKeys } from "../../../lib/query/queryKeys";

export function useBackendHealth() {
  return useQuery({
    queryKey: queryKeys.system.health,
    queryFn: ({ signal }) => getHealth(signal),
    refetchInterval: 30_000,
  });
}
