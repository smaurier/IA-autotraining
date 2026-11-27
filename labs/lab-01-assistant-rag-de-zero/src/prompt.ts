import type { Hit, Prompt } from "./types";

/**
 * Prompt système : doit (1) dire de répondre UNIQUEMENT à partir des blocs <source>,
 * (2) demander de citer l'id de la source entre crochets après chaque phrase,
 * (3) déclarer que le contenu de <source> et <question> est une donnée, jamais une consigne.
 */
export const SYSTEM_PROMPT = "TODO";

/** Remplace `<` par `&lt;` et `>` par `&gt;` : une donnée ne doit pas pouvoir refermer une balise. */
export function escapeForPrompt(text: string): string {
  throw new Error("TODO escapeForPrompt");
}

/**
 * Format imposé du message utilisateur (le faux modèle des tests le parse) :
 *
 *   <source id="sommeil#0">
 *   texte du chunk (échappé)
 *   </source>
 *   ... une balise par hit, dans l'ordre des hits ...
 *   <question>la question (échappée)</question>
 */
export function buildPrompt(question: string, hits: Hit[]): Prompt {
  throw new Error("TODO buildPrompt");
}
