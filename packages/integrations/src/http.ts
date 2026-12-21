import { errorFromStatus, IntegrationError } from "./errors";
import type { FetchLike } from "./types";

export async function requestJson<T>(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit & { accessToken?: string },
  provider: string,
): Promise<T> {
  const { accessToken, headers, ...rest } = init;
  const res = await fetchFn(url, {
    ...rest,
    headers: {
      accept: "application/json",
      ...(rest.body ? { "content-type": "application/json" } : {}),
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...(headers as Record<string, string> | undefined),
    },
  });
  const text = await res.text();
  if (!res.ok) throw errorFromStatus(res.status, text, provider);
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new IntegrationError(`${provider}: invalid JSON response`, "invalid_response", res.status);
  }
}
