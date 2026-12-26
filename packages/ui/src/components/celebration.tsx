"use client";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { useShouldReduceMotion } from "../lib/motion";

export interface CelebrationProps {
  /** e.g. t("dashboard.completion.title") */
  title: ReactNode;
  /** e.g. t("dashboard.completion.eveningSubtitle") */
  description?: ReactNode;
  children?: ReactNode;
  size?: number;
  className?: string;
}

const SPARKS = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);

/**
 * Calm "all caught up" moment: a mint check that draws itself, two soft rings that breathe out
 * once and a few small sparks. No confetti; static under reduced motion.
 */
export function Celebration({ title, description, children, size = 96, className }: CelebrationProps) {
  const reduce = useShouldReduceMotion();
  const ease = [0.16, 1, 0.3, 1] as const;
  return (
    <div role="status" className={cn("flex flex-col items-center gap-4 text-center", className)}>
      <div className="relative grid place-items-center" style={{ width: size * 1.6, height: size * 1.6 }} aria-hidden>
        {!reduce &&
          [0, 1].map((ring) => (
            <motion.span
              key={ring}
              className="absolute rounded-full border-2 border-success/40"
              style={{ width: size, height: size }}
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: [0.7, 1.55], opacity: [0, 0.7, 0] }}
              transition={{ duration: 1.1, delay: 0.25 + ring * 0.18, ease }}
            />
          ))}
        {!reduce &&
          SPARKS.map((angle, i) => (
            <motion.span
              key={`spark-${angle}`}
              className={cn("absolute size-1.5 rounded-full", i % 2 ? "bg-secondary" : "bg-ai")}
              initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
              animate={{
                x: Math.cos(angle) * size * 0.78,
                y: Math.sin(angle) * size * 0.78,
                opacity: [0, 1, 0],
                scale: [0.4, 1, 0.6],
              }}
              transition={{ duration: 0.9, delay: 0.3, ease }}
            />
          ))}
        <motion.div
          className="relative grid place-items-center rounded-full bg-success-soft"
          style={{ width: size, height: size }}
          initial={reduce ? false : { scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 18 }}
        >
          <svg viewBox="0 0 48 48" width={size * 0.56} height={size * 0.56}>
            <circle cx="24" cy="24" r="22" fill="var(--color-success)" />
            <motion.path
              d="M14.5 24.5l6.5 6.5 13-13.5"
              fill="none"
              stroke="var(--color-success-foreground)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={reduce ? { duration: 0 } : { duration: 0.42, delay: 0.18, ease }}
            />
          </svg>
        </motion.div>
      </div>
      <motion.div
        className="flex flex-col gap-1"
        initial={reduce ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.32, delay: 0.35, ease }}
      >
        <h3 className="text-h3">{title}</h3>
        {description && <p className="text-body text-foreground-secondary">{description}</p>}
      </motion.div>
      {children}
    </div>
  );
}
