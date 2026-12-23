"use client";

import { createGrade, deleteGrade, updateGrade, upsertGradeWeight, type GradeRow, type SubjectRow } from "@syllo/database";
import {
  assessmentImpact,
  requiredGradeForTarget,
  simulateAverage,
  weightedAverage,
  type GradeEntry,
  type GradeOptions,
} from "@syllo/planning-engine";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateInput,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  IconButton,
  Input,
  ProgressBar,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  cn,
  useToast,
} from "@syllo/ui";
import { ArrowLeft, Calculator, EyeOff, FlaskConical, GraduationCap, Pencil, Plus, Scale, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAppSession, useRegion } from "@/components/app-session";
import { PageHeader } from "@/components/page-header";
import { errorKey, useAcademicTerms, useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useLocale } from "@/lib/i18n/client";
import { EXCLUDED_STORAGE_KEY, GRADE_CATEGORIES, categoriesFor, gradeKind, parseExcluded, toEntries, validateGradeValue } from "@/lib/study/grades";
import { STUDY_ROOT, useAcademicGoals, useGradeWeights, useGrades } from "@/lib/study/queries";
import { useST } from "@/lib/study/use-st";
import { localIsoDate, type IsoDate } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { InfoNote, LoadingCards, NONE, QueryError, SubjectLabel, SubjectSelect } from "./common";

const ALL = "__all__";

function useExcluded(userId: string) {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- device-local preference
    setExcluded(parseExcluded(localStorage.getItem(EXCLUDED_STORAGE_KEY(userId))));
  }, [userId]);
  const toggle = (id: string) =>
    setExcluded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(EXCLUDED_STORAGE_KEY(userId), JSON.stringify([...next]));
      return next;
    });
  return { excluded, toggle };
}

const fmtAvg = (v: number | null, locale: string) => (v === null ? "—" : new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(v));

