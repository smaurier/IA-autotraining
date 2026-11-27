// DONNÉ : messages et réglages par défaut. Les tests s'appuient dessus.
import type { AssistantConfig, PriceTable } from "./types";

export const REFUSAL_MESSAGE =
  "Je n'ai pas trouvé de réponse fiable dans les ressources TribuZen.";
export const BLOCKED_MESSAGE =
  "Cette demande ne peut pas être traitée telle quelle. Reformule ta question sur la parentalité.";
export const OVER_BUDGET_MESSAGE =
  "Le budget de l'assistant est épuisé pour le moment. Réessaie plus tard.";

/** USD par million de tokens. Valeurs d'exercice, pas des tarifs réels. */
export const DEFAULT_PRICES: PriceTable = {
  light: { inputPerMTok: 1, outputPerMTok: 5 },
  strong: { inputPerMTok: 3, outputPerMTok: 15 },
};

export const DEFAULT_CONFIG: AssistantConfig = {
  chunk: { size: 40, overlap: 10 },
  k: 3,
  threshold: 0.2,
  maxQuestionChars: 500,
  maxOutputTokens: 300,
  prices: DEFAULT_PRICES,
  budgetUsd: 0.05,
};

/** Mots-clés (sans accents, minuscules) qui font passer une question au modèle fort. */
export const COMPLEX_KEYWORDS = ["compar", "differ", "pourquoi", "plan", "etape"];
/** Au-delà de ce nombre de mots, la question est jugée complexe. */
export const COMPLEX_WORD_COUNT = 20;
/** Si les sources viennent d'au moins ce nombre de ressources différentes : modèle fort. */
export const COMPLEX_RESOURCE_COUNT = 3;
