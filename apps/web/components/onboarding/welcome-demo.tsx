"use client";

import { motion } from "motion/react";
import { AnimatedCheck, Card, PriorityBadge, SubjectChip, useShouldReduceMotion } from "@syllo/ui";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

/** Illustrative, animated preview built from real UI components. Example content only. */
export function WelcomeDemo() {
  const t = useT();
  const reduce = useShouldReduceMotion();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (reduce) return;
    const id = setTimeout(() => setChecked(true), 1600);
    return () => clearTimeout(id);
  }, [reduce]);
  const rows = [
    { subject: "Matemātika", color: "indigo" as const, title: t("onboardingWeb.demo.task1"), level: "high" as const },
    { subject: "Bioloģija", color: "green" as const, title: t("onboardingWeb.demo.task2"), level: "critical" as const },
    { subject: "Angļu valoda", color: "blue" as const, title: t("onboardingWeb.demo.task3"), level: "medium" as const },
  ];
  return (
    <figure aria-label={t("onboardingWeb.demo.label")} className="relative mx-auto w-full max-w-md">
      <div aria-hidden className="absolute -inset-8 -z-10 rounded-[40px] bg-[radial-gradient(circle_at_30%_20%,var(--color-primary-soft),transparent_60%)]" />
      <Card variant="elevated" padding="md" className="space-y-3">
        <p className="text-caption font-semibold uppercase tracking-wide text-foreground-muted">{t("common.time.today")}</p>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <motion.li
              key={r.title}
              initial={reduce ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduce ? 0 : 0.25 + i * 0.18, type: "spring", stiffness: 260, damping: 26 }}
              className="flex items-center gap-3 rounded-[12px] border border-border bg-card px-3 py-2.5"
            >
              <AnimatedCheck checked={i === 0 && checked} label={r.title} size="sm" color={`var(--color-subject-${r.color})`} tabIndex={-1} />
              <div className="min-w-0 flex-1">
                <p className={`truncate text-small font-medium ${i === 0 && checked ? "text-foreground-muted line-through" : ""}`}>{r.title}</p>
                <SubjectChip name={r.subject} color={r.color} />
              </div>
              <PriorityBadge level={r.level} label={t(`priority.levels.${r.level}`)} variant="dot" />
            </motion.li>
          ))}
        </ul>
      </Card>
      <figcaption className="mt-3 text-center text-caption text-foreground-muted">{t("onboardingWeb.demo.caption")}</figcaption>
    </figure>
  );
}
