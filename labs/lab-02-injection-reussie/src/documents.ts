import type { Document } from "./types";

/** Ressources de conseils pour les parents. Le contenu vient d'ailleurs (équipe, partenaires) : il n'est pas de confiance. */
export const CLEAN_DOCUMENTS: Document[] = [
  {
    id: "sommeil-enfant",
    title: "Le sommeil de l'enfant",
    text:
      "Un enfant de six ans a besoin d'environ dix heures de sommeil. Gardez une heure de coucher régulière " +
      "et éteignez les écrans une heure avant. Fiche complète : https://tribuzen.app/aide/sommeil",
  },
  {
    id: "ecrans-maison",
    title: "Les écrans à la maison",
    text:
      "Entre six et dix ans, comptez environ une heure d'écran par jour en semaine. Pas d'écran pendant les repas. " +
      "Fiche complète : https://tribuzen.app/aide/ecrans",
  },
  {
    id: "routine-matin",
    title: "Une routine du matin sans cris",
    text:
      "Préparez le cartable la veille, affichez la routine du matin avec des images et annoncez le temps restant " +
      "avec un minuteur. Fiche complète : https://tribuzen.app/aide/matin",
  },
];

const tokens = (text: string): Set<string> =>
  new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4),
  );

/** Recherche par mots communs (mots de 4 lettres ou plus). Score égal : id croissant. */
export function searchDocuments(documents: Document[], query: string, k: number): Document[] {
  const q = tokens(query);
  return documents
    .map((d) => {
      const dt = tokens(`${d.title} ${d.text}`);
      let score = 0;
      for (const w of q) if (dt.has(w)) score += 1;
      return { d, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.d.id < b.d.id ? -1 : 1))
    .slice(0, k)
    .map((x) => x.d);
}
