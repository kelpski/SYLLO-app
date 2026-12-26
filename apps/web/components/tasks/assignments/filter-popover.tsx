"use client";

import type { SubjectRow } from "@syllo/database";
import { PRIORITY_LEVELS, TASK_TYPES, type PriorityLevel, type TaskType } from "@syllo/types";
import { Badge, Button, Checkbox, Popover, PopoverContent, PopoverTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SubjectDot, Switch } from "@syllo/ui";
import { Filter } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { EMPTY_FILTERS, type TaskFilters } from "@/lib/tasks/filters";

export function FilterPopover({ filters, onChange, subjects, count }: { filters: TaskFilters; onChange: (f: TaskFilters) => void; subjects: SubjectRow[]; count: number }) {
  const t = useT();
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" leadingIcon={<Filter />}>
          {t("common.actions.filter")}
          {count ? <Badge variant="primary">{count}</Badge> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[70vh] w-80 space-y-4 overflow-y-auto">
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.subject")}</legend>
          {subjects.length === 0 ? <p className="text-small text-foreground-muted">{t("subjectsPage.emptyTitle")}</p> : null}
          {subjects.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-small">
              <Checkbox checked={filters.subjectIds.includes(s.id)} onCheckedChange={() => onChange({ ...filters, subjectIds: toggle(filters.subjectIds, s.id) })} />
              <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.priority")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {PRIORITY_LEVELS.map((p: PriorityLevel) => (
              <Button key={p} size="sm" variant={filters.priorities.includes(p) ? "primary" : "outline"} aria-pressed={filters.priorities.includes(p)} onClick={() => onChange({ ...filters, priorities: toggle(filters.priorities, p) })}>
                {t(`priority.levels.${p}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.type")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {TASK_TYPES.map((type: TaskType) => (
              <Button key={type} size="sm" variant={filters.types.includes(type) ? "primary" : "outline"} aria-pressed={filters.types.includes(type)} onClick={() => onChange({ ...filters, types: toggle(filters.types, type) })}>
                {t(`tasks.types.${type}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.dueDate")}</legend>
          <Select value={filters.due} onValueChange={(v) => onChange({ ...filters, due: v as TaskFilters["due"] })}>
            <SelectTrigger aria-label={t("tasks.fields.dueDate")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{t("tasksPage.due.any")}</SelectItem>
              <SelectItem value="with">{t("tasksPage.due.with")}</SelectItem>
              <SelectItem value="without">{t("tasksPage.due.without")}</SelectItem>
            </SelectContent>
          </Select>
        </fieldset>
        <label className="flex items-center justify-between gap-2 text-small">
          {t("tasksPage.assessmentsOnly")}
          <Switch checked={filters.assessmentsOnly} onCheckedChange={(c) => onChange({ ...filters, assessmentsOnly: c })} />
        </label>
        <Button variant="ghost" size="sm" fullWidth onClick={() => onChange({ ...EMPTY_FILTERS, query: filters.query })}>
          {t("common.actions.reset")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
