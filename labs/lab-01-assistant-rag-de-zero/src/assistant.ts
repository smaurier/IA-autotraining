import type { Budget } from "./costs";
import type { VectorIndex } from "./vector-index";
import type { AssistantConfig, AssistantResult, LanguageModel } from "./types";

export interface AssistantDeps {
  model: LanguageModel;
  index: VectorIndex;
  /** surcharge partielle de DEFAULT_CONFIG */
  config?: Partial<AssistantConfig>;
  /** à défaut : `new Budget(config.budgetUsd)` */
  budget?: Budget;
}

export interface Assistant {
  ask(question: string): Promise<AssistantResult>;
  readonly budget: Budget;
}

/**
 * Le pipeline d'un tour, dans CET ordre (l'ordre est une décision, cf. module 20 §2.4) :
 *  1. checkInput           -> sinon status "blocked", BLOCKED_MESSAGE, le modèle n'est PAS appelé
 *  2. index.search + filterHits (config.k, config.threshold)
 *                          -> aucun hit : status "refused", reason "no_source", REFUSAL_MESSAGE,
 *                             le modèle n'est PAS appelé
 *  3. routeModel, buildPrompt, estimation du pire coût (tokens du prompt + config.maxOutputTokens)
 *                          -> pas dans le budget : status "over_budget", OVER_BUDGET_MESSAGE,
 *                             le modèle n'est PAS appelé
 *  4. model.complete({ tier, system, user }) ; coût réel = tokens estimés du prompt et de la
 *     réponse ; il est enregistré dans le budget
 *  5. verifyCitations (contre les ids des hits gardés) : pas ok -> status "refused",
 *     reason "unverified_citations", REFUSAL_MESSAGE, sources [] (le coût reste facturé)
 *  6. sinon status "answered", answer = texte du modèle, sources = ids cités
 * Les résultats sans appel au modèle ont inputTokens, outputTokens, costUsd à 0 et sources [].
 */
export function createAssistant(deps: AssistantDeps): Assistant {
  throw new Error("TODO createAssistant");
}
