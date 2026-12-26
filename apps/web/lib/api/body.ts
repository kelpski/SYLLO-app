import { ApiError } from "@syllo/api";
import { ignoreFailure } from "@/lib/ignore-failure";

function tooLarge(messageKey: string, reason: string, maxBytes: number): ApiError {
  const message = reason === "use_direct_upload" ? "Files over 4 MB must be uploaded with POST /api/v1/uploads first." : "The upload is too large.";
  return new ApiError("validation_failed", message, { details: { reason, messageKey, maxBytes } });
}

/**
 * `request.formData()` buffers the whole body, however large. This reads at most `maxBytes`
 * (refusing early when `Content-Length` already says more, and stopping mid-stream for chunked
 * uploads without a length, which React Native can send) and only then parses the multipart body.
 * Returns null for a body that is not valid multipart.
 */
export async function readBoundedFormData(request: Request, maxBytes: number, messageKey: string, reason = "body_too_large"): Promise<FormData | null> {
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(messageKey, reason, maxBytes);
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await ignoreFailure(reader.cancel(), "cancel an oversized request body");
      throw tooLarge(messageKey, reason, maxBytes);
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
