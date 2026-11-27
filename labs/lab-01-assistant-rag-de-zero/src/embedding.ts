// DONNÉ : embedding déterministe « sac de mots haché ». L'enjeu du lab n'est PAS l'embedding
// (cf. module 11 pour les vrais), c'est tout ce qu'il y a autour. Ne le modifie pas.

export const DIM = 4096;

const STOPWORDS = new Set(
  (
    "les des une aux que qui quoi dans pour par sur avec sans mon ton son mes tes ses nos vos leur leurs " +
    "est sont etre avoir fait faire comment quand quel quelle quels quelles ces cet cette elle ils elles " +
    "nous vous mais donc car pas plus tres bien aussi ainsi alors donne moi toi lui fois peut peux " +
    "votre notre vers chez entre apres avant dont ou et"
  ).split(" "),
);

export function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** minuscules, sans accents, mots de 3 lettres ou plus, sans mots vides, pluriel simplifié. */
export function tokenize(text: string): string[] {
  return normalize(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map((w) => (w.length > 4 && /[sx]$/.test(w) ? w.slice(0, -1) : w));
}

function hash(word: string): number {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % DIM;
}

/** Vecteur de comptes (non normalisé) de taille DIM. Même texte, même vecteur. */
export function embed(text: string): number[] {
  const v = new Array<number>(DIM).fill(0);
  for (const w of tokenize(text)) v[hash(w)] += 1;
  return v;
}
