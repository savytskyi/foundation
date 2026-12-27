import { useQuery } from "@tanstack/react-query";
import type { Operation } from "../api/operations";
import type { SessionClient } from "./client";
import { useSession } from "./provider";

type Options = NonNullable<Parameters<SessionClient["request"]>[1]>;

export function useAccountQuery<T>(
  operation: Operation<T>,
  options: Options = {},
  enabled = true,
) {
  const { client, generation, status, user } = useSession();
  return useQuery({
    queryKey: ["account", generation, operation.path, options],
    queryFn: () => client.request(operation, { ...options, generation }),
    enabled: Boolean(status === "ready" && user && enabled),
  });
}
