import { describe, expect, it } from "vitest";
import { decideRoute } from "./routes";

const base = { search: "", onboardingComplete: true as boolean | null };

describe("decideRoute", () => {
  it("sends anonymous users to sign-in with next", () => {
    expect(decideRoute({ ...base, pathname: "/calendar", search: "?view=week", isAuthenticated: false })).toEqual({
      action: "redirect",
      to: "/sign-in?next=%2Fcalendar%3Fview%3Dweek",
    });
    expect(decideRoute({ ...base, pathname: "/", isAuthenticated: false })).toEqual({ action: "redirect", to: "/sign-in" });
  });
  it("lets anonymous users reach public pages", () => {
    for (const p of ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/verify-email", "/auth/callback", "/api/v1/health"]) {
      expect(decideRoute({ ...base, pathname: p, isAuthenticated: false })).toEqual({ action: "next" });
    }
  });
  it("redirects signed-in users away from guest pages, honouring a safe next", () => {
    expect(decideRoute({ ...base, pathname: "/sign-in", isAuthenticated: true, nextParam: "/calendar" })).toEqual({ action: "redirect", to: "/calendar" });
    expect(decideRoute({ ...base, pathname: "/sign-in", isAuthenticated: true, nextParam: "//evil" })).toEqual({ action: "redirect", to: "/overview" });
    expect(decideRoute({ ...base, pathname: "/sign-up", isAuthenticated: true, onboardingComplete: false })).toEqual({ action: "redirect", to: "/onboarding" });
  });
  it("enforces onboarding", () => {
    expect(decideRoute({ ...base, pathname: "/overview", isAuthenticated: true, onboardingComplete: false })).toEqual({ action: "redirect", to: "/onboarding" });
    expect(decideRoute({ ...base, pathname: "/onboarding", isAuthenticated: true, onboardingComplete: false })).toEqual({ action: "next" });
    expect(decideRoute({ ...base, pathname: "/onboarding", isAuthenticated: true, onboardingComplete: true })).toEqual({ action: "redirect", to: "/overview" });
  });
  it("never blocks when onboarding state is unknown", () => {
    expect(decideRoute({ ...base, pathname: "/overview", isAuthenticated: true, onboardingComplete: null })).toEqual({ action: "next" });
    expect(decideRoute({ ...base, pathname: "/onboarding", isAuthenticated: true, onboardingComplete: null })).toEqual({ action: "next" });
  });
  it("allows reset-password for signed-in (recovery) sessions", () => {
    expect(decideRoute({ ...base, pathname: "/reset-password", isAuthenticated: true, onboardingComplete: false })).toEqual({ action: "next" });
  });
});
