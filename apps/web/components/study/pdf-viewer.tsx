"use client";

import { Button, IconButton, Input, Spinner } from "@syllo/ui";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useST } from "@/lib/study/use-st";
import { ignoreFailure } from "@/lib/ignore-failure";

interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number };
    render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }): { promise: Promise<void>; cancel(): void };
  }>;
}

/**
 * PDF reading workspace: renders one page at a time to a canvas with PDF.js (via unpdf, no
 * worker or eval needed, so it works under the app's CSP). The file comes from a short-lived
 * signed URL of the private bucket.
 */
export function PdfViewer({ url, page, onPageChange, onPageCount }: { url: string; page: number; onPageChange: (p: number) => void; onPageCount?: (n: number) => void }) {
  const st = useST();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState(false);
  const [scale, setScale] = useState(1);
  const [rendering, setRendering] = useState(false);
  const [pageInput, setPageInput] = useState(String(page));

  // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the page box in sync with navigation
  useEffect(() => setPageInput(String(page)), [page]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset before loading a new file
    setDoc(null);
    setError(false);
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const data = new Uint8Array(await res.arrayBuffer());
        const { getDocumentProxy } = await import("unpdf");
        const pdf = (await getDocumentProxy(data)) as unknown as PdfDoc;
        if (cancelled) return;
        setDoc(pdf);
        onPageCount?.(pdf.numPages);
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the file changes
  }, [url]);

  useEffect(() => {
    if (!doc || !canvasRef.current) return;
    let task: { promise: Promise<void>; cancel(): void } | null = null;
    let cancelled = false;
    setRendering(true);
    (async () => {
      const p = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
      if (cancelled || !canvasRef.current) return;
      const width = boxRef.current?.clientWidth ?? 800;
      const base = p.getViewport({ scale: 1 });
      const fit = Math.max(0.2, (width - 32) / base.width);
      const dpr = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: fit * scale * dpr });
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      task = p.render({ canvasContext: ctx, viewport, canvas });
      await ignoreFailure(task.promise, "page render cancelled by a newer render");
      if (!cancelled) setRendering(false);
    })().catch(() => {
      if (!cancelled) {
        setRendering(false);
        setError(true);
      }
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, scale]);

  const total = doc?.numPages ?? 0;
  const go = (p: number) => onPageChange(Math.min(Math.max(1, p), Math.max(1, total)));

  if (error) {
    return <p className="p-6 text-small text-foreground-secondary">{st("viewer.pdfError")}</p>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <IconButton size="sm" label={st("viewer.previousPage")} disabled={page <= 1} onClick={() => go(page - 1)}>
          <ChevronLeft />
        </IconButton>
        <form
          className="flex items-center gap-1.5 text-small"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(pageInput);
            if (Number.isFinite(n)) go(n);
          }}
        >
          <Input aria-label={st("viewer.pageNumber")} value={pageInput} onChange={(e) => setPageInput(e.target.value)} className="h-8 w-14 text-center" inputMode="numeric" />
          <span className="text-foreground-muted">{st("viewer.ofPages", { total })}</span>
        </form>
        <IconButton size="sm" label={st("viewer.nextPage")} disabled={!total || page >= total} onClick={() => go(page + 1)}>
          <ChevronRight />
        </IconButton>
        <div className="ml-auto flex items-center gap-1">
          <IconButton size="sm" label={st("viewer.zoomOut")} disabled={scale <= 0.5} onClick={() => setScale((s) => Math.max(0.5, Math.round((s - 0.25) * 100) / 100))}>
            <ZoomOut />
          </IconButton>
          <Button size="sm" variant="ghost" onClick={() => setScale(1)} aria-label={st("viewer.resetZoom")}>
            {Math.round(scale * 100)}%
          </Button>
          <IconButton size="sm" label={st("viewer.zoomIn")} disabled={scale >= 3} onClick={() => setScale((s) => Math.min(3, s + 0.25))}>
            <ZoomIn />
          </IconButton>
        </div>
      </div>
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-auto bg-background-secondary p-4">
        {!doc || rendering ? (
          <div className="absolute inset-x-0 top-6 flex justify-center">
            <Spinner label={st("common.states.loading")} />
          </div>
        ) : null}
        <canvas ref={canvasRef} className="mx-auto block rounded-md bg-white shadow-card" aria-label={st("viewer.pageImage", { page })} role="img" />
      </div>
    </div>
  );
}
