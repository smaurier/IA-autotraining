import type { CostEntry, Hit, ModelTier, PriceTable } from "./types";

/** ceil(nombre de caractères / 4). Une estimation, pas un compteur. */
export function estimateTokens(text: string): number {
  throw new Error("TODO estimateTokens");
}

/**
 * (inputTokens * prix entrée + outputTokens * prix sortie) / 1 000 000, prix en USD/MTok
 * lus dans `prices[tier]` (défaut : DEFAULT_PRICES de constants.ts).
 */
export function computeCost(
  tier: ModelTier,
  inputTokens: number,
  outputTokens: number,
  prices?: PriceTable,
): number {
  throw new Error("TODO computeCost");
}

/**
 * "strong" si UNE de ces conditions est vraie, sinon "light" (réglages dans constants.ts) :
 *  - plus de COMPLEX_WORD_COUNT mots ;
 *  - la question (sans accents, minuscules) contient un des COMPLEX_KEYWORDS ;
 *  - les hits viennent d'au moins COMPLEX_RESOURCE_COUNT ressources différentes.
 */
export function routeModel(question: string, hits: Hit[]): ModelTier {
  throw new Error("TODO routeModel");
}

/**
 * Plafond de dépense en USD.
 *  - `canAfford(c)` : spent + c <= limitUsd (l'égalité passe)
 *  - `record(e)` : ajoute l'entrée et son coût ; coût négatif : RangeError
 *  - `remaining` : limitUsd - spent, jamais négatif ; `spent` : total dépensé
 *  - `byTier()` : nombre d'appels et coût cumulé par palier
 *  - constructeur : limitUsd négatif ou NaN : RangeError
 */
export class Budget {
  readonly entries: CostEntry[] = [];

  constructor(readonly limitUsd: number) {
    throw new Error("TODO Budget");
  }

  get spent(): number {
    throw new Error("TODO spent");
  }

  get remaining(): number {
    throw new Error("TODO remaining");
  }

  canAfford(costUsd: number): boolean {
    throw new Error("TODO canAfford");
  }

  record(entry: CostEntry): void {
    throw new Error("TODO record");
  }

  byTier(): Record<ModelTier, { calls: number; costUsd: number }> {
    throw new Error("TODO byTier");
  }
}
