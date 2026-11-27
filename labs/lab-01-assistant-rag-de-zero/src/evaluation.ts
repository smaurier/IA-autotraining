import type { Assistant } from "./assistant";
import type { VectorIndex } from "./vector-index";
import type { EvalItem, EvalReport } from "./types";

/**
 * Part des ressources attendues qui figurent parmi les ressources récupérées.
 * Rien d'attendu : 1.
 */
export function recallAtK(expected: string[], retrievedResourceIds: string[]): number {
  throw new Error("TODO recallAtK");
}

/**
 * Fidélité d'une réponse : part des citations qui pointent vers un chunk réellement récupéré.
 * Aucune citation : 0 (une réponse sans source n'est pas fidèle, elle est invérifiable).
 */
export function faithfulness(answer: string, retrievedChunkIds: string[]): number {
  throw new Error("TODO faithfulness");
}

/**
 * Passe le jeu de questions dans l'assistant. Pour chaque item : recall@k sur les RESSOURCES
 * des k premiers hits de l'index (sans seuil), fidélité de la réponse (0 si non "answered"),
 * `correct` = répondu si answerable, "refused" sinon.
 * Agrégats : recallAtK et faithfulness = moyennes sur les questions answerable ; refusalAccuracy
 * = part des non answerable refusées (1 s'il n'y en a pas) ; totalCostUsd = somme des coûts.
 */
export async function evaluate(args: {
  assistant: Assistant;
  index: VectorIndex;
  dataset: EvalItem[];
  k: number;
}): Promise<EvalReport> {
  throw new Error("TODO evaluate");
}
