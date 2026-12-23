import {
  BarChart3,
  BookOpen,
  CalendarDays,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  Plug,
  Settings,
  Sparkles,
  Timer,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  /** i18n key under `nav.` */
  key: string;
  icon: LucideIcon;
  section: "plan" | "study" | "insights" | "system";
  /** Shown in the mobile bottom bar. */
  mobile?: boolean;
  /** Extra search terms for the command palette (both languages). */
  keywords?: string[];
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/overview", key: "overview", icon: LayoutDashboard, section: "plan", mobile: true, keywords: ["home", "today", "sākums", "šodien"] },
  { href: "/calendar", key: "calendar", icon: CalendarDays, section: "plan", mobile: true, keywords: ["schedule", "timetable", "grafiks", "stundas"] },
  { href: "/assignments", key: "assignments", icon: ListChecks, section: "plan", mobile: true, keywords: ["homework", "tasks", "mājasdarbi", "uzdevumi"] },
  { href: "/assistant", key: "assistant", icon: Sparkles, section: "plan", mobile: true, keywords: ["ai", "chat", "help", "palīgs"] },
  { href: "/subjects", key: "subjects", icon: BookOpen, section: "study", keywords: ["courses", "grades", "priekšmeti", "atzīmes"] },
  { href: "/study-materials", key: "materials", icon: FolderOpen, section: "study", keywords: ["notes", "files", "flashcards", "piezīmes", "faili"] },
  { href: "/exam-prep", key: "examPrep", icon: GraduationCap, section: "study", keywords: ["test", "revision", "eksāmens", "pārbaudes darbs"] },
  { href: "/focus", key: "focus", icon: Timer, section: "study", keywords: ["pomodoro", "timer", "taimeris"] },
  { href: "/analytics", key: "analytics", icon: BarChart3, section: "insights", keywords: ["stats", "progress", "statistika"] },
  { href: "/integrations", key: "integrations", icon: Plug, section: "insights", keywords: ["e-klase", "google", "calendar", "eklase"] },
  { href: "/settings", key: "settings", icon: Settings, section: "system", keywords: ["account", "profile", "privacy", "konts", "privātums"] },
];

export function activeNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
}
