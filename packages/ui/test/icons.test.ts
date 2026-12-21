import * as lucide from "lucide-react";
import { PRIORITY_ICONS, SUBJECT_ICON_NAMES } from "@syllo/design-tokens";
import { describe, expect, it } from "vitest";

describe("icon names referenced by design tokens", () => {
  it.each([...SUBJECT_ICON_NAMES, ...Object.values(PRIORITY_ICONS)])("%s exists in lucide-react", (name) => {
    expect((lucide as Record<string, unknown>)[name], name).toBeTruthy();
  });
});
