import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Enums, Tables, TablesInsert, TablesUpdate } from "./types";
export type { Database, Json } from "./types";

/** A Supabase client typed with the Syllo schema. Works in browsers, React Native and on the server. */
export type SylloClient = SupabaseClient<Database>;

export type PublicTableName = keyof Database["public"]["Tables"];
export type Row<T extends PublicTableName> = Tables<T>;
export type Insert<T extends PublicTableName> = TablesInsert<T>;
export type Update<T extends PublicTableName> = TablesUpdate<T>;
export type DbEnum<E extends keyof Database["public"]["Enums"]> = Enums<E>;

// ── Accounts & settings ──────────────────────────────────────────────────────
export type ProfileRow = Row<"profiles">;
export type ProfileUpdate = Update<"profiles">;
export type UserPreferencesRow = Row<"user_preferences">;
export type UserPreferencesUpdate = Update<"user_preferences">;
export type NotificationPreferenceRow = Row<"notification_preferences">;
export type NotificationPreferenceUpdate = Update<"notification_preferences">;
export type ConsentRecordRow = Row<"consent_records">;
export type ConsentRecordInsert = Insert<"consent_records">;
export type DeviceTokenRow = Row<"device_tokens">;

// ── Academic structure ──────────────────────────────────────────────────────
export type AcademicTermRow = Row<"academic_terms">;
export type AcademicTermInsert = Insert<"academic_terms">;
export type SubjectRow = Row<"subjects">;
export type SubjectInsert = Insert<"subjects">;
export type SubjectUpdate = Update<"subjects">;
export type AssessmentRow = Row<"assessments">;
export type AssessmentInsert = Insert<"assessments">;
export type AssessmentUpdate = Update<"assessments">;

// ── Tasks ───────────────────────────────────────────────────────────────────
export type TaskRow = Row<"tasks">;
export type TaskInsert = Insert<"tasks">;
export type TaskUpdate = Update<"tasks">;
export type TaskSubtaskRow = Row<"task_subtasks">;
export type TaskSubtaskInsert = Insert<"task_subtasks">;
export type TaskSubtaskUpdate = Update<"task_subtasks">;
export type TaskAttachmentRow = Row<"task_attachments">;
export type TaskAttachmentInsert = Insert<"task_attachments">;
export type TaskDependencyRow = Row<"task_dependencies">;
export type TaskHistoryRow = Row<"task_history">;
export type TaskSourceRow = Row<"task_sources">;

// ── Calendar & planning ─────────────────────────────────────────────────────
export type CalendarEventRow = Row<"calendar_events">;
export type CalendarEventInsert = Insert<"calendar_events">;
export type CalendarEventUpdate = Update<"calendar_events">;
export type RecurringEventRow = Row<"recurring_events">;
export type RecurringEventInsert = Insert<"recurring_events">;
export type RecurringEventUpdate = Update<"recurring_events">;
export type CalendarConnectionRow = Row<"calendar_connections">;
export type SchoolLessonRow = Row<"school_lessons">;
export type SchoolLessonInsert = Insert<"school_lessons">;
export type SchoolLessonUpdate = Update<"school_lessons">;
export type AvailabilityRuleRow = Row<"availability_rules">;
export type AvailabilityRuleInsert = Insert<"availability_rules">;
export type StudySessionRow = Row<"study_sessions">;
export type StudySessionInsert = Insert<"study_sessions">;
export type StudySessionUpdate = Update<"study_sessions">;
export type StudyPlanRow = Row<"study_plans">;
export type StudyPlanVersionRow = Row<"study_plan_versions">;
export type PackingItemRow = Row<"packing_items">;
export type PackingItemInsert = Insert<"packing_items">;

// ── Grades & goals ──────────────────────────────────────────────────────────
export type GradeRow = Row<"grades">;
export type GradeInsert = Insert<"grades">;
export type GradeUpdate = Update<"grades">;
export type GradeWeightRow = Row<"grade_weights">;
export type GradeWeightInsert = Insert<"grade_weights">;
export type AcademicGoalRow = Row<"academic_goals">;

// ── Study tools ─────────────────────────────────────────────────────────────
export type FolderRow = Row<"folders">;
export type DocumentRow = Row<"documents">;
export type DocumentInsert = Insert<"documents">;
export type DocumentUpdate = Update<"documents">;
export type DocumentChunkRow = Row<"document_chunks">;
export type FlashcardDeckRow = Row<"flashcard_decks">;
export type FlashcardDeckInsert = Insert<"flashcard_decks">;
export type FlashcardDeckUpdate = Update<"flashcard_decks">;
export type FlashcardRow = Row<"flashcards">;
export type FlashcardInsert = Insert<"flashcards">;
export type FlashcardUpdate = Update<"flashcards">;
export type FlashcardReviewRow = Row<"flashcard_reviews">;
export type QuizRow = Row<"quizzes">;
export type QuizQuestionRow = Row<"quiz_questions">;
export type QuizAttemptRow = Row<"quiz_attempts">;
export type QuizAnswerRow = Row<"quiz_answers">;

// ── AI, imports, integrations ───────────────────────────────────────────────
export type AiConversationRow = Row<"ai_conversations">;
export type AiConversationInsert = Insert<"ai_conversations">;
export type AiMessageRow = Row<"ai_messages">;
export type AiActionLogRow = Row<"ai_action_logs">;
export type AiUsageRow = Row<"ai_usage">;
export type ImportBatchRow = Row<"import_batches">;
export type ImportBatchInsert = Insert<"import_batches">;
export type ImportBatchUpdate = Update<"import_batches">;
export type ImportCandidateRow = Row<"import_candidates">;
export type ImportCandidateUpdate = Update<"import_candidates">;
export type SchoolConnectionRow = Row<"school_connections">;
export type SyncLogRow = Row<"sync_logs">;

// ── Notifications & billing ─────────────────────────────────────────────────
export type NotificationRow = Row<"notifications">;
export type SubscriptionRow = Row<"subscriptions">;
export type SubscriptionEntitlementRow = Row<"subscription_entitlements">;
export type FeedbackInsert = Insert<"feedback">;
