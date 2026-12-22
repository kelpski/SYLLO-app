import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@syllo/ui";

const tones = {
  info: { cls: "bg-ai-soft text-ai-text border-ai/30", Icon: Info },
  success: { cls: "bg-success-soft text-success-text border-success/30", Icon: CheckCircle2 },
  warning: { cls: "bg-warning-soft text-warning-text border-warning/40", Icon: AlertTriangle },
  error: { cls: "bg-urgent-soft text-urgent-text border-urgent/30", Icon: XCircle },
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: keyof typeof tones;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const { cls, Icon } = tones[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-3 rounded-xl border px-3.5 py-3 text-sm", cls, className)}>
      <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="space-y-0.5">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="opacity-90">{children}</div> : null}
      </div>
    </div>
  );
}
