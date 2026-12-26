"use client";

import { Button, Checkbox, Input, RadioGroup, RadioGroupItem, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "@syllo/ui";
import { withContentKeys } from "@syllo/utils";
import type { AnswerValue, PracticeQuestion } from "@/lib/study/quiz";
import { useST } from "@/lib/study/use-st";

export function AnswerInput({ q, value, onChange, disabled }: { q: PracticeQuestion; value: AnswerValue | undefined; onChange: (v: AnswerValue) => void; disabled: boolean }) {
  const st = useST();
  switch (q.type) {
    case "single_choice":
      return (
        <RadioGroup value={value?.kind === "choice" ? String(value.indexes[0] ?? "") : ""} onValueChange={(v) => onChange({ kind: "choice", indexes: [Number(v)] })} disabled={disabled} className="space-y-2">
          {withContentKeys(q.options).map(({ key, item: o }, i) => (
            <label key={key} className="flex items-center gap-3 rounded-control border border-border p-3 hover:bg-hover">
              <RadioGroupItem value={String(i)} /> <span>{o}</span>
            </label>
          ))}
        </RadioGroup>
      );
    case "multiple_choice": {
      const sel = new Set(value?.kind === "choice" ? value.indexes : []);
      return (
        <div className="space-y-2">
          <p className="text-caption text-foreground-muted">{st("tests.selectAll")}</p>
          {withContentKeys(q.options).map(({ key, item: o }, i) => (
            <label key={key} className="flex items-center gap-3 rounded-control border border-border p-3 hover:bg-hover">
              <Checkbox
                disabled={disabled}
                checked={sel.has(i)}
                onCheckedChange={(c) => {
                  const next = new Set(sel);
                  if (c) next.add(i);
                  else next.delete(i);
                  onChange({ kind: "choice", indexes: [...next].sort((a, b) => a - b) });
                }}
              />
              <span>{o}</span>
            </label>
          ))}
        </div>
      );
    }
    case "true_false":
      return (
        <div className="flex gap-2">
          {[true, false].map((b) => (
            <Button key={String(b)} type="button" disabled={disabled} variant={value?.kind === "boolean" && value.value === b ? "primary" : "outline"} onClick={() => onChange({ kind: "boolean", value: b })}>
              {b ? st("tests.true") : st("tests.false")}
            </Button>
          ))}
        </div>
      );
    case "short_answer":
      return <Input disabled={disabled} value={value?.kind === "text" ? value.text : ""} onChange={(e) => onChange({ kind: "text", text: e.target.value })} aria-label={st("tests.yourAnswer")} />;
    case "calculation":
      return (
        <div className="flex items-center gap-2">
          <Input disabled={disabled} inputMode="decimal" value={value?.kind === "number" ? value.text : ""} onChange={(e) => onChange({ kind: "number", text: e.target.value })} aria-label={st("tests.yourAnswer")} className="max-w-48" />
          {q.correct.kind === "number" && q.correct.unit ? <span className="text-small text-foreground-secondary">{q.correct.unit}</span> : null}
        </div>
      );
    case "matching": {
      const pairs = value?.kind === "matching" ? value.pairs : {};
      const lefts = q.correct.kind === "matching" ? q.correct.pairs.map((p) => p.left) : [];
      return (
        <div className="space-y-2">
          {lefts.map((left) => (
            <div key={left} className="grid grid-cols-2 items-center gap-3">
              <span className="text-small font-medium">{left}</span>
              <Select disabled={disabled} value={pairs[left] ?? ""} onValueChange={(v) => onChange({ kind: "matching", pairs: { ...pairs, [left]: v } })}>
                <SelectTrigger aria-label={left}>
                  <SelectValue placeholder={st("tests.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {q.options.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      );
    }
    case "open":
    default:
      return <Textarea rows={5} disabled={disabled} value={value?.kind === "open" ? value.text : ""} onChange={(e) => onChange({ kind: "open", text: e.target.value })} aria-label={st("tests.yourAnswer")} />;
  }
}
