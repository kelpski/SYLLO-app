import { ApiError, createImport, enforceUsage, IMPORT_KINDS_API, recordUsage, type ImportFile } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { readBoundedFormData } from "@/lib/api/body";
import { getAi, loadStudentContext, requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_BODY = 40 * 1024 * 1024;
const jsonBody = z.object({ kind: z.literal("text"), text: z.string().min(1).max(50_000), retainUpload: z.boolean().optional() });

/**
 * Smart Import. Multipart (`files[]`, `kind`, `retainUpload`) for screenshots/photos/PDFs or
 * JSON `{kind:'text', text}` for pasted text. Returns `{batch, candidates}` for the review
 * screen; nothing becomes a task until `/imports/{id}/confirm`.
 */
export const POST = createHandler({
  name: "imports.create",
  auth: "user",
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ user, supabase, request }) => {
    const type = request.headers.get("content-type")?.toLowerCase() ?? "";
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) throw new ApiError("validation_failed", "The upload is too large.", { details: { messageKey: "import.errors.tooLarge" } });
    let kind: (typeof IMPORT_KINDS_API)[number];
    let text: string | undefined;
    let files: ImportFile[] = [];
    let retainUpload = false;
    if (type.includes("multipart/form-data")) {
      const form = await readBoundedFormData(request, MAX_BODY, "import.errors.tooLarge");
      if (!form) throw new ApiError("validation_failed", "Malformed upload.");
      const k = z.enum(IMPORT_KINDS_API).safeParse(form.get("kind"));
      if (!k.success) throw new ApiError("validation_failed", "Unknown import kind.");
      kind = k.data;
      retainUpload = form.get("retainUpload") === "true";
      const entries = [...form.getAll("files[]"), ...form.getAll("files")].filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
      files = await Promise.all(entries.map(async (f) => ({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })));
      if (kind === "text") text = String(form.get("text") ?? "");
    } else {
      // JSON text import: bounded read (≤ 50 000 chars of text fits well within 1 MiB).
      const raw = await request.text();
      if (raw.length > 1024 * 1024) throw new ApiError("validation_failed", "The upload is too large.", { details: { messageKey: "import.errors.tooLarge" } });
      const parsed = jsonBody.safeParse((() => { try { return JSON.parse(raw); } catch { return null; } })());
      if (!parsed.success) throw new ApiError("validation_failed", "Expected {kind:'text', text}.");
      kind = "text";
      text = parsed.data.text;
      retainUpload = parsed.data.retainUpload ?? false;
    }
    // PDFs: read the text layer on the server (no vision AI needed). Scans without text get an honest error.
    let extractedText: string | null = null;
    if (kind === "pdf" && files.length) extractedText = await pdfText(files);
    const student = await loadStudentContext(supabase, user);
    const { config, provider } = getAi();
    const now = new Date();
    const admin = provider ? requireAdmin("AI import") : null;
    return createImport(
      {
        db: supabase,
        userId: user.id,
        provider,
        now,
        timezone: student.timezone,
        locale: student.locale,
        beforeAiExtraction: async () => {
          await enforceUsage(admin!, user.id, student.plan, "import", config, now, student.timezone);
        },
        afterAiExtraction: async (usage) => {
          await recordUsage(admin!, user.id, "import_extraction", now, student.timezone, usage ?? {});
        },
      },
      { kind, text, files, retainUpload, extractedText },
    );
  },
});

async function pdfText(files: ImportFile[]): Promise<string | null> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const parts: string[] = [];
    for (const f of files.slice(0, 3)) {
      if (f.bytes.length < 5 || String.fromCharCode(...f.bytes.slice(0, 5)) !== "%PDF-") continue;
      const pdf = await getDocumentProxy(new Uint8Array(f.bytes));
      const { text } = await extractText(pdf, { mergePages: true });
      parts.push(Array.isArray(text) ? text.join("\n") : text);
    }
    const joined = parts.join("\n\n").replace(/[ \t]+\n/g, "\n").trim();
    return joined.length >= 20 ? joined : null;
  } catch {
    return null;
  }
}

/** Import history (most recent first). */
export const GET = createHandler({
  name: "imports.list",
  auth: "user",
  schema: z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }),
  handler: async ({ input, user, supabase }) => {
    const { data } = await supabase.from("import_batches").select("id, kind, status, title, candidate_count, created_at, confirmed_at, error").eq("user_id", user.id).order("created_at", { ascending: false }).limit(input.limit);
    return { imports: data ?? [] };
  },
});
