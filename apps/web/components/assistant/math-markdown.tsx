"use client";

import "katex/dist/katex.min.css";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { cn } from "@syllo/ui";

const DOLLAR = "$";

/** Accepts \( \) and \[ \] delimiters too (models often use them) by mapping them to $ / $$. */
function normaliseMath(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => DOLLAR + DOLLAR + m + DOLLAR + DOLLAR)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => DOLLAR + m + DOLLAR);
}

const PROSE = [
  "syllo-markdown text-body",
  "[&_p]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5",
  "[&_pre]:overflow-x-auto [&_pre]:rounded-[10px] [&_pre]:bg-background-secondary [&_pre]:p-3",
  "[&_code]:rounded [&_code]:bg-background-secondary [&_code]:px-1",
  "[&_table]:my-2 [&_table]:w-full [&_td]:border [&_td]:border-border [&_td]:px-2 [&_th]:border [&_th]:border-border [&_th]:px-2",
  "[&_h1]:text-h4 [&_h2]:text-h4 [&_h3]:text-label [&_.katex-display]:overflow-x-auto",
].join(" ");

/**
 * Markdown with GFM tables and KaTeX math. Raw HTML is never rendered (react-markdown's
 * default); links open in a new tab without a referrer.
 */
export function MathMarkdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn(PROSE, className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener" className="text-primary-text underline">
              {children}
            </a>
          ),
        }}
      >
        {normaliseMath(text)}
      </ReactMarkdown>
    </div>
  );
}
