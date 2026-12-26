import type { TaskView } from "@syllo/database";
import { Archive, CalendarDays, CalendarRange, CheckCheck, Layers, ListChecks, Shapes, Signal, Sun, Sunrise, TriangleAlert } from "lucide-react";
import type { GroupBy } from "@/lib/tasks/filters";

export type ViewId = TaskView | "bySubject" | "byPriority" | "byCategory";

export const VIEWS: { id: ViewId; labelKey: string; icon: typeof Sun; base: TaskView; group?: GroupBy }[] = [
  { id: "today", labelKey: "tasks.views.today", icon: Sun, base: "today" },
  { id: "tomorrow", labelKey: "tasks.views.tomorrow", icon: Sunrise, base: "tomorrow" },
  { id: "upcoming", labelKey: "tasks.views.upcoming", icon: CalendarRange, base: "upcoming" },
  { id: "overdue", labelKey: "tasks.views.overdue", icon: TriangleAlert, base: "overdue" },
  { id: "week", labelKey: "tasks.views.thisWeek", icon: CalendarDays, base: "week" },
  { id: "all", labelKey: "tasks.views.all", icon: ListChecks, base: "all" },
  { id: "bySubject", labelKey: "tasks.views.bySubject", icon: Layers, base: "all", group: "subject" },
  { id: "byPriority", labelKey: "tasks.views.byPriority", icon: Signal, base: "all", group: "priority" },
  { id: "byCategory", labelKey: "tasks.views.byCategory", icon: Shapes, base: "all", group: "category" },
  { id: "completed", labelKey: "tasks.views.completed", icon: CheckCheck, base: "completed" },
  { id: "archived", labelKey: "tasks.views.archived", icon: Archive, base: "archived" },
];

export const EMPTY_KEYS: Partial<Record<TaskView, string>> = {
  today: "tasks.empty.today",
  overdue: "tasks.empty.overdue",
  completed: "tasks.empty.completed",
  archived: "tasks.empty.archived",
  all: "tasks.empty.all",
};

export type BulkAction = { kind: "complete" } | { kind: "archive" } | { kind: "delete" } | { kind: "subject"; subjectId: string | null; label: string } | { kind: "due"; date: string | null };
