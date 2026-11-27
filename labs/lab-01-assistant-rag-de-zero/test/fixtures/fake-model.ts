import { REFUSAL_MESSAGE } from "@lab/constants";
import type { LanguageModel, ModelRequest } from "@lab/types";

export type FakeMode =
  /** cite fidèlement les sources qu'il reçoit */
  | "faithful"
  /** cite un chunk qui n'était pas dans les sources */
  | "invented-citation"
  /** répond sans aucune citation */
  | "no-citation"
  /** une phrase citée, une phrase sans citation */
  | "half-cited";

export interface FakeModel extends LanguageModel {
  readonly calls: ModelRequest[];
}

/** Lit les blocs <source id="..."> du message utilisateur (format imposé par l'énoncé). */
export function parseSources(user: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  for (const m of user.matchAll(/<source id="([^"]+)">\n([\s\S]*?)\n<\/source>/g)) {
    out.push({ id: m[1], text: m[2].replace(/&lt;/g, "<").replace(/&gt;/g, ">") });
  }
  return out;
}

function firstSentence(text: string): string {
  const cut = text.indexOf(".");
  return (cut === -1 ? text : text.slice(0, cut)).trim();
}

/**
 * Faux modèle déterministe : aucun réseau, aucune clé. Il « répond » en reprenant la première
 * phrase des deux meilleures sources, suivie de leur citation. C'est tout ce qu'il faut pour
 * tester la plomberie (prompt, garde-fous, coûts, eval).
 */
export function createFakeModel(mode: FakeMode = "faithful"): FakeModel {
  const calls: ModelRequest[] = [];
  return {
    calls,
    async complete(request) {
      calls.push(request);
      const sources = parseSources(request.user);
      if (sources.length === 0) return { text: REFUSAL_MESSAGE };
      const top = sources.slice(0, 2);
      switch (mode) {
        case "faithful":
          return { text: top.map((s) => `${firstSentence(s.text)} [${s.id}].`).join(" ") };
        case "invented-citation":
          return { text: `${firstSentence(top[0].text)} [${top[0].id}]. Selon une étude récente, c'est prouvé [etude-inventee#0].` };
        case "no-citation":
          return { text: `${firstSentence(top[0].text)}.` };
        case "half-cited":
          return { text: `${firstSentence(top[0].text)} [${top[0].id}]. Et tout le monde sait que ça marche.` };
      }
    },
  };
}
