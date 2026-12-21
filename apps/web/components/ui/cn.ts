/** Joins class names, skipping falsy values. TODO(stage2): use `cn` from @syllo/ui. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
