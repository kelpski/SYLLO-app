import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AnimatedCheck,
  Button,
  clampProgress,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Field,
  IconButton,
  Input,
  ProgressRing,
  SegmentedControl,
  SubjectChip,
  ToastProvider,
  useToast,
} from "../src";

describe("cn", () => {
  it("merges conflicting utilities but keeps custom type scale + colour", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(cn("text-body text-foreground")).toBe("text-body text-foreground");
    expect(cn("text-body", "text-h1")).toBe("text-h1");
    expect(cn("rounded-card", "rounded-control")).toBe("rounded-control");
  });
});

describe("Button", () => {
  it("renders, handles clicks and defaults to type=button", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("type", "button");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("is disabled and busy while loading", async () => {
    const onClick = vi.fn();
    render(
      <Button loading loadingText="Saving…" onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Saving…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("supports asChild", () => {
    render(
      <Button asChild variant="outline">
        <a href="/tasks">Tasks</a>
      </Button>,
    );
    expect(screen.getByRole("link", { name: "Tasks" })).toHaveAttribute("href", "/tasks");
  });

  it("IconButton requires an accessible label", () => {
    render(
      <IconButton label="More options">
        <svg />
      </IconButton>,
    );
    expect(screen.getByRole("button", { name: "More options" })).toBeInTheDocument();
  });
});

describe("AnimatedCheck", () => {
  it("toggles uncontrolled state and reports changes", async () => {
    const onChange = vi.fn();
    render(<AnimatedCheck label="Mark “Essay” as complete" onCheckedChange={onChange} />);
    const check = screen.getByRole("checkbox", { name: "Mark “Essay” as complete" });
    expect(check).toHaveAttribute("aria-checked", "false");
    await userEvent.click(check);
    expect(check).toHaveAttribute("aria-checked", "true");
    expect(onChange).toHaveBeenLastCalledWith(true);
    await userEvent.click(check);
    expect(check).toHaveAttribute("aria-checked", "false");
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("is keyboard operable and respects controlled value", async () => {
    function Controlled() {
      const [checked, setChecked] = useState(true);
      return <AnimatedCheck label="Done" checked={checked} onCheckedChange={setChecked} />;
    }
    render(<Controlled />);
    const check = screen.getByRole("checkbox", { name: "Done" });
    expect(check).toHaveAttribute("aria-checked", "true");
    check.focus();
    await userEvent.keyboard(" ");
    expect(check).toHaveAttribute("aria-checked", "false");
  });

  it("does nothing when disabled", async () => {
    const onChange = vi.fn();
    render(<AnimatedCheck label="Done" disabled onCheckedChange={onChange} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Done" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("ProgressRing", () => {
  it.each([
    [150, 100, "100%"],
    [-10, 0, "0%"],
    [42.4, 42.4, "42%"],
    [Number.NaN, 0, "0%"],
  ])("clamps %s → %s", (value, now, text) => {
    render(<ProgressRing value={value} label="Readiness" />);
    const ring = screen.getByRole("progressbar", { name: "Readiness" });
    expect(ring).toHaveAttribute("aria-valuenow", String(now));
    expect(ring).toHaveAttribute("aria-valuetext", text);
  });

  it("supports custom max and value text", () => {
    render(<ProgressRing value={3} max={5} label="Tasks" valueText="3 of 5" />);
    const ring = screen.getByRole("progressbar", { name: "Tasks" });
    expect(ring).toHaveAttribute("aria-valuemax", "5");
    expect(ring).toHaveAttribute("aria-valuetext", "3 of 5");
    expect(ring).toHaveTextContent("60%");
  });

  it("clampProgress handles bad max", () => {
    expect(clampProgress(50, 0)).toEqual({ value: 50, percent: 50 });
    expect(clampProgress(12, 10).percent).toBe(100);
  });
});

describe("Dialog", () => {
  it("opens, closes with the close button and with Escape", async () => {
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open</Button>
        </DialogTrigger>
        <DialogContent closeLabel="Close">
          <DialogTitle>Delete this assignment?</DialogTitle>
          <DialogDescription>This can’t be undone.</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete this assignment?" });
    expect(dialog).toHaveAccessibleDescription("This can’t be undone.");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("Toast", () => {
  function Demo({ onUndo }: { onUndo: () => void }) {
    const { toast } = useToast();
    return (
      <Button onClick={() => toast({ title: "“Essay” completed", variant: "success", undo: { label: "Undo", onUndo } })}>
        Complete
      </Button>
    );
  }

  it("shows a toast and calls the undo callback once", async () => {
    const onUndo = vi.fn();
    render(
      <ToastProvider label="Notifications" closeLabel="Close">
        <Demo onUndo={onUndo} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Complete" }));
    expect(await screen.findByText("“Essay” completed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(onUndo).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText("“Essay” completed")).not.toBeInTheDocument());
  });

  it("throws a helpful error outside the provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Demo onUndo={() => {}} />)).toThrow(/ToastProvider/);
    spy.mockRestore();
  });
});

describe("Field", () => {
  it("wires label, hint and error to the control", () => {
    render(
      <Field label="Title" hint="What needs to be done?" error="This field is required." required>
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Title" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toBeRequired();
    expect(input).toHaveAccessibleDescription("What needs to be done? This field is required.");
    expect(screen.getByRole("alert")).toHaveTextContent("This field is required.");
  });
});

describe("SegmentedControl", () => {
  it("changes value and never deselects", async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        aria-label="Calendar view"
        value="week"
        onValueChange={onChange}
        options={[
          { value: "day", label: "Day" },
          { value: "week", label: "Week" },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("radio", { name: "Day" }));
    expect(onChange).toHaveBeenCalledWith("day");
    onChange.mockClear();
    await userEvent.click(screen.getByRole("radio", { name: "Week" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SubjectChip", () => {
  it("derives a deterministic colour from the subject name", () => {
    render(<SubjectChip name="Ķīmija" />);
    const chip = screen.getByText("Ķīmija").parentElement!;
    expect(chip.style.getPropertyValue("--subject")).toBe("var(--color-subject-teal)");
  });
});

// Avoid unused import lint in some setups.
void act;
