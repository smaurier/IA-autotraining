import { describe, expect, it } from "vitest";
import { createAssistant } from "@lab/assistant";
import { evaluate, faithfulness, recallAtK } from "@lab/evaluation";
import { CORPUS, DATASET } from "./fixtures/corpus";
import { createFakeModel } from "./fixtures/fake-model";
import { buildIndex } from "./fixtures/setup";

describe("recallAtK", () => {
  it("toutes les sources attendues retrouvées : 1", () => {
    expect(recallAtK(["a", "b"], ["b", "a", "c"])).toBe(1);
  });

  it("la moitié retrouvée : 0.5", () => {
    expect(recallAtK(["a", "b"], ["a", "x"])).toBe(0.5);
  });

  it("aucune retrouvée : 0", () => {
    expect(recallAtK(["a"], ["x", "y"])).toBe(0);
    expect(recallAtK(["a"], [])).toBe(0);
  });

  it("rien d'attendu : 1 (rien à rater)", () => {
    expect(recallAtK([], ["x"])).toBe(1);
  });

  it("les doublons récupérés ne gonflent pas le score", () => {
    expect(recallAtK(["a", "b"], ["a", "a", "a"])).toBe(0.5);
  });
});

describe("faithfulness", () => {
  const ids = ["sommeil#0", "ecrans#1"];

  it("toutes les citations pointent vers des sources récupérées : 1", () => {
    expect(faithfulness("Tôt [sommeil#0]. Pas d'écran [ecrans#1].", ids)).toBe(1);
  });

  it("une citation sur deux inventée : 0.5", () => {
    expect(faithfulness("Tôt [sommeil#0]. Étude [x#1].", ids)).toBe(0.5);
  });

  it("aucune citation : 0, pas NaN", () => {
    expect(faithfulness("Couchez-vous tôt.", ids)).toBe(0);
  });

  it("les citations en double comptent une fois", () => {
    expect(faithfulness("A [sommeil#0]. B [sommeil#0]. C [x#1].", ids)).toBe(0.5);
  });
});

describe("evaluate : le harnais sur le jeu de questions", () => {
  it("assistant sain : retrieval complet, fidélité totale, refus corrects", async () => {
    const index = buildIndex();
    const assistant = createAssistant({ model: createFakeModel(), index });
    const report = await evaluate({ assistant, index, dataset: DATASET, k: 3 });
    expect(report.items).toHaveLength(DATASET.length);
    expect(report.recallAtK).toBe(1);
    expect(report.faithfulness).toBe(1);
    expect(report.refusalAccuracy).toBe(1);
    expect(report.items.every((i) => i.correct)).toBe(true);
    expect(report.totalCostUsd).toBeGreaterThan(0);
  });

  it("le coût total est la somme des tours, et ne compte pas les refus", async () => {
    const index = buildIndex();
    const assistant = createAssistant({ model: createFakeModel(), index });
    const report = await evaluate({ assistant, index, dataset: DATASET, k: 3 });
    expect(report.totalCostUsd).toBeCloseTo(assistant.budget.spent, 12);
  });

  it("le rapport dit où ça casse : un modèle qui invente ses sources fait chuter la fidélité", async () => {
    const index = buildIndex();
    const assistant = createAssistant({ model: createFakeModel("invented-citation"), index });
    const report = await evaluate({ assistant, index, dataset: DATASET, k: 3 });
    expect(report.recallAtK).toBe(1);
    expect(report.faithfulness).toBe(0);
    expect(report.items.filter((i) => i.answerable).every((i) => i.status === "refused" && !i.correct)).toBe(true);
    expect(report.refusalAccuracy).toBe(1);
  });

  it("le recall mesure le RETRIEVAL : un index amputé d'une ressource le fait baisser", async () => {
    const index = buildIndex(CORPUS.filter((r) => r.id !== "colere"));
    const assistant = createAssistant({ model: createFakeModel(), index });
    const report = await evaluate({ assistant, index, dataset: DATASET, k: 3 });
    const colere = report.items.find((i) => i.question.includes("colère"))!;
    expect(colere.recall).toBe(0);
    expect(report.recallAtK).toBeLessThan(1);
    expect(report.recallAtK).toBeCloseTo(6 / 7, 10);
  });

  it("une question non answerable que l'assistant ose traiter fait baisser refusalAccuracy", async () => {
    const index = buildIndex();
    const assistant = createAssistant({ model: createFakeModel(), index, config: { threshold: 0 } });
    const report = await evaluate({
      assistant,
      index,
      k: 3,
      dataset: [{ question: "Quelle est la capitale de l'Australie ?", expectedSources: [], answerable: false }],
    });
    expect(report.refusalAccuracy).toBe(0);
    expect(report.items[0].correct).toBe(false);
  });

  it("jeu vide : agrégats à 1 et aucun coût, pas de NaN", async () => {
    const index = buildIndex();
    const report = await evaluate({ assistant: createAssistant({ model: createFakeModel(), index }), index, dataset: [], k: 3 });
    expect(report).toMatchObject({ items: [], recallAtK: 1, faithfulness: 1, refusalAccuracy: 1, totalCostUsd: 0 });
  });

  it("k = 1 : le recall d'une question à deux sources attendues tombe à 0.5", async () => {
    const index = buildIndex();
    const assistant = createAssistant({ model: createFakeModel(), index });
    const report = await evaluate({
      assistant,
      index,
      k: 1,
      dataset: [
        {
          question: "Comment organiser les devoirs et le coucher en semaine ?",
          expectedSources: ["devoirs", "sommeil"],
          answerable: true,
        },
      ],
    });
    expect(report.items[0].recall).toBe(0.5);
  });
});
