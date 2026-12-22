import { expect, test } from "@playwright/test";
import { completeOnboarding, requireSupabase, signUp } from "./helpers";

requireSupabase();

test.beforeEach(async ({ page }) => {
  await signUp(page);
  await completeOnboarding(page, ["Matemātika"]);
});

test("add a subject", async ({ page }) => {
  await page.goto("/subjects");
  await page.getByRole("button", { name: "Add subject" }).first().click();
  await page.getByLabel("Name").fill("Astronomija");
  await page.getByRole("dialog").getByRole("button", { name: "Add subject" }).click();
  await expect(page.getByRole("heading", { name: "Astronomija" })).toBeVisible();
});

test("create homework and complete it with undo", async ({ page }) => {
  await page.goto("/assignments?view=all");
  await page.keyboard.press("n");
  await page.getByLabel("Title").fill("Exercises 4–12");
  await page.getByRole("dialog").getByRole("button", { name: "Add assignment" }).click();
  const check = page.getByRole("checkbox", { name: "Mark “Exercises 4–12” as complete" });
  await expect(check).toBeVisible();
  await check.click();
  await expect(page.getByText("“Exercises 4–12” completed")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("checkbox", { name: "Mark “Exercises 4–12” as complete" })).toBeVisible();
});
