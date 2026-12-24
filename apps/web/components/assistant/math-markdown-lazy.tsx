"use client";

import { lazy, Suspense } from "react";
import { cn } from "@syllo/ui";

const LazyMathMarkdown = lazy(() => import("./math-markdown").then((m) => ({ default: m.MathMarkdown })));

/**
 * MathMarkdown (react-markdown + remark/rehype + KaTeX, ~120 KB gzipped) loaded as a separate
 * chunk: AI answers arrive after the page is interactive, so pages no longer pay for it up front.
 * Until the chunk is there the same text is shown unformatted.
 */
export function MathMarkdown({ text, className }: { text: string; className?: string }) {
  return (
    <Suspense fallback={<div className={cn("whitespace-pre-wrap text-body", className)}>{text}</div>}>
      <LazyMathMarkdown text={text} {...(className ? { className } : {})} />
    </Suspense>
  );
}
