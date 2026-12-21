import { apiFetch } from "../api";
import { requestForMutation, resultFromError, resultFromResponse } from "./transportMapping";
import type { Transport } from "./types";

/** Sends queued mutations to the Syllo API. */
export const httpTransport: Transport = async (m) => {
  const spec = requestForMutation(m);
  try {
    const body = await apiFetch(spec.path, {
      method: spec.method,
      body: spec.body,
      query: spec.query,
      idempotencyKey: spec.idempotencyKey,
    });
    return resultFromResponse(body);
  } catch (e) {
    return resultFromError(m, e);
  }
};
