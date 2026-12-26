"use client";

import { Button, Card, EmptyState, cn } from "@syllo/ui";
import { BarChart3, Table2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useST } from "@/lib/study/use-st";
import { withContentKeys } from "@syllo/utils";

/**
 * Small dependency-free charts (HTML/SVG) following the app tokens: one axis, thin marks with
 * rounded data ends, recessive grid, hover tooltips and a table view for every chart.
 */

export interface TableSpec {
  columns: string[];
  rows: (string | number)[][];
}

export function ChartCard({ title, description, table, empty, emptyText, children, className }: { title: string; description?: ReactNode; table: TableSpec; empty?: boolean; emptyText?: string; children: ReactNode; className?: string }) {
  const st = useST();
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className={cn("flex flex-col gap-3 p-5", className)}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-body font-semibold">{title}</h3>
          {description ? <p className="text-caption text-foreground-muted">{description}</p> : null}
        </div>
        {!empty ? (
          <Button size="sm" variant="ghost" leadingIcon={asTable ? <BarChart3 /> : <Table2 />} onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
            {asTable ? st("charts.showChart") : st("charts.showTable")}
          </Button>
        ) : null}
      </div>
      {empty ? (
        <EmptyState size="sm" title={emptyText ?? st("charts.noData")} />
      ) : asTable ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left text-small">
            <thead className="text-caption text-foreground-muted">
              <tr>
                {table.columns.map((c) => (
                  <th key={c} scope="col" className="py-1 pr-3 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {withContentKeys(table.rows, (r) => r.join("|")).map(({ key, item: r }) => (
                <tr key={key}>
                  {withContentKeys(r).map(({ key: cellKey, item: v }) => (
                    <td key={cellKey} className="py-1 pr-3">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </Card>
  );
}

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  /** Tooltip text. */
  tip: string;
  /** Optional second stacked value (drawn above `value`, lighter). */
  value2?: number;
  highlight?: boolean;
}

/** Vertical bars on one axis; optional second segment stacked with a 2px surface gap. */
export function BarChart({ data, height = 160, ariaLabel, legend }: { data: readonly BarDatum[]; height?: number; ariaLabel: string; legend?: [string, string] }) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value + (d.value2 ?? 0)));
  const showEvery = data.length > 16 ? Math.ceil(data.length / 8) : 1;
  return (
    <div>
      {legend ? (
        <div className="mb-2 flex gap-4 text-caption text-foreground-secondary">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" />{legend[0]}</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary/35" />{legend[1]}</span>
        </div>
      ) : null}
      {/* group (not img): each bar is its own focusable image with its value, so keyboard and screen-reader users can read them. */}
      <div role="group" aria-label={ariaLabel} className="relative">
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border" style={{ height }} aria-hidden />
        <div className="flex items-end gap-[2px]" style={{ height }}>
          {data.map((d) => {
            const h1 = (d.value / max) * height;
            const h2 = ((d.value2 ?? 0) / max) * height;
            return (
              <div
                key={d.key}
                className="group relative flex h-full flex-1 flex-col justify-end"
                onMouseEnter={() => setHover(d.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(d.key)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                role="img"
                aria-label={d.tip}
              >
                {h2 > 0 ? <div className="mx-auto w-full max-w-7 rounded-t-[4px] bg-primary/35" style={{ height: Math.max(2, h2 - 2), marginBottom: 2 }} /> : null}
                {h1 > 0 ? <div className={cn("mx-auto w-full max-w-7 bg-primary transition-opacity", h2 > 0 ? "" : "rounded-t-[4px]", hover && hover !== d.key && "opacity-50", d.highlight && "ring-2 ring-primary/30")} style={{ height: Math.max(2, h1) }} /> : <div className="mx-auto h-px w-full max-w-7 bg-border" />}
                {hover === d.key ? (
                  <div role="tooltip" className="absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-caption text-background shadow-elevated">
                    {d.tip}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex gap-[2px] text-[10px] text-foreground-muted">
          {data.map((d, i) => (
            <span key={d.key} className="flex-1 truncate text-center">
              {i % showEvery === 0 ? d.label : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Horizontal share bars, colour = the subject's own colour (identity follows the entity). */
export function ShareBars({ data }: { data: readonly { key: string; label: ReactNode; value: number; share: number; color: string; tip: string }[] }) {
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.key} className="space-y-1" title={d.tip}>
          <div className="flex items-center justify-between gap-2 text-small">
            <span className="min-w-0 truncate">{d.label}</span>
            <span className="shrink-0 tabular-nums text-foreground-secondary">{d.tip}</span>
          </div>
          <div className="h-2 rounded-full bg-background-secondary">
            <div className="h-2 rounded-full" style={{ width: `${Math.max(2, d.share * 100)}%`, backgroundColor: d.color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Single-series line on one axis (e.g. grades 1–10). */
export function LineChart({ points, min, max, ariaLabel, height = 160 }: { points: readonly { key: string; label: string; value: number; tip: string }[]; min: number; max: number; ariaLabel: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 600;
  const pad = 8;
  const x = (i: number) => (points.length <= 1 ? width / 2 : pad + (i * (width - pad * 2)) / (points.length - 1));
  const y = (v: number) => pad + (1 - (v - min) / Math.max(1e-9, max - min)) * (height - pad * 2);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const grid = [min, (min + max) / 2, max];
  const hovered = hover !== null ? points[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full overflow-visible" role="img" aria-label={ariaLabel} preserveAspectRatio="none" onMouseLeave={() => setHover(null)}>
        {grid.map((g) => (
          <g key={g}>
            <line x1={0} x2={width} y1={y(g)} y2={y(g)} className="stroke-border" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <text x={0} y={y(g) - 3} className="fill-foreground-muted text-[10px]">{g}</text>
          </g>
        ))}
        <path d={d} fill="none" className="stroke-primary" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {points.map((p, i) => (
          <g key={p.key}>
            <rect x={x(i) - 12} y={0} width={24} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
            <circle cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 4} className="fill-primary stroke-card" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      {hovered ? (
        <div role="tooltip" className="pointer-events-none absolute top-0 rounded-md bg-foreground px-2 py-1 text-caption text-background shadow-elevated" style={{ left: `${(x(hover!) / width) * 100}%`, transform: "translateX(-50%)" }}>
          {hovered.tip}
        </div>
      ) : null}
      <div className="mt-1 flex justify-between text-[10px] text-foreground-muted">
        <span>{points[0]?.label}</span>
        <span>{points.at(-1)?.label}</span>
      </div>
    </div>
  );
}

const HEAT = ["bg-background-secondary", "bg-primary/20", "bg-primary/40", "bg-primary/65", "bg-primary"] as const;

/** Month calendar heatmap: one hue, light → dark by minutes studied. */
export function Heatmap({ cells, weekdayLabels, weekStart = 1, ariaLabel, legend }: { cells: readonly { date: string; level: 0 | 1 | 2 | 3 | 4; weekday: number; tip: string }[]; weekdayLabels: string[]; weekStart?: number; ariaLabel: string; legend: [string, string] }) {
  const lead = cells.length ? (cells[0]!.weekday - weekStart + 7) % 7 : 0;
  return (
    <div role="img" aria-label={ariaLabel} className="mx-auto w-full max-w-sm">
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-foreground-muted">
        {weekdayLabels.map((w) => (
          <span key={w}>{w}</span>
        ))}
        {Array.from({ length: lead }, (_, n) => (
          <span key={`lead-blank-${n}`} />
        ))}
        {cells.map((c) => (
          <span key={c.date} title={c.tip} className={cn("h-8 rounded-[4px] text-[10px] leading-8", HEAT[c.level], c.level >= 3 ? "text-primary-foreground" : "text-foreground-muted")}>
            {Number(c.date.slice(8, 10))}
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-foreground-muted">
        {legend[0]}
        {HEAT.map((h) => (
          <span key={h} className={cn("size-3 rounded-[3px]", h)} />
        ))}
        {legend[1]}
      </div>
    </div>
  );
}
