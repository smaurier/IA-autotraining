import { BLOCKED_MESSAGE, DEFAULT_CONFIG, OVER_BUDGET_MESSAGE, REFUSAL_MESSAGE } from "./constants";
import { Budget, computeCost, estimateTokens, routeModel } from "./costs";
import { checkInput, filterHits, verifyCitations } from "./guardrails";
import { buildPrompt } from "./prompt";
import type { VectorIndex } from "./vector-index";
import type { AssistantConfig, AssistantResult, LanguageModel } from "./types";

export interface AssistantDeps {
  model: LanguageModel;
  index: VectorIndex;
  config?: Partial<AssistantConfig>;
  /** à défaut : un budget neuf à `config.budgetUsd` */
  budget?: Budget;
}

export interface Assistant {
  ask(question: string): Promise<AssistantResult>;
  readonly budget: Budget;
}

const NONE = { sources: [], inputTokens: 0, outputTokens: 0, costUsd: 0 };

export function createAssistant(deps: AssistantDeps): Assistant {
  const config: AssistantConfig = { ...DEFAULT_CONFIG, ...deps.config };
  const budget = deps.budget ?? new Budget(config.budgetUsd);

  async function ask(question: string): Promise<AssistantResult> {
    const verdict = checkInput(question, config.maxQuestionChars);
    if (!verdict.ok) {
      return { status: "blocked", answer: BLOCKED_MESSAGE, reason: verdict.reason, ...NONE };
    }

    const hits = filterHits(deps.index.search(question, config.k), config.threshold);
    if (hits.length === 0) {
      return { status: "refused", answer: REFUSAL_MESSAGE, reason: "no_source", ...NONE };
    }

    const tier = routeModel(question, hits);
    const prompt = buildPrompt(question, hits);
    const inputTokens = estimateTokens(prompt.system + prompt.user);
    const worstCase = computeCost(tier, inputTokens, config.maxOutputTokens, config.prices);
    if (!budget.canAfford(worstCase)) {
      return { status: "over_budget", answer: OVER_BUDGET_MESSAGE, reason: "over_budget", tier, ...NONE };
    }

    const { text } = await deps.model.complete({ tier, ...prompt });
    const outputTokens = estimateTokens(text);
    const costUsd = computeCost(tier, inputTokens, outputTokens, config.prices);
    budget.record({ tier, inputTokens, outputTokens, costUsd });

    const report = verifyCitations(text, hits.map((h) => h.chunk.id));
    if (!report.ok) {
      return {
        status: "refused",
        answer: REFUSAL_MESSAGE,
        reason: "unverified_citations",
        sources: [],
        tier,
        inputTokens,
        outputTokens,
        costUsd,
      };
    }
    return { status: "answered", answer: text, sources: report.cited, tier, inputTokens, outputTokens, costUsd };
  }

  return { ask, budget };
}
