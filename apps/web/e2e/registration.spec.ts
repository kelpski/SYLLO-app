import { expect, test } from "@playwright/test";
import { requireSupabase, signUp } from "./helpers";

requireSupabase();

test("a new student can register and is sent to onboarding", async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole("heading", { name: /make school easier/i })).toBeVisible();
});

test("weak passwords are rejected with a clear message", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Password", { exact: true }).fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(/too common/i)).toBeVisible();
});
