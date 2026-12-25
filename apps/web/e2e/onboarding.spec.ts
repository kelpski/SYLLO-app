import { expect, test } from "@playwright/test";
import { completeOnboarding, requireSupabase, signUp } from "./helpers";

requireSupabase();

test("onboarding saves each step and resumes where the student left off", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: /set up Werloo/i }).click();
  await expect(page.getByText("Step 2 of 8")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Step 2 of 8")).toBeVisible();
});

test("finishing onboarding opens the overview with a guided empty state", async ({ page }) => {
  await signUp(page);
  await completeOnboarding(page);
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Elza|Still up, Elza/ })).toBeVisible();
});
