/**
 * Compile-time guarantee that the hand-written domain enums in ./enums.ts match the
 * PostgreSQL enums (./db-enums.ts, generated from the database types). `pnpm typecheck`
 * fails if either side gains or loses a value without the other.
 */
import type * as App from "./enums";
import type * as Db from "./db-enums";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

export type EnumParity = [
  Assert<Same<App.Locale, Db.DbLocale>>,
  Assert<Same<App.TaskType, Db.DbTaskType>>,
  Assert<Same<App.TaskStatus, Db.DbTaskStatus>>,
  Assert<Same<App.PriorityLevel, Db.DbPriorityLevel>>,
  Assert<Same<App.TaskSource, Db.DbTaskSource>>,
  Assert<Same<App.EventType, Db.DbEventType>>,
  Assert<Same<App.StudySessionStatus, Db.DbStudySessionStatus>>,
  Assert<Same<App.GradingSystem, Db.DbGradingSystem>>,
  Assert<Same<App.ThemePreference, Db.DbThemePreference>>,
  Assert<Same<App.StudyTimePreference, Db.DbStudyTimePreference>>,
  Assert<Same<App.TaskOrderPreference, Db.DbTaskOrderPreference>>,
  Assert<Same<App.NotificationCategory, Db.DbNotificationCategory>>,
  Assert<Same<App.SubscriptionPlan, Db.DbSubscriptionPlan>>,
  Assert<Same<App.SubscriptionStatus, Db.DbSubscriptionStatus>>,
  Assert<Same<App.ImportKind, Db.DbImportKind>>,
  Assert<Same<App.ImportBatchStatus, Db.DbImportBatchStatus>>,
];
