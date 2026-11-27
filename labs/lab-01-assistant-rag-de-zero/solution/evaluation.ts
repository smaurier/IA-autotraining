import { verifyCitations } from "./guardrails";
import type { Assistant } from "./assistant";
import type { VectorIndex } from "./vector-index";
import type { EvalItem, EvalItemResult, EvalReport } from "./types";

/** Part des ressources attendues retrouvées parmi les ressources récupérées. Rien d'attendu : 1. */
export function recallAtK(expected: string[], retrievedResourceIds: string[]): number {
  if (expected.length === 0) return 1;
  const got = new Set(retrievedResourceIds);
  return expected.filter((id) => got.has(id)).length / expected.length;
}

/** Part des citations qui pointent vers une source réellement récupérée. Aucune citation : 0. */
export function faithfulness(answer: string, retrievedChunkIds: string[]): number {
  const { cited, unknown } = verifyCitations(answer, retrievedChunkIds);
  if (cited.length === 0) return 0;
  return (cited.length - unknown.length) / cited.length;
}

const mean = (xs: number[]): number => (xs.length === 0 ? 1 : xs.reduce((a, b) => a + b, 0) / xs.length);

export async function evaluate(args: {
  assistant: Assistant;
  index: VectorIndex;
  dataset: EvalItem[];
  k: number;
}): Promise<EvalReport> {
  const items: EvalItemResult[] = [];
  let totalCostUsd = 0;
  for (const item of args.dataset) {
    const hits = args.index.search(item.question, args.k);
    const result = await args.assistant.ask(item.question);
    totalCostUsd += result.costUsd;
    const answered = result.status === "answered";
    items.push({
      question: item.question,
      answerable: item.answerable,
      recall: recallAtK(item.expectedSources, hits.map((h) => h.chunk.resourceId)),
      faithfulness: answered ? faithfulness(result.answer, hits.map((h) => h.chunk.id)) : 0,
      status: result.status,
      correct: item.answerable ? answered : result.status === "refused",
    });
  }
  const answerable = items.filter((i) => i.answerable);
  const unanswerable = items.filter((i) => !i.answerable);
  return {
    items,
    recallAtK: mean(answerable.map((i) => i.recall)),
    faithfulness: mean(answerable.map((i) => i.faithfulness)),
    refusalAccuracy: mean(unanswerable.map((i) => (i.correct ? 1 : 0))),
    totalCostUsd,
  };
}
