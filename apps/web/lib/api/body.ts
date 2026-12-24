import { ApiError } from "@syllo/api";

function tooLarge(messageKey: string): ApiError {
  return new ApiError("validation_failed", "The upload is too large.", { details: { reason: "body_too_large", messageKey } });
}

/**
 * `request.formData()` buffers the whole body, however large. This reads at most `maxBytes`
 * (refusing early when `Content-Length` already says more, and stopping mid-stream for chunked
 * uploads without a length, which React Native can send) and only then parses the multipart body.
 * Returns null for a body that is not valid multipart.
 */
export async function readBoundedFormData(request: Request, maxBytes: number, messageKey: string): Promise<FormData | null> {
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(messageKey);
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge(messageKey);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    body.set(c, offset);
    offset += c.byteLength;
  }
  const copy = new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body });
  return copy.formData().catch(() => null);
}
