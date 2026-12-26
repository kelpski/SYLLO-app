import { ApiError, INLINE_UPLOAD_MAX_BYTES, runChatTurn, type ChatStreamEvent } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { loadStudentContext, requireAdmin, requireAi } from "@/lib/api/context";
import { errorMessage } from "@syllo/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const body = z.object({
  conversationId: z.uuid().optional(),
  message: z.string().trim().min(1).max(8_000),
  attachments: z.array(z.object({ storagePath: z.string().min(3).max(500), mimeType: z.string().min(3).max(120) })).max(4).optional(),
  /** Mobile: small images inline as base64 (whole body ≤ 4 MB; PNG/JPEG/WebP/HEIC). Not stored unless keepImages. */
  images: z.array(z.object({ mimeType: z.string().min(3).max(60), data: z.string().min(16).max(14_000_000) })).max(4).optional(),
  keepImages: z.boolean().optional(),
});

/**
 * Streams one assistant turn as Server-Sent Events. Each `data:` line is a JSON ChatStreamEvent
 * (`conversation`, `text`, `tool_call`, `tool_result`, `confirmation_required`, `done`, `error`).
 * The confirmation token in `confirmation_required` goes to the client only — never to the model.
 */
export const POST = createHandler({
  name: "ai.chat",
  auth: "user",
  schema: body,
  // Inline (base64) images only for small files: larger images go through POST /api/v1/uploads
  // (purpose "chat_image") and are sent as `attachments: [{storagePath, mimeType}]`.
  maxBodyBytes: INLINE_UPLOAD_MAX_BYTES + 64 * 1024,
  bodyTooLarge: { reason: "use_direct_upload", messageKey: "import.errors.useDirectUpload", message: "Images over 4 MB in total must be uploaded with POST /api/v1/uploads first." },
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, user, supabase, request, logger }) => {
    const { config, provider } = requireAi();
    const admin = requireAdmin("The assistant");
    const student = await loadStudentContext(supabase, user);
    const turn = runChatTurn({
      db: supabase,
      admin,
      provider,
      config,
      userId: user.id,
      plan: student.plan,
      now: new Date(),
      timezone: student.timezone,
      locale: student.locale,
      studentFirstName: student.firstName,
      conversationId: input.conversationId,
      message: input.message,
      attachments: input.attachments ?? [],
      inlineImages: input.images ?? [],
      keepInlineImages: input.keepImages ?? false,
      signal: request.signal,
    });
    // Pull the first event before responding so usage/ownership errors return a normal JSON error.
    const first = await turn.next();
    const encoder = new TextEncoder();
    const send = (e: ChatStreamEvent) => encoder.encode(`data: ${JSON.stringify(e)}\n\n`);
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          if (!first.done) controller.enqueue(send(first.value));
          for await (const event of turn) controller.enqueue(send(event));
        } catch (error) {
          logger.error("ai.chat.stream_failed", { error: errorMessage(error) });
          const code = error instanceof ApiError ? error.code : "internal";
          controller.enqueue(send({ type: "error", code, messageKey: "ai.errors.streamFailed", retryable: code !== "subscription_required" }));
        } finally {
          controller.close();
        }
      },
      cancel() {
        void turn.return(undefined);
      },
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no", connection: "keep-alive" },
    });
  },
});
