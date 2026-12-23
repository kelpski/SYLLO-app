/**
 * Home dashboard section order / visibility, stored in `user_preferences.dashboard_layout`
 * as `{ "order": [...], "hidden": [...] }` (unknown ids ignored, new sections appended,
 * other keys preserved for other clients).
 */
export const DASHBOARD_SECTIONS = [
  "overview",
  "recommendation",
  "priorities",
  "nextLesson",
  "assessments",
  "timeline",
  "quickActions",
] as const;
export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];

export interface DashboardLayout {
  order: DashboardSection[];
  hidden: DashboardSection[];
}

const isSection = (v: unknown): v is DashboardSection => typeof v === "string" && (DASHBOARD_SECTIONS as readonly string[]).includes(v);

export function resolveDashboardLayout(stored: unknown): DashboardLayout {
  const obj = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const order: DashboardSection[] = [];
  for (const id of Array.isArray(obj.order) ? obj.order : []) if (isSection(id) && !order.includes(id)) order.push(id);
  for (const id of DASHBOARD_SECTIONS) if (!order.includes(id)) order.push(id);
  const hidden = (Array.isArray(obj.hidden) ? obj.hidden : []).filter(isSection).filter((v, i, a) => a.indexOf(v) === i);
  // The overview card anchors the screen and cannot be hidden.
  return { order, hidden: hidden.filter((h) => h !== "overview") };
}

export function visibleSections(layout: DashboardLayout): DashboardSection[] {
  return layout.order.filter((s) => !layout.hidden.includes(s));
}

export function moveSection(layout: DashboardLayout, id: DashboardSection, delta: -1 | 1): DashboardLayout {
  const order = [...layout.order];
  const i = order.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return layout;
  [order[i], order[j]] = [order[j]!, order[i]!];
  return { ...layout, order };
}

export function toggleSection(layout: DashboardLayout, id: DashboardSection): DashboardLayout {
  if (id === "overview") return layout;
  return layout.hidden.includes(id)
    ? { ...layout, hidden: layout.hidden.filter((h) => h !== id) }
    : { ...layout, hidden: [...layout.hidden, id] };
}

export function serializeDashboardLayout(layout: DashboardLayout, existing: unknown): Record<string, unknown> {
  const base = existing && typeof existing === "object" && !Array.isArray(existing) ? (existing as Record<string, unknown>) : {};
  return { ...base, order: layout.order, hidden: layout.hidden };
}
