import { expect, test, type Page } from "@playwright/test";

export const hasSupabase = Boolean(process.env.E2E_SUPABASE_URL);

/** Skip the whole file when no Supabase stack is configured. */
export function requireSupabase() {
  test.skip(!hasSupabase, "Set E2E_SUPABASE_URL (and E2E_SUPABASE_ANON_KEY) to run against a Supabase stack.");
}

export function uniqueEmail(): string {
  return `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export const PASSWORD = "violet-river-lamp-42";

/** Registers a fresh student through the real sign-up form and lands on onboarding. */
export async function signUp(page: Page, email = uniqueEmail()) {
  await page.goto("/sign-up");
  await page.getByLabel("Preferred first name").fill("Elza");
  await page.getByLabel("Birth year").fill("2009");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel(/I agree to the/).check();
  await page.getByLabel(/I have read the/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  return email;
}

/** Clicks through all onboarding steps with minimal input. */
export async function completeOnboarding(page: Page, subjects: string[] = ["Matemātika", "Bioloģija"]) {
  await page.getByRole("button", { name: /set up Zerrlo/i }).click();
  await page.getByRole("button", { name: "Continue" }).click(); // personal (name prefilled)
  for (const s of subjects) await page.getByRole("button", { name: s }).first().click();
  await expect(page.getByText(`${subjects.length} subjects selected`)).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click(); // academic
  await page.getByRole("button", { name: "Continue" }).click(); // school info
  await page.getByRole("button", { name: "Continue" }).click(); // week
  await page.getByRole("button", { name: "Continue" }).click(); // study style
  await page.getByRole("button", { name: "Continue" }).click(); // reminders
  await page.getByRole("button", { name: "Go to my overview" }).click();
  await expect(page).toHaveURL(/\/overview/);
}
