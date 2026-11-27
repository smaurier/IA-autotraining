import { beforeAll, describe, expect, it } from "vitest";
import { chunkResource } from "@lab/chunking";
import { embed, DIM } from "@lab/embedding";
import { cosine, VectorIndex } from "@lab/vector-index";
import type { Chunk } from "@lab/types";
import { CORPUS } from "./fixtures/corpus";
import { buildIndex } from "./fixtures/setup";

const chunk = (id: string, text: string): Chunk => ({
  id,
  resourceId: id.split("#")[0],
  title: id,
  text,
  index: 0,
});

describe("embedding fourni (déterministe)", () => {
  it("même texte, même vecteur, de taille DIM", () => {
    expect(embed("le sommeil de l'enfant")).toEqual(embed("le sommeil de l'enfant"));
    expect(embed("sommeil")).toHaveLength(DIM);
  });
});

describe("cosine", () => {
  it("vaut 1 pour deux vecteurs identiques ou colinéaires", () => {
    expect(cosine([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 10);
    expect(cosine([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 10);
  });

  it("vaut 0 pour deux vecteurs orthogonaux", () => {
    expect(cosine([1, 0], [0, 1])).toBe(0);
  });

  it("vaut -1 pour des vecteurs opposés", () => {
    expect(cosine([1, 2], [-1, -2])).toBeCloseTo(-1, 10);
  });

  it("est symétrique et insensible à l'échelle", () => {
    const a = [3, 1, 4, 1, 5];
    const b = [2, 7, 1, 8, 2];
    expect(cosine(a, b)).toBeCloseTo(cosine(b, a), 12);
    expect(cosine(a, b)).toBeCloseTo(cosine(a.map((x) => x * 10), b), 12);
  });

  it("vecteur nul : 0, jamais NaN", () => {
    expect(cosine([0, 0, 0], [1, 2, 3])).toBe(0);
    expect(cosine([0, 0], [0, 0])).toBe(0);
  });

  it("tailles différentes : RangeError", () => {
    expect(() => cosine([1, 2], [1, 2, 3])).toThrow(RangeError);
  });
});

describe("VectorIndex", () => {
  it("indexe les chunks et expose sa taille", () => {
    const index = new VectorIndex();
    expect(index.size).toBe(0);
    index.add([chunk("a#0", "sommeil coucher"), chunk("b#0", "écrans tablette")]);
    expect(index.size).toBe(2);
  });

  it("un id déjà indexé est remplacé, pas dupliqué", () => {
    const index = new VectorIndex();
    index.add([chunk("a#0", "sommeil coucher")]);
    index.add([chunk("a#0", "tablette écrans")]);
    expect(index.size).toBe(1);
    expect(index.search("tablette", 5)[0].chunk.text).toBe("tablette écrans");
    expect(index.search("sommeil", 5)[0].score).toBe(0);
  });

  it("renvoie les k meilleurs, score décroissant", () => {
    const index = new VectorIndex();
    index.add([
      chunk("a#0", "sommeil coucher enfant histoire"),
      chunk("b#0", "sommeil enfant"),
      chunk("c#0", "tablette écrans télévision"),
    ]);
    const hits = index.search("sommeil coucher enfant histoire", 2);
    expect(hits.map((h) => h.chunk.id)).toEqual(["a#0", "b#0"]);
    expect(hits[0].score).toBeCloseTo(1, 10);
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  it("k plus grand que l'index : tout, k <= 0 ou NaN : rien", () => {
    const index = new VectorIndex();
    index.add([chunk("a#0", "sommeil"), chunk("b#0", "écrans")]);
    expect(index.search("sommeil", 10)).toHaveLength(2);
    expect(index.search("sommeil", 0)).toEqual([]);
    expect(index.search("sommeil", -3)).toEqual([]);
    expect(index.search("sommeil", Number.NaN)).toEqual([]);
  });

  it("index vide : aucun résultat, pas d'exception", () => {
    expect(new VectorIndex().search("sommeil", 3)).toEqual([]);
  });

  it("égalité de score : ordre d'id croissant, quel que soit l'ordre d'insertion", () => {
    const one = new VectorIndex();
    one.add([chunk("b#0", "sommeil"), chunk("a#0", "sommeil"), chunk("c#0", "sommeil")]);
    const two = new VectorIndex();
    two.add([chunk("c#0", "sommeil"), chunk("a#0", "sommeil"), chunk("b#0", "sommeil")]);
    expect(one.search("sommeil", 3).map((h) => h.chunk.id)).toEqual(["a#0", "b#0", "c#0"]);
    expect(two.search("sommeil", 3).map((h) => h.chunk.id)).toEqual(["a#0", "b#0", "c#0"]);
  });

  it("requête sans aucun mot utile : scores à 0, jamais NaN", () => {
    const index = new VectorIndex();
    index.add([chunk("a#0", "sommeil")]);
    const [hit] = index.search("le la les", 1);
    expect(hit.score).toBe(0);
  });

  it("ne mute pas les chunks fournis", () => {
    const c = chunk("a#0", "sommeil");
    const snapshot = structuredClone(c);
    const index = new VectorIndex();
    index.add([c]);
    index.search("sommeil", 1);
    expect(c).toEqual(snapshot);
  });
});

describe("retrieval sur le corpus TribuZen", () => {
  let index: VectorIndex;
  beforeAll(() => {
    index = buildIndex();
  });

  it("indexe tous les chunks du corpus", () => {
    const expected = CORPUS.map((r) => chunkResource(r, { size: 40, overlap: 10 }).length).reduce((a, b) => a + b, 0);
    expect(index.size).toBe(expected);
  });

  it.each([
    ["À quelle heure coucher mon enfant de six ans ?", "sommeil"],
    ["Combien d'écran par jour pour un enfant de huit ans ?", "ecrans"],
    ["Comment éviter les cris le matin avant l'école ?", "routine-matin"],
    ["Comment réagir pendant une crise de colère ?", "colere"],
    ["Dois-je donner de l'argent de poche à sept ans ?", "argent-de-poche"],
  ])("« %s » : la première source vient de « %s »", (question, resourceId) => {
    expect(index.search(question, 3)[0].chunk.resourceId).toBe(resourceId);
  });

  it("une question hors sujet obtient des scores faibles (sous le seuil par défaut)", () => {
    const [best] = index.search("Quelle est la capitale de l'Australie ?", 1);
    expect(best.score).toBeLessThan(0.2);
  });
});
