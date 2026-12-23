"use client";

import { createApiClient, ApiClientError } from "@syllo/api";
import {
  getDocument,
  listDocuments,
  listFlashcardDecks,
  listFlashcards,
  listGradeWeights,
  listGrades,
  unwrap,
} from "@syllo/database";
import { useMemo } from "react";
import { useQuery } from "../data/queries";
import { useSupabase } from "../data/supabase-browser";
import {
  listAllFlashcards,
  listAllTasks,
  listAssessments,
  listAttempts,
  listChunks,
  listDocumentTaskLinks,
  listFolders,
  listQuizzes,
  listReviewsForCards,
  listSessionsBetween,
  listStudyPlans,
  getQuizWithQuestions,
  listCurrentPlanVersions,
  listSessionsForAssessments,
} from "./repo";

export const sk = {
  folders: () => ["study", "folders"] as const,
  documents: () => ["study", "documents"] as const,
  document: (id: string) => ["study", "document", id] as const,
  chunks: (id: string) => ["study", "chunks", id] as const,
  taskLinks: () => ["study", "task-links"] as const,
  decks: () => ["study", "decks"] as const,
  cards: (deckId: string) => ["study", "cards", deckId] as const,
  allCards: () => ["study", "all-cards"] as const,
  reviews: (deckId: string) => ["study", "reviews", deckId] as const,
  quizzes: () => ["study", "quizzes"] as const,
  quiz: (id: string) => ["study", "quiz", id] as const,
  attempts: () => ["study", "attempts"] as const,
  assessments: () => ["study", "assessments"] as const,
  plans: () => ["study", "plans"] as const,
  allTasks: () => ["study", "all-tasks"] as const,
  sessions: (from: string, to: string) => ["study", "sessions", from, to] as const,
  grades: () => ["study", "grades"] as const,
  gradeWeights: () => ["study", "grade-weights"] as const,
  goals: () => ["study", "goals"] as const,
  aiStatus: () => ["study", "ai-status"] as const,
  insights: () => ["study", "insights"] as const,
};

/** Invalidate every study query (root key "study"). */
export const STUDY_ROOT = "study";

export function useFolders() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.folders(), queryFn: () => listFolders(db) });
}

export function useDocuments() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.documents(), queryFn: () => listDocuments(db, { limit: 1000 }) });
}

export function useDocument(id: string) {
  const db = useSupabase();
  return useQuery({ queryKey: sk.document(id), queryFn: () => getDocument(db, id) });
}

export function useChunks(id: string, enabled = true) {
  const db = useSupabase();
  return useQuery({ queryKey: sk.chunks(id), queryFn: () => listChunks(db, id), enabled });
}

export function useDocumentTaskLinks() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.taskLinks(), queryFn: () => listDocumentTaskLinks(db) });
}

export function useDecks() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.decks(), queryFn: () => listFlashcardDecks(db) });
}

export function useCards(deckId: string | null) {
  const db = useSupabase();
  return useQuery({ queryKey: sk.cards(deckId ?? ""), queryFn: () => listFlashcards(db, deckId!), enabled: Boolean(deckId) });
}

export function useAllCards() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.allCards(), queryFn: () => listAllFlashcards(db) });
}

export function useDeckReviews(deckId: string | null, cardIds: readonly string[]) {
  const db = useSupabase();
  return useQuery({ queryKey: [...sk.reviews(deckId ?? ""), cardIds.length], queryFn: () => listReviewsForCards(db, cardIds), enabled: Boolean(deckId) && cardIds.length > 0 });
}

export function useQuizzes() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.quizzes(), queryFn: () => listQuizzes(db) });
}

export function useQuiz(id: string | null) {
  const db = useSupabase();
  return useQuery({ queryKey: sk.quiz(id ?? ""), queryFn: () => getQuizWithQuestions(db, id!), enabled: Boolean(id) });
}

export function useAttempts() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.attempts(), queryFn: () => listAttempts(db) });
}

export function useAssessments() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.assessments(), queryFn: () => listAssessments(db) });
}

export function useStudyPlans() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.plans(), queryFn: () => listStudyPlans(db) });
}

export function usePlanVersions(planIds: readonly string[]) {
  const db = useSupabase();
  return useQuery({ queryKey: [...sk.plans(), "versions", [...planIds].sort().join(",")], queryFn: () => listCurrentPlanVersions(db, planIds), enabled: planIds.length > 0 });
}

export function useLinkedSessions(assessmentIds: readonly string[], taskIds: readonly string[]) {
  const db = useSupabase();
  return useQuery({
    queryKey: ["study", "linked-sessions", [...assessmentIds].sort().join(","), [...taskIds].sort().join(",")],
    queryFn: () => listSessionsForAssessments(db, assessmentIds, taskIds),
  });
}

export function useAllTasks() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.allTasks(), queryFn: () => listAllTasks(db) });
}

export function useSessionsBetween(from: Date, to: Date) {
  const db = useSupabase();
  return useQuery({ queryKey: sk.sessions(from.toISOString(), to.toISOString()), queryFn: () => listSessionsBetween(db, from, to) });
}

export function useGrades() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.grades(), queryFn: () => listGrades(db, { includePredicted: true }) });
}

export function useGradeWeights() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.gradeWeights(), queryFn: () => listGradeWeights(db) });
}

export function useAcademicGoals() {
  const db = useSupabase();
  return useQuery({ queryKey: sk.goals(), queryFn: async () => unwrap(await db.from("academic_goals").select("*").order("created_at", { ascending: false }), "goals.list") });
}

/** Typed client for the study API routes (cookie session). */
export function useStudyApi() {
  return useMemo(() => createApiClient({ baseUrl: typeof window === "undefined" ? "http://localhost" : window.location.origin }), []);
}

export interface AiStatus {
  ai: "available" | "requires_configuration";
  vision: boolean;
}

export function useAiStatus() {
  const api = useStudyApi();
  return useQuery({ queryKey: sk.aiStatus(), queryFn: () => api.get<AiStatus>("/api/v1/study/status"), staleTime: 5 * 60_000 });
}

/** i18n key for an API failure (AI-specific keys first). */
export function apiErrorKey(error: unknown): string {
  if (error instanceof ApiClientError) {
    const key = error.details?.messageKey;
    if (typeof key === "string") return key;
    if (error.details?.reason === "no_material") return "ai.noMaterial";
    if (error.details?.reason === "no_text") return "materials.processing.no_text";
    switch (error.code) {
      case "requires_configuration":
        return "ai.states.notConfigured";
      case "rate_limited":
        return "ai.states.limitReached";
      case "network_error":
        return "errors.network.description";
      case "unauthorized":
        return "errors.sessionExpired.description";
      case "validation_failed":
        return "errors.invalid.title";
      case "not_found":
        return "errors.notFound.description";
      default:
        return "ai.states.error";
    }
  }
  return "errors.server.description";
}

export const isRequiresConfiguration = (e: unknown) => e instanceof ApiClientError && e.code === "requires_configuration";
