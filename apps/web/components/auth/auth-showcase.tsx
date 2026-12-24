import { CalendarClock, ListChecks, Sparkles } from "lucide-react";
import type { Translate } from "@/lib/i18n/core";

/**
 * Right-hand panel of the auth layout. Purely illustrative: shows the three questions Zerrlo
 * answers and a stylised planner preview. No statistics, ratings or user counts.
 */
export function AuthShowcase({ t }: { t: Translate }) {
  const questions = [
    { Icon: ListChecks, title: t("auth.panel.q1"), body: t("auth.panel.q1Body") },
    { Icon: CalendarClock, title: t("auth.panel.q2"), body: t("auth.panel.q2Body") },
    { Icon: Sparkles, title: t("auth.panel.q3"), body: t("auth.panel.q3Body") },
  ];
  return (
    <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-[28px] bg-[#0B1020] p-10 ring-1 ring-white/[0.06] text-[#F5F7FF] xl:p-14">
      {/* Ambient brand light */}
      <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 h-[520px] w-[520px] rounded-full bg-[#635BFF] opacity-40 blur-[120px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 h-[420px] w-[420px] rounded-full bg-[#58C4FF] opacity-20 blur-[120px]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse at 70% 20%, black 0%, transparent 70%)",
        }}
      />

      <div className="relative">
        <p className="text-sm font-medium tracking-wide text-[#B8A5FF]">{t("auth.panel.eyebrow")}</p>
        <h2 className="mt-4 max-w-md text-[44px] font-semibold leading-[1.05] tracking-[-0.03em]">{t("common.tagline")}</h2>
        <p className="mt-4 max-w-md text-[17px] leading-relaxed text-[#A0ABC3]">{t("common.supportingTagline")}</p>
      </div>

      <PlannerPreview t={t} />

      <ul className="relative grid gap-5 xl:grid-cols-3">
        {questions.map(({ Icon, title, body }) => (
          <li key={title} className="space-y-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/[0.07] ring-1 ring-white/10">
              <Icon aria-hidden className="h-[18px] w-[18px] text-[#B8A5FF]" />
            </span>
            <p className="text-[15px] font-medium">{title}</p>
            <p className="text-[13px] leading-relaxed text-[#A0ABC3]">{body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PlannerPreview({ t }: { t: Translate }) {
  const rows = [
    { time: "08:30", label: "Matemātika", kind: t("auth.panel.previewLesson"), color: "#635BFF" },
    { time: "10:15", label: "Latviešu valoda", kind: t("auth.panel.previewLesson"), color: "#36D399" },
    { time: "16:00", label: "Bioloģija", kind: t("auth.panel.previewStudy"), color: "#58C4FF", highlight: true },
    { time: "18:30", label: "Fizika", kind: t("auth.panel.previewDue"), color: "#FF5964" },
  ];
  return (
    <figure aria-label={t("auth.panel.previewLabel")} className="relative mx-auto my-10 w-full max-w-[420px]">
      <div className="absolute -inset-px rounded-[22px] bg-gradient-to-b from-white/20 to-white/0" aria-hidden />
      <div className="relative rounded-[22px] bg-[#151C31]/90 p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] ring-1 ring-white/10 backdrop-blur">
        <div className="mb-4 flex items-center justify-between">
          <span className="text-sm font-semibold">{t("auth.panel.previewToday")}</span>
          <span className="flex gap-1" aria-hidden>
            <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
            <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
            <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
          </span>
        </div>
        <ol className="space-y-2">
          {rows.map((r) => (
            <li
              key={r.time}
              className={
                r.highlight
                  ? "flex items-center gap-3 rounded-xl bg-[#635BFF]/15 px-3 py-2.5 ring-1 ring-[#635BFF]/40"
                  : "flex items-center gap-3 rounded-xl px-3 py-2.5"
              }
            >
              <span className="w-11 text-xs tabular-nums text-[#A0ABC3]">{r.time}</span>
              <span className="h-8 w-1 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.label}</span>
                <span className="block text-xs text-[#A0ABC3]">{r.kind}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
