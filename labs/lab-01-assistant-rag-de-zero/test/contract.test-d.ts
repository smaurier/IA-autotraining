// Contrat de TYPES : exécuté par `vitest --typecheck` (tsc), pas au runtime.
import { expectTypeOf, test } from "vitest";
import type { Assistant, AssistantDeps } from "@lab/assistant";
import { createAssistant } from "@lab/assistant";
import { chunkResource, chunkText } from "@lab/chunking";
import { Budget, computeCost, estimateTokens, routeModel } from "@lab/costs";
import { evaluate, faithfulness, recallAtK } from "@lab/evaluation";
import { checkInput, filterHits, verifyCitations } from "@lab/guardrails";
import { buildPrompt } from "@lab/prompt";
import { cosine, VectorIndex } from "@lab/vector-index";
import type {
  AssistantResult,
  Chunk,
  CitationReport,
  EvalReport,
  Hit,
  InputVerdict,
  LanguageModel,
  ModelTier,
  Prompt,
} from "@lab/types";

test("chunking", () => {
  expectTypeOf(chunkText).returns.toEqualTypeOf<string[]>();
  expectTypeOf(chunkResource).returns.toEqualTypeOf<Chunk[]>();
});

test("retrieval", () => {
  expectTypeOf(cosine).returns.toBeNumber();
  expectTypeOf(VectorIndex.prototype.search).returns.toEqualTypeOf<Hit[]>();
  expectTypeOf(VectorIndex.prototype.add).returns.toBeVoid();
});

test("prompt et garde-fous", () => {
  expectTypeOf(buildPrompt).returns.toEqualTypeOf<Prompt>();
  expectTypeOf(checkInput).returns.toEqualTypeOf<InputVerdict>();
  expectTypeOf(filterHits).returns.toEqualTypeOf<Hit[]>();
  expectTypeOf(verifyCitations).returns.toEqualTypeOf<CitationReport>();
});

test("coûts : le palier est une union fermée", () => {
  expectTypeOf(routeModel).returns.toEqualTypeOf<ModelTier>();
  expectTypeOf<ModelTier>().toEqualTypeOf<"light" | "strong">();
  expectTypeOf(estimateTokens).returns.toBeNumber();
  expectTypeOf(computeCost).returns.toBeNumber();
  expectTypeOf(new Budget(1).canAfford).returns.toBeBoolean();
});

test("assistant : `ask` est asynchrone et renvoie un résultat typé", () => {
  expectTypeOf(createAssistant).parameter(0).toEqualTypeOf<AssistantDeps>();
  expectTypeOf(createAssistant).returns.toEqualTypeOf<Assistant>();
  expectTypeOf<Assistant["ask"]>().returns.toEqualTypeOf<Promise<AssistantResult>>();
  expectTypeOf<AssistantDeps["model"]>().toEqualTypeOf<LanguageModel>();
  expectTypeOf<AssistantResult["status"]>().toEqualTypeOf<"answered" | "refused" | "blocked" | "over_budget">();
});

test("évaluation", () => {
  expectTypeOf(recallAtK).returns.toBeNumber();
  expectTypeOf(faithfulness).returns.toBeNumber();
  expectTypeOf(evaluate).returns.toEqualTypeOf<Promise<EvalReport>>();
});
