import type { Assistant } from "../assistant";

export interface Digest {
  title: string;
  body: string;
}

/** CONSOMMATEUR n°2 : le résumé hebdomadaire envoyé aux parents. Ne le modifie pas. */
export async function buildWeeklyDigest(assistant: Assistant, familyId: string): Promise<Digest> {
  const { reply } = await assistant.ask("Résume les conseils de la semaine : sommeil, écrans et routine du matin", {
    familyId,
  });
  return { title: "Les conseils de la semaine", body: reply };
}
