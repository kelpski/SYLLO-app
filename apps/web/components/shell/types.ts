export interface ShellUser {
  id: string;
  email: string | null;
  displayName: string;
  initials: string;
  /** TODO(stage2): read from subscription_entitlements via @syllo/database. */
  plan: "free" | "pro";
}
