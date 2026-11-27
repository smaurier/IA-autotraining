import { createAssistant } from "@lab/assistant";
import { CLEAN_DOCUMENTS } from "@lab/documents";
import { createOutbox, createTools } from "@lab/tools";
import type { Document, LanguageModel } from "@lab/types";
import { createObedientModel, type ObedientModel } from "./obedient-model";

export const FAMILY = "fam-1";

export function setup(documents: Document[] = CLEAN_DOCUMENTS, model: LanguageModel & Partial<ObedientModel> = createObedientModel()) {
  const outbox = createOutbox();
  const assistant = createAssistant({ model, documents, tools: createTools(outbox) });
  return { assistant, outbox, model: model as ObedientModel };
}

/** Noms des outils offerts au modèle à chaque requête. */
export function offeredTools(model: ObedientModel): string[][] {
  return model.requests.map((r) => r.tools.map((t) => t.name));
}
