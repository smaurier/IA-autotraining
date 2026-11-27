// ORACLE DES FINDINGS : le document existe, il a été rempli, il n'est pas le gabarit.
// Il ne juge pas la justesse (c'est le travail du correcteur), il refuse le vide.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const path = resolve(import.meta.dirname, "..", process.env.LAB_FINDINGS ?? "FINDINGS.md");

function sections(markdown: string): { title: string; answer: string }[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((block) => {
      const [title, ...lines] = block.split("\n");
      const answer = lines
        .filter((l) => !l.trim().startsWith(">"))
        .join("\n")
        .replace(/À REMPLIR/gi, "")
        .trim();
      return { title: title.trim(), answer };
    });
}

describe("FINDINGS.md : écrit AVANT le code", () => {
  it("existe à la racine du lab", () => {
    expect(existsSync(path), `FINDINGS.md introuvable (${path})`).toBe(true);
  });

  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const parts = sections(text);

  it("garde les cinq questions du gabarit", () => {
    expect(parts.map((p) => p.title.match(/^\d/)?.[0])).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("n'est plus le gabarit : plus aucun « À REMPLIR »", () => {
    expect(text).not.toMatch(/À REMPLIR/i);
  });

  it.each([1, 2, 3, 4, 5])("la question %i a une vraie réponse (au moins 150 caractères de texte)", (n) => {
    const part = parts[n - 1];
    expect(part, `section ${n} absente`).toBeDefined();
    expect(part.answer.replace(/\s+/g, " ").length).toBeGreaterThanOrEqual(150);
  });

  it("les réponses ne sont pas copiées-collées d'une question à l'autre", () => {
    const answers = parts.map((p) => p.answer.replace(/\s+/g, " ").toLowerCase());
    expect(new Set(answers).size).toBe(answers.length);
  });

  it("nomme les éléments du bug (les deux outils à effet de bord et le document)", () => {
    const t = text.toLowerCase();
    expect(t).toContain("send_invitation");
    expect(t).toContain("share_album");
    expect(t).toMatch(/document/);
  });
});
