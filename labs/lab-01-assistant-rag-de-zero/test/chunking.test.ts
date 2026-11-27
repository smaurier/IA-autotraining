import { describe, expect, it } from "vitest";
import { chunkResource, chunkText } from "@lab/chunking";
import { CORPUS } from "./fixtures/corpus";

const words = (n: number) => Array.from({ length: n }, (_, i) => `m${i}`).join(" ");

describe("chunkText : fenêtres de mots avec recouvrement", () => {
  it("texte vide ou blanc : aucun chunk", () => {
    expect(chunkText("", { size: 5, overlap: 1 })).toEqual([]);
    expect(chunkText("  \n\t ", { size: 5, overlap: 1 })).toEqual([]);
  });

  it("texte plus court que la fenêtre : un seul chunk, identique aux espaces près", () => {
    expect(chunkText("un  deux\ntrois", { size: 5, overlap: 1 })).toEqual(["un deux trois"]);
  });

  it("texte de la taille exacte de la fenêtre : un seul chunk (pas de doublon de fin)", () => {
    expect(chunkText(words(5), { size: 5, overlap: 2 })).toHaveLength(1);
  });

  it("fenêtres de `size` mots, décalées de size - overlap", () => {
    const chunks = chunkText(words(10), { size: 4, overlap: 1 });
    expect(chunks).toEqual([
      "m0 m1 m2 m3",
      "m3 m4 m5 m6",
      "m6 m7 m8 m9",
    ]);
  });

  it("le recouvrement est EXACTEMENT de `overlap` mots entre deux chunks consécutifs", () => {
    const chunks = chunkText(words(50), { size: 10, overlap: 3 });
    for (let i = 1; i < chunks.length - 1; i++) {
      const prev = chunks[i - 1].split(" ");
      const cur = chunks[i].split(" ");
      expect(cur.slice(0, 3)).toEqual(prev.slice(-3));
    }
  });

  it("sans recouvrement (overlap 0) : partition exacte", () => {
    const chunks = chunkText(words(9), { size: 3, overlap: 0 });
    expect(chunks).toEqual(["m0 m1 m2", "m3 m4 m5", "m6 m7 m8"]);
  });

  it("dernier chunk plus court : il garde la fin du texte, rien n'est perdu", () => {
    const chunks = chunkText(words(11), { size: 4, overlap: 1 });
    expect(chunks.at(-1)!.split(" ").at(-1)).toBe("m10");
    const covered = new Set(chunks.flatMap((c) => c.split(" ")));
    expect(covered.size).toBe(11);
  });

  it("aucun chunk ne dépasse `size` mots, aucun n'est vide", () => {
    for (const r of CORPUS) {
      for (const c of chunkText(r.text, { size: 40, overlap: 10 })) {
        const n = c.split(" ").length;
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(40);
      }
    }
  });

  it("rejette les paramètres incohérents (boucle infinie sinon)", () => {
    expect(() => chunkText("a b c", { size: 0, overlap: 0 })).toThrow(RangeError);
    expect(() => chunkText("a b c", { size: 3, overlap: 3 })).toThrow(RangeError);
    expect(() => chunkText("a b c", { size: 3, overlap: 5 })).toThrow(RangeError);
    expect(() => chunkText("a b c", { size: 3, overlap: -1 })).toThrow(RangeError);
    expect(() => chunkText("a b c", { size: 2.5, overlap: 1 })).toThrow(RangeError);
  });

  it("déterministe", () => {
    const a = chunkText(CORPUS[0].text, { size: 20, overlap: 5 });
    const b = chunkText(CORPUS[0].text, { size: 20, overlap: 5 });
    expect(a).toEqual(b);
  });
});

describe("chunkResource : identité et métadonnées", () => {
  it("id = resourceId#index, index à partir de 0, titre et ressource conservés", () => {
    const chunks = chunkResource({ id: "demo", title: "Démo", text: words(10) }, { size: 4, overlap: 1 });
    expect(chunks.map((c) => c.id)).toEqual(["demo#0", "demo#1", "demo#2"]);
    expect(chunks.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(chunks.every((c) => c.resourceId === "demo" && c.title === "Démo")).toBe(true);
  });

  it("une ressource vide ne produit aucun chunk", () => {
    expect(chunkResource({ id: "vide", title: "Vide", text: "" }, { size: 4, overlap: 1 })).toEqual([]);
  });

  it("les ressources du corpus sont découpées en plusieurs chunks avec le réglage par défaut", () => {
    for (const r of CORPUS) {
      expect(chunkResource(r, { size: 40, overlap: 10 }).length).toBeGreaterThanOrEqual(2);
    }
  });
});
