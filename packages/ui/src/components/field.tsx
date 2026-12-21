"use client";
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { Label } from "./label";

export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
  required?: boolean;
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  /** Error message; marks the control aria-invalid and announces the message. */
  error?: ReactNode;
  required?: boolean;
  /** Visual marker after the label for required fields (e.g. "*" or t("common.states.required")). */
  requiredIndicator?: ReactNode;
  /** Visual marker for optional fields (e.g. t("common.states.optional")). */
  optionalIndicator?: ReactNode;
  id?: string;
  className?: string;
  /** A single control element (receives id/aria props) or a render function. */
  children: ReactElement<FieldControlProps> | ((props: FieldControlProps) => ReactNode);
}

/** Label + control + hint + error, wired together for screen readers. */
export function Field({ label, hint, error, required, requiredIndicator, optionalIndicator, id, className, children }: FieldProps) {
  const autoId = useId();
  const controlId = id ?? `field-${autoId}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const controlProps: FieldControlProps = {
    id: controlId,
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
    ...(error ? { "aria-invalid": true as const } : {}),
    ...(required ? { "aria-required": true as const, required: true } : {}),
  };

  const control =
    typeof children === "function"
      ? children(controlProps)
      : isValidElement(children)
        ? cloneElement(children, controlProps)
        : children;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={controlId} className="flex items-baseline gap-1">
        {label}
        {required && requiredIndicator && <span className="text-urgent-text">{requiredIndicator}</span>}
        {!required && optionalIndicator && (
          <span className="text-caption font-normal text-foreground-muted">{optionalIndicator}</span>
        )}
      </Label>
      {control}
      {hint && !error && (
        <p id={hintId} className="text-small text-foreground-secondary">
          {hint}
        </p>
      )}
      {hint && error && (
        <p id={hintId} className="sr-only">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-small font-medium text-urgent-text">
          {error}
        </p>
      )}
    </div>
  );
}
