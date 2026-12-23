import "server-only";

import { createAiProvider, loadAiConfig } from "@syllo/ai";
import { getIntegrationCatalog, type IntegrationCatalogEntry } from "@syllo/integrations";

export type IntegrationStatus = Pick<IntegrationCatalogEntry, "id" | "category" | "availability" | "reason" | "nameKey" | "descriptionKey" | "direction">;

/**
 * Honest availability of every integration for the web, from the @syllo/integrations registry.
 * Image import additionally needs the AI provider on this server.
 */
export function integrationStatuses(): IntegrationStatus[] {
  const ai = createAiProvider(loadAiConfig(process.env)) !== null;
  return getIntegrationCatalog(process.env, { platform: "web" }).map((e) => {
    const base = { id: e.id, category: e.category, availability: e.availability, reason: e.reason, nameKey: e.nameKey, descriptionKey: e.descriptionKey, direction: e.direction };
    if (!ai && e.id === "screenshot_import") return { ...base, availability: "requires_configuration" as const, reason: { key: "ai.states.notConfigured" } };
    return base;
  });
}
