/**
 * Canonical domain enumerations shared by the database, server and all clients.
 * The string values are persisted in PostgreSQL enums of the same name — never rename a
 * value without a migration.
 */
import { z } from "zod";

export const LOCALES = ["en", "lv"] as const;
export const localeSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof localeSchema>;

export const TASK_TYPES = [
  "homework",
  "test",
  "formative_assessment",
  "summative_assessment",
  "exam",
  "presentation",
  "research_project",
  "reading",
  "revision",
  "assignment",
  "group_project",
  "practical_work",
  "personal",
  "custom",
] as const;
export const taskTypeSchema = z.enum(TASK_TYPES);
export type TaskType = z.infer<typeof taskTypeSchema>;

/** Task types that represent an assessment the student must prepare for. */
export const ASSESSMENT_TASK_TYPES: readonly TaskType[] = [
  "test",
  "formative_assessment",
  "summative_assessment",
  "exam",
];

export const TASK_STATUSES = ["todo", "in_progress", "completed", "archived"] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const PRIORITY_LEVELS = ["critical", "high", "medium", "low"] as const;
export const priorityLevelSchema = z.enum(PRIORITY_LEVELS);
export type PriorityLevel = z.infer<typeof priorityLevelSchema>;

export const TASK_SOURCES = [
  "manual",
  "natural_language",
  "screenshot_import",
  "text_import",
  "pdf_import",
  "calendar_import",
  "eklase",
  "ai_assistant",
] as const;
export const taskSourceSchema = z.enum(TASK_SOURCES);
export type TaskSource = z.infer<typeof taskSourceSchema>;

export const EVENT_TYPES = [
  "school_lesson",
  "homework_session",
  "test_preparation",
  "personal_appointment",
  "sports_training",
  "travel",
  "break",
  "sleep",
  "work",
  "deadline",
  "custom",
] as const;
export const eventTypeSchema = z.enum(EVENT_TYPES);
export type EventType = z.infer<typeof eventTypeSchema>;

export const STUDY_SESSION_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "missed",
  "skipped",
] as const;
export const studySessionStatusSchema = z.enum(STUDY_SESSION_STATUSES);
export type StudySessionStatus = z.infer<typeof studySessionStatusSchema>;

export const GRADING_SYSTEMS = ["lv_10", "percentage", "letter_af", "pass_fail", "custom"] as const;
export const gradingSystemSchema = z.enum(GRADING_SYSTEMS);
export type GradingSystem = z.infer<typeof gradingSystemSchema>;

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export const themePreferenceSchema = z.enum(THEME_PREFERENCES);
export type ThemePreference = z.infer<typeof themePreferenceSchema>;

export const STUDY_TIME_PREFERENCES = ["morning", "afternoon", "evening", "night", "flexible"] as const;
export type StudyTimePreference = (typeof STUDY_TIME_PREFERENCES)[number];

export const TASK_ORDER_PREFERENCES = ["hard_first", "easy_first", "mixed"] as const;
export type TaskOrderPreference = (typeof TASK_ORDER_PREFERENCES)[number];

export const NOTIFICATION_CATEGORIES = [
  "morning_briefing",
  "upcoming_lesson",
  "homework_deadline",
  "assessment_reminder",
  "study_session_reminder",
  "schedule_conflict",
  "missed_study_session",
  "new_imported_assignment",
  "updated_assignment",
  "preparation_recommendation",
  "evening_summary",
  "weekly_report",
] as const;
export const notificationCategorySchema = z.enum(NOTIFICATION_CATEGORIES);
export type NotificationCategory = z.infer<typeof notificationCategorySchema>;

export const SUBSCRIPTION_PLANS = ["free", "pro"] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "in_grace_period",
  "canceled",
  "expired",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const IMPORT_KINDS = ["screenshot", "photo", "pdf", "text", "timetable", "ics", "share"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const IMPORT_BATCH_STATUSES = [
  "uploaded",
  "processing",
  "review",
  "confirmed",
  "cancelled",
  "failed",
] as const;
export type ImportBatchStatus = (typeof IMPORT_BATCH_STATUSES)[number];

export const INTEGRATION_AVAILABILITY = ["available", "requires_configuration", "planned", "unavailable"] as const;
export type IntegrationAvailability = (typeof INTEGRATION_AVAILABILITY)[number];
