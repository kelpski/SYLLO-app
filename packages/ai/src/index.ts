/**
 * @syllo/ai — SERVER-ONLY. Never import from client bundles (holds the OpenAI integration).
 */
export * from "./config";
export * from "./errors";
export * from "./provider";
export { OpenAiProvider, createOpenAiProvider, type OpenAiProviderOptions, type OpenAiClientLike } from "./openai";
export * from "./retry";
export * from "./safety";
export * from "./latvian";
export * from "./time";
export * from "./schemas";
export * from "./prompts";
export * from "./tools";
export * from "./assistant";
export * from "./smartImport";
export * from "./parseTask";
export * from "./study";
export * from "./usage";

import { isAiConfigured, type AiConfig } from "./config";
import { OpenAiProvider } from "./openai";
import type { AiProvider } from "./provider";

export type AiStatus =
  | { available: true; provider: "openai"; textModel: string; visionModel: string }
  | { available: false; reason: "not_configured"; messageKey: "ai.errors.notConfigured" };

export function getAiStatus(config: AiConfig): AiStatus {
  return isAiConfigured(config)
    ? { available: true, provider: "openai", textModel: config.textModel, visionModel: config.visionModel }
    : { available: false, reason: "not_configured", messageKey: "ai.errors.notConfigured" };
}

/** Returns the configured provider, or null when AI is not configured (show the honest state). */
export function createAiProvider(config: AiConfig): AiProvider | null {
  return isAiConfigured(config) ? new OpenAiProvider({ config }) : null;
}
