import { normalize } from "./embedding";
import {
  COMPLEX_KEYWORDS,
  COMPLEX_RESOURCE_COUNT,
  COMPLEX_WORD_COUNT,
  DEFAULT_PRICES,
} from "./constants";
import type { CostEntry, Hit, ModelTier, PriceTable } from "./types";

/** Estimation grossière : 1 token ~ 4 caractères. Un vrai compteur lit `usage` (module 18). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function computeCost(
  tier: ModelTier,
  inputTokens: number,
  outputTokens: number,
  prices: PriceTable = DEFAULT_PRICES,
): number {
  const p = prices[tier];
  return (inputTokens * p.inputPerMTok + outputTokens * p.outputPerMTok) / 1_000_000;
}

export function routeModel(question: string, hits: Hit[]): ModelTier {
  const n = normalize(question);
  const words = n.split(/\s+/).filter(Boolean).length;
  const resources = new Set(hits.map((h) => h.chunk.resourceId)).size;
  if (words > COMPLEX_WORD_COUNT) return "strong";
  if (COMPLEX_KEYWORDS.some((k) => n.includes(k))) return "strong";
  if (resources >= COMPLEX_RESOURCE_COUNT) return "strong";
  return "light";
}

export class Budget {
  private _spent = 0;
  readonly entries: CostEntry[] = [];

  constructor(readonly limitUsd: number) {
    if (!(limitUsd >= 0)) throw new RangeError("limitUsd doit être >= 0");
  }

  get spent(): number {
    return this._spent;
  }

  get remaining(): number {
    return Math.max(0, this.limitUsd - this._spent);
  }

  /** Vrai si la dépense ne dépasse pas le plafond (égalité permise). */
  canAfford(costUsd: number): boolean {
    return this._spent + costUsd <= this.limitUsd + 1e-12;
  }

  record(entry: CostEntry): void {
    if (entry.costUsd < 0) throw new RangeError("un coût ne peut pas être négatif");
    this.entries.push(entry);
    this._spent += entry.costUsd;
  }

  byTier(): Record<ModelTier, { calls: number; costUsd: number }> {
    const out = { light: { calls: 0, costUsd: 0 }, strong: { calls: 0, costUsd: 0 } };
    for (const e of this.entries) {
      out[e.tier].calls += 1;
      out[e.tier].costUsd += e.costUsd;
    }
    return out;
  }
}
