import { Calendar, Clock } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";
import { Input } from "./input";

export interface DateInputProps extends Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "defaultValue"> {
  /** ISO date "YYYY-MM-DD" (date-only — never convert deadlines through Date). */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

/** Native date picker wrapper (locale-aware on every platform, keyboard + screen-reader friendly). */
export function DateInput({ className, onValueChange, ...props }: DateInputProps) {
  return (
    <Input
      type="date"
      leadingIcon={<Calendar />}
      className={cn("tabular-nums [&::-webkit-calendar-picker-indicator]:opacity-60", className)}
      onChange={(e) => onValueChange?.(e.currentTarget.value)}
      {...props}
    />
  );
}

export interface TimeInputProps extends Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "defaultValue"> {
  /** "HH:mm" 24-hour value. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Minute step (default 5). */
  minuteStep?: number;
}

export function TimeInput({ className, onValueChange, minuteStep = 5, ...props }: TimeInputProps) {
  return (
    <Input
      type="time"
      step={minuteStep * 60}
      leadingIcon={<Clock />}
      className={cn("tabular-nums [&::-webkit-calendar-picker-indicator]:opacity-60", className)}
      onChange={(e) => onValueChange?.(e.currentTarget.value)}
      {...props}
    />
  );
}