export function GradesManager() {
  const st = useST();
  const locale = useLocale();
  const db = useSupabase();
  const fmt = useFormat();
  const { userId } = useAppSession();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const grades = useGrades();
  const weights = useGradeWeights();
  const goals = useAcademicGoals();
  const subjects = useSubjects(true);
  const terms = useAcademicTerms();
  const { excluded, toggle } = useExcluded(userId);
  const [termId, setTermId] = useState<string>(ALL);
  const [includeFormative, setIncludeFormative] = useState(false);
  const [editing, setEditing] = useState<GradeRow | "new" | null>(null);
  const [removing, setRemoving] = useState<GradeRow | null>(null);
  const [weightsFor, setWeightsFor] = useState<SubjectRow | null>(null);

  useEffect(() => {
    const current = (terms.data ?? []).find((t) => t.is_current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- default to the current term once loaded
    if (current) setTermId((v) => (v === ALL ? current.id : v));
  }, [terms.data]);

  const official = useMemo(() => (grades.data ?? []).filter((g) => !g.is_predicted && (termId === ALL || g.term_id === termId)), [grades.data, termId]);
  const subjectIds = [...new Set(official.map((g) => g.subject_id))];
  const subjectById = new Map((subjects.data ?? []).map((s) => [s.id, s]));
  const options = (subjectId: string): GradeOptions => {
    const cats = categoriesFor(weights.data ?? [], subjectId, termId === ALL ? null : termId);
    return { includeFormative, ...(cats.length ? { categories: cats } : {}) };
  };

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      await invalidate(STUDY_ROOT);
      toast({ title: st(ok), variant: "success" });
    } catch (e) {
      toast({ title: st(errorKey(e)), variant: "error" });
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <Button asChild variant="ghost" size="sm" className="mb-2">
        <Link href="/analytics"><ArrowLeft /> {st("analytics.title")}</Link>
      </Button>
      <PageHeader
        title={st("grades.title")}
        description={st("grades.subtitle")}
        actions={
          <Button leadingIcon={<Plus />} onClick={() => setEditing("new")} disabled={!(subjects.data ?? []).length}>
            {st("grades.add")}
          </Button>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Select value={termId} onValueChange={setTermId}>
          <SelectTrigger className="w-56" aria-label={st("grades.term")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{st("grades.allTerms")}</SelectItem>
            {(terms.data ?? []).map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-small">
          <Switch checked={includeFormative} onCheckedChange={setIncludeFormative} />
          {st("grades.includeFormative")}
        </label>
      </div>
      <InfoNote className="mb-4">{st("grades.officialNote")}</InfoNote>

      {grades.isPending ? (
        <LoadingCards />
      ) : grades.isError ? (
        <QueryError onRetry={() => grades.refetch()} />
      ) : official.length === 0 ? (
        <Card>
          <EmptyState
            icon={<GraduationCap />}
            title={st("grades.emptyTitle")}
            description={(subjects.data ?? []).length ? st("grades.empty") : st("grades.needSubjects")}
            actions={
              (subjects.data ?? []).length ? (
                <Button leadingIcon={<Plus />} onClick={() => setEditing("new")}>
                  {st("grades.add")}
                </Button>
              ) : (
                <Button asChild variant="outline">
                  <Link href="/subjects">{st("grades.addSubjects")}</Link>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <ul className="grid items-start gap-4 lg:grid-cols-2">
          {subjectIds.map((sid) => {
            const rows = official.filter((g) => g.subject_id === sid);
            const avg = weightedAverage(toEntries(rows, excluded), options(sid));
            const goal = (goals.data ?? []).find((g) => g.subject_id === sid && g.status === "active" && g.target_value !== null);
            const subject = subjectById.get(sid);
            return (
              <li key={sid}>
                <Card className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <SubjectLabel subject={subject} className="text-body-lg font-semibold" />
                    <div className="text-right">
                      <p className="text-[26px] font-semibold tabular-nums leading-none">{fmtAvg(avg.average, locale)}</p>
                      <p className="text-caption text-foreground-muted">
                        {avg.rounded !== null ? st("grades.rounded", { value: avg.rounded }) : st("grades.noCounted")} · {st("grades.counted", { count: avg.count })}
                      </p>
                    </div>
                  </div>
                  {goal && avg.average !== null ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-caption">
                        <span>{st("grades.goal", { target: goal.target_value! })}</span>
                        <span>{avg.average >= goal.target_value! ? st("grades.goalReached") : st("grades.goalGap", { gap: fmtAvg(goal.target_value! - avg.average, locale) })}</span>
                      </div>
                      <ProgressBar value={Math.min(100, (avg.average / goal.target_value!) * 100)} label={st("grades.goalProgress")} tone={avg.average >= goal.target_value! ? "success" : "primary"} />
                    </div>
                  ) : null}
                  <ul className="divide-y divide-border text-small">
                    {rows.map((g) => {
                      const isExcluded = excluded.has(g.id);
                      const formative = gradeKind(g.category) === "formative";
                      return (
                        <li key={g.id} className={cn("flex items-center gap-2 py-1.5", isExcluded && "opacity-50")}>
                          <span className="w-14 shrink-0 font-semibold tabular-nums">
                            {g.value !== null ? `${Number(g.value)}${g.grading_system === "percentage" ? "%" : ""}` : g.raw_value}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{g.title || st(`grades.categories.${categoryKey(g.category)}`)}</span>
                          {formative ? <Badge variant="outline">{st("grades.formative")}</Badge> : null}
                          {g.weight !== null && Number(g.weight) !== 1 ? <Badge variant="neutral">×{Number(g.weight)}</Badge> : null}
                          {isExcluded ? <Badge variant="warning">{st("grades.excluded")}</Badge> : null}
                          <span className="w-16 text-right text-caption text-foreground-muted">{fmt.dateOnly(g.graded_on as IsoDate, "short")}</span>
                          <IconButton size="sm" label={isExcluded ? st("grades.include") : st("grades.exclude")} onClick={() => toggle(g.id)} aria-pressed={isExcluded}>
                            <EyeOff />
                          </IconButton>
                          <IconButton size="sm" label={st("common.actions.edit")} onClick={() => setEditing(g)}>
                            <Pencil />
                          </IconButton>
                          <IconButton size="sm" label={st("common.actions.delete")} onClick={() => setRemoving(g)}>
                            <Trash2 />
                          </IconButton>
                        </li>
                      );
                    })}
                  </ul>
                  {avg.byCategory.length ? (
                    <p className="text-caption text-foreground-muted">
                      {avg.byCategory.map((c) => `${st(`grades.categories.${categoryKey(c.categoryId === "__uncategorised" ? null : c.categoryId)}`)} ${c.average} (×${c.weight})`).join(" · ")}
                    </p>
                  ) : null}
                  {subject ? (
                    <Button size="sm" variant="ghost" leadingIcon={<Scale />} onClick={() => setWeightsFor(subject)}>
                      {st("grades.weights")}
                    </Button>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <GradeSimulator
        subjects={(subjects.data ?? []).filter((s) => subjectIds.includes(s.id))}
        official={official}
        excluded={excluded}
        options={options}
        goals={goals.data ?? []}
      />

      {editing ? (
        <GradeDialog
          grade={editing === "new" ? null : editing}
          subjects={subjects.data ?? []}
          terms={terms.data ?? []}
          defaultTermId={termId === ALL ? null : termId}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            await run(() => (editing === "new" ? createGrade(db, values) : updateGrade(db, editing.id, values)), "grades.saved");
            setEditing(null);
          }}
        />
      ) : null}
      {weightsFor ? (
        <WeightsDialog
          subject={weightsFor}
          termId={termId === ALL ? null : termId}
          current={categoriesFor(weights.data ?? [], weightsFor.id, termId === ALL ? null : termId)}
          onClose={() => setWeightsFor(null)}
          onSave={async (category, weight) => {
            await run(() => upsertGradeWeight(db, { subject_id: weightsFor.id, term_id: termId === ALL ? null : termId, category, weight }), "grades.weightSaved");
          }}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title={st("grades.deleteTitle")}
        confirmLabel={st("common.actions.delete")}
        cancelLabel={st("common.actions.cancel")}
        onConfirm={async () => {
          if (removing) await run(() => deleteGrade(db, removing.id), "grades.deleted");
          setRemoving(null);
        }}
      />
    </div>
  );
}

const categoryKey = (c: string | null) => (c && (GRADE_CATEGORIES as readonly string[]).includes(c) ? c : c ? "custom" : "none");

function GradeDialog({
  grade,
  subjects,
  terms,
  defaultTermId,
  onClose,
  onSave,
}: {
  grade: GradeRow | null;
  subjects: readonly SubjectRow[];
  terms: readonly { id: string; name: string }[];
  defaultTermId: string | null;
  onClose: () => void;
  onSave: (v: { subject_id: string; grading_system: "lv_10" | "percentage"; value: number; category: string | null; weight: number | null; graded_on: string; title: string | null; term_id: string | null; comment: string | null }) => Promise<void>;
}) {
  const st = useST();
  const now = useNow();
  const { timeZone } = useRegion();
  const [subjectId, setSubjectId] = useState<string | null>(grade?.subject_id ?? subjects.find((s) => !s.archived_at)?.id ?? null);
  const [scale, setScale] = useState<"lv_10" | "percentage">(grade?.grading_system === "percentage" ? "percentage" : "lv_10");
  const [value, setValue] = useState(grade?.value !== null && grade?.value !== undefined ? String(Number(grade.value)) : "");
  const [category, setCategory] = useState<string>(grade?.category ?? "summative_assessment");
  const [custom, setCustom] = useState(grade?.category && !(GRADE_CATEGORIES as readonly string[]).includes(grade.category) ? grade.category : "");
  const [weight, setWeight] = useState(grade?.weight !== null && grade?.weight !== undefined ? String(Number(grade.weight)) : "");
  const [date, setDate] = useState(grade?.graded_on ?? localIsoDate(now, timeZone));
  const [title, setTitle] = useState(grade?.title ?? "");
  const [termId, setTermId] = useState<string | null>(grade?.term_id ?? defaultTermId);
  const [comment, setComment] = useState(grade?.comment ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isCustom = category === "__custom__" || (custom && !(GRADE_CATEGORIES as readonly string[]).includes(category));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent closeLabel={st("common.actions.close")}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const n = Number(value.replace(",", "."));
            const err = validateGradeValue(scale, value.trim() ? n : null, null);
            if (err || !subjectId) {
              setError(err ?? "grades.errors.subjectRequired");
              return;
            }
            const w = Number(weight.replace(",", "."));
            setSaving(true);
            await onSave({
              subject_id: subjectId,
              grading_system: scale,
              value: n,
              category: isCustom ? custom.trim().slice(0, 60) || null : category,
              weight: weight.trim() && Number.isFinite(w) && w > 0 ? w : null,
              graded_on: date,
              title: title.trim() || null,
              term_id: termId,
              comment: comment.trim() || null,
            });
            setSaving(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{grade ? st("grades.edit") : st("grades.add")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={st("common2.subject")} className="sm:col-span-2">
              {(p) => <SubjectSelect id={p.id} subjects={subjects} value={subjectId} onChange={setSubjectId} allowNone={false} />}
            </Field>
            <Field label={st("grades.scale")}>
              {() => (
                <SegmentedControl aria-label={st("grades.scale")} value={scale} onValueChange={setScale} size="sm" options={[{ value: "lv_10", label: "1–10" }, { value: "percentage", label: "%" }]} />
              )}
            </Field>
            <Field label={st("grades.value")} error={error ? st(error) : undefined}>
              <Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={scale === "lv_10" ? "1–10" : "0–100"} />
            </Field>
            <Field label={st("grades.category")} hint={st("grades.categoryHint")}>
              {(p) => (
                <Select value={isCustom ? "__custom__" : category} onValueChange={setCategory}>
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GRADE_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {st(`grades.categories.${c}`)}
                      </SelectItem>
                    ))}
                    <SelectItem value="__custom__">{st("grades.categories.custom")}</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            {isCustom ? (
              <Field label={st("grades.customCategory")}>
                <Input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60} />
              </Field>
            ) : (
              <Field label={st("grades.weight")} hint={st("grades.weightHint")}>
                <Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="1" />
              </Field>
            )}
            <Field label={st("grades.date")}>
              <DateInput value={date} onValueChange={setDate} />
            </Field>
            <Field label={st("grades.term")}>
              {(p) => (
                <Select value={termId ?? NONE} onValueChange={(v) => setTermId(v === NONE ? null : v)}>
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{st("common.states.none")}</SelectItem>
                    {terms.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={st("grades.titleField")} className="sm:col-span-2">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </Field>
            <Field label={st("grades.comment")} className="sm:col-span-2">
              <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {st("common.actions.cancel")}
            </Button>
            <Button type="submit" loading={saving}>
              {st("common.actions.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WeightsDialog({ subject, current, onClose, onSave }: { subject: SubjectRow; termId: string | null; current: { id: string; weight: number }[]; onClose: () => void; onSave: (category: string, weight: number) => Promise<void> }) {
  const st = useST();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(current.map((c) => [c.id, String(c.weight)])));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent closeLabel={st("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{st("grades.weightsFor", { subject: subject.name })}</DialogTitle>
        </DialogHeader>
        <p className="text-small text-foreground-secondary">{st("grades.weightsExplain")}</p>
        <ul className="space-y-2">
          {GRADE_CATEGORIES.map((c) => (
            <li key={c} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 text-small">{st(`grades.categories.${c}`)}</span>
              <Input className="w-24" inputMode="decimal" value={values[c] ?? ""} placeholder="—" onChange={(e) => setValues((v) => ({ ...v, [c]: e.target.value }))} aria-label={st("grades.weight")} />
              <Button
                size="sm"
                variant="outline"
                disabled={!(Number(values[c]) > 0 && Number(values[c]) <= 100)}
                onClick={() => void onSave(c, Number(values[c]))}
              >
                {st("common.actions.save")}
              </Button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>{st("common.actions.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Simulations are kept apart from official results and are never saved as real grades. */
function GradeSimulator({
  subjects,
  official,
  excluded,
  options,
  goals,
}: {
  subjects: readonly SubjectRow[];
  official: readonly GradeRow[];
  excluded: ReadonlySet<string>;
  options: (subjectId: string) => GradeOptions;
  goals: readonly { subject_id: string | null; target_value: number | null; status: string }[];
}) {
  const st = useST();
  const locale = useLocale();
  const [picked, setPicked] = useState<string | null>(null);
  const subjectId = picked && subjects.some((s) => s.id === picked) ? picked : (subjects[0]?.id ?? null);
  const setSubjectId = setPicked;
  const [hypo, setHypo] = useState<{ value: string; weight: string }[]>([]);
  const goal = goals.find((g) => g.subject_id === subjectId && g.status === "active" && g.target_value !== null);
  const [target, setTarget] = useState<string>("");
  const [upcoming, setUpcoming] = useState("1");
  const [upWeight, setUpWeight] = useState("1");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when the subject changes
    setHypo([]);
    setTarget(goal?.target_value ? String(goal.target_value) : "");
  }, [subjectId, goal?.target_value]);

  if (!subjects.length || !subjectId) return null;
  const entries = toEntries(official.filter((g) => g.subject_id === subjectId), excluded);
  const opts = options(subjectId);
  const hypothetical: GradeEntry[] = hypo
    .map((h, i) => ({ id: `h${i}`, value: Number(h.value.replace(",", ".")), scale: "lv_10" as const, weight: Number(h.weight) > 0 ? Number(h.weight) : 1 }))
    .filter((h) => h.value >= 1 && h.value <= 10);
  const sim = simulateAverage(entries, hypothetical, opts);
  const t = Number(target.replace(",", "."));
  const count = Math.max(1, Math.min(10, Math.round(Number(upcoming) || 1)));
  const w = Number(upWeight) > 0 ? Number(upWeight) : 1;
  const required = t >= 1 && t <= 10 ? requiredGradeForTarget(t, [...entries, ...hypothetical], Array.from({ length: count }, () => ({ weight: w })), opts) : null;
  const impact = assessmentImpact([...entries, ...hypothetical], { weight: w }, opts);

  return (
    <section className="mt-10">
      <Card className="space-y-5 border-dashed p-6">
        <div className="flex flex-wrap items-center gap-3">
          <FlaskConical aria-hidden className="size-5 text-secondary-text" />
          <h2 className="text-h4 font-semibold">{st("grades.simulator.title")}</h2>
          <Badge variant="secondary">{st("grades.simulationBadge")}</Badge>
          <div className="ml-auto w-56">
            <SubjectSelect subjects={subjects} value={subjectId} onChange={setSubjectId} allowNone={false} />
          </div>
        </div>
        <p className="text-small text-foreground-secondary">{st("grades.simulator.disclaimer")}</p>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-small font-semibold">{st("grades.simulator.addHypothetical")}</h3>
            <ul className="space-y-2">
              {hypo.map((h, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Input className="w-24" inputMode="decimal" value={h.value} placeholder="1–10" aria-label={st("grades.value")} onChange={(e) => setHypo((cur) => cur.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                  <span className="text-caption text-foreground-muted">×</span>
                  <Input className="w-20" inputMode="decimal" value={h.weight} aria-label={st("grades.weight")} onChange={(e) => setHypo((cur) => cur.map((x, j) => (j === i ? { ...x, weight: e.target.value } : x)))} />
                  <IconButton size="sm" label={st("common.actions.remove")} onClick={() => setHypo((cur) => cur.filter((_, j) => j !== i))}>
                    <X />
                  </IconButton>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="outline" leadingIcon={<Plus />} onClick={() => setHypo((cur) => [...cur, { value: "", weight: "1" }])}>
              {st("grades.simulator.addHypothetical")}
            </Button>
            <div className="grid grid-cols-2 gap-3 rounded-control bg-background-secondary p-3 text-small">
              <div>
                <p className="text-caption text-foreground-muted">{st("grades.officialAverage")}</p>
                <p className="text-[22px] font-semibold tabular-nums">{fmtAvg(sim.current.average, locale)}</p>
              </div>
              <div>
                <p className="text-caption text-foreground-muted">{st("grades.simulator.projected")}</p>
                <p className="text-[22px] font-semibold tabular-nums text-secondary-text">
                  {fmtAvg(sim.projected.average, locale)}
                  {sim.delta !== null && sim.delta !== 0 ? <span className="ml-1 text-small">({sim.delta > 0 ? "+" : ""}{sim.delta})</span> : null}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-small font-semibold">
              <Calculator aria-hidden className="size-4" /> {st("grades.requiredTitle")}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <Field label={st("grades.target")}>
                <Input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="8" />
              </Field>
              <Field label={st("grades.upcomingCount")}>
                <Input inputMode="numeric" value={upcoming} onChange={(e) => setUpcoming(e.target.value)} />
              </Field>
              <Field label={st("grades.weight")}>
                <Input inputMode="decimal" value={upWeight} onChange={(e) => setUpWeight(e.target.value)} />
              </Field>
            </div>
            {required ? (
              <p className="rounded-control bg-background-secondary p-3 text-small">
                {required.alreadyAchieved
                  ? st("grades.alreadyAchieved", { target: t })
                  : required.achievable
                    ? st("grades.simulator.needed", { grade: required.requiredGrade!, target: t, count })
                    : st("grades.unreachable", { target: t })}
              </p>
            ) : (
              <p className="text-caption text-foreground-muted">{st("grades.enterTarget")}</p>
            )}
            {goal ? <p className="text-caption text-foreground-muted">{st("grades.goalFromSettings", { target: goal.target_value! })}</p> : null}
            <h3 className="pt-2 text-small font-semibold">{st("grades.impactTitle")}</h3>
            <div className="grid grid-cols-5 gap-1 text-center text-caption sm:grid-cols-10">
              {impact.map((row) => (
                <div key={row.grade} className={cn("rounded-control border border-border p-1.5", required?.requiredGrade === row.grade && "border-secondary bg-secondary-soft")}>
                  <p className="font-semibold">{row.grade}</p>
                  <p className="tabular-nums text-foreground-muted">{fmtAvg(row.projectedAverage, locale)}</p>
                </div>
              ))}
            </div>
            <p className="text-caption text-foreground-muted">{st("grades.impactHint")}</p>
          </div>
        </div>
      </Card>
    </section>
  );
}
