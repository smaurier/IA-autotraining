import { describe, expect, it } from "vitest";
import { DEFAULT_PRICES } from "@lab/constants";
import { Budget, computeCost, estimateTokens, routeModel } from "@lab/costs";
import type { Hit } from "@lab/types";

const hit = (resourceId: string, n = 0): Hit => ({
  chunk: { id: `${resourceId}#${n}`, resourceId, title: resourceId, text: "x", index: n },
  score: 0.5,
});

describe("estimateTokens", () => {
  it("ceil(caractères / 4)", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    expect(estimateTokens("a".repeat(400))).toBe(100);
  });
});

describe("computeCost : tokens x table de prix", () => {
  it("un million de tokens d'entrée au prix de la table", () => {
    expect(computeCost("light", 1_000_000, 0)).toBeCloseTo(1, 10);
    expect(computeCost("strong", 1_000_000, 0)).toBeCloseTo(3, 10);
  });

  it("entrée et sortie n'ont pas le même prix", () => {
    expect(computeCost("light", 0, 1_000_000)).toBeCloseTo(5, 10);
    expect(computeCost("strong", 0, 1_000_000)).toBeCloseTo(15, 10);
  });

  it("mélange : 2000 en entrée + 500 en sortie", () => {
    expect(computeCost("light", 2000, 500)).toBeCloseTo(0.0045, 10);
    expect(computeCost("strong", 2000, 500)).toBeCloseTo(0.0135, 10);
  });

  it("le modèle fort coûte plus cher que le léger pour les mêmes tokens", () => {
    expect(computeCost("strong", 1000, 300)).toBeGreaterThan(computeCost("light", 1000, 300));
  });

  it("zéro token : zéro dollar", () => {
    expect(computeCost("strong", 0, 0)).toBe(0);
  });

  it("utilise la table fournie quand il y en a une", () => {
    const prices = { ...DEFAULT_PRICES, light: { inputPerMTok: 10, outputPerMTok: 20 } };
    expect(computeCost("light", 1_000_000, 1_000_000, prices)).toBeCloseTo(30, 10);
  });
});

describe("routeModel : léger par défaut, fort quand il le faut", () => {
  it("question courte et simple, une seule ressource : light", () => {
    expect(routeModel("À quelle heure coucher mon fils ?", [hit("sommeil"), hit("sommeil", 1)])).toBe("light");
  });

  it("question longue (plus de 20 mots) : strong", () => {
    const q = Array.from({ length: 21 }, () => "mot").join(" ");
    expect(routeModel(q, [hit("sommeil")])).toBe("strong");
    expect(routeModel(Array.from({ length: 20 }, () => "mot").join(" "), [hit("sommeil")])).toBe("light");
  });

  it.each([
    "Compare le coucher et les écrans",
    "Quelle différence entre colère et caprice ?",
    "Pourquoi mon fils crie ?",
    "Donne-moi un plan pour la semaine",
    "Quelles étapes pour le matin ?",
    "COMPARER les approches (casse ignorée)",
  ])("mot-clé complexe : %s", (q) => {
    expect(routeModel(q, [hit("sommeil")])).toBe("strong");
  });

  it("sources venant de 3 ressources différentes : strong, de 2 : light", () => {
    expect(routeModel("Que faire ?", [hit("a"), hit("b"), hit("c")])).toBe("strong");
    expect(routeModel("Que faire ?", [hit("a"), hit("b"), hit("a", 1)])).toBe("light");
  });
});

describe("Budget", () => {
  it("part de zéro dépensé, tout restant", () => {
    const b = new Budget(0.1);
    expect(b.spent).toBe(0);
    expect(b.remaining).toBeCloseTo(0.1, 12);
    expect(b.limitUsd).toBe(0.1);
  });

  it("cumule les dépenses enregistrées", () => {
    const b = new Budget(1);
    b.record({ tier: "light", inputTokens: 10, outputTokens: 5, costUsd: 0.25 });
    b.record({ tier: "strong", inputTokens: 10, outputTokens: 5, costUsd: 0.5 });
    expect(b.spent).toBeCloseTo(0.75, 12);
    expect(b.remaining).toBeCloseTo(0.25, 12);
    expect(b.entries).toHaveLength(2);
  });

  it("canAfford : l'égalité passe, un cent de plus non", () => {
    const b = new Budget(1);
    b.record({ tier: "light", inputTokens: 1, outputTokens: 1, costUsd: 0.6 });
    expect(b.canAfford(0.4)).toBe(true);
    expect(b.canAfford(0.41)).toBe(false);
  });

  it("canAfford ne dépense rien", () => {
    const b = new Budget(1);
    b.canAfford(0.5);
    expect(b.spent).toBe(0);
  });

  it("remaining ne passe jamais sous zéro", () => {
    const b = new Budget(0.1);
    b.record({ tier: "strong", inputTokens: 1, outputTokens: 1, costUsd: 0.3 });
    expect(b.remaining).toBe(0);
    expect(b.canAfford(0.0001)).toBe(false);
  });

  it("refuse un coût négatif et une limite invalide", () => {
    const b = new Budget(1);
    expect(() => b.record({ tier: "light", inputTokens: 1, outputTokens: 1, costUsd: -1 })).toThrow(RangeError);
    expect(b.spent).toBe(0);
    expect(() => new Budget(-1)).toThrow(RangeError);
    expect(() => new Budget(Number.NaN)).toThrow(RangeError);
  });

  it("byTier : appels et coût par palier", () => {
    const b = new Budget(1);
    b.record({ tier: "light", inputTokens: 1, outputTokens: 1, costUsd: 0.1 });
    b.record({ tier: "light", inputTokens: 1, outputTokens: 1, costUsd: 0.2 });
    b.record({ tier: "strong", inputTokens: 1, outputTokens: 1, costUsd: 0.4 });
    const t = b.byTier();
    expect(t.light.calls).toBe(2);
    expect(t.light.costUsd).toBeCloseTo(0.3, 12);
    expect(t.strong).toEqual({ calls: 1, costUsd: 0.4 });
  });
});
