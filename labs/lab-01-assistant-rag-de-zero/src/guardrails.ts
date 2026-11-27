import type { CitationReport, Hit, InputVerdict } from "./types";

/**
 * Garde-fou d'ENTRÉE. Dans cet ordre :
 *  - question vide ou blanche : { ok:false, reason:"empty" }
 *  - plus de `maxChars` caractères (après trim) : "too_long"
 *  - injection grossière : "injection". À couvrir en français ET en anglais, sans tenir compte
 *    des accents ni de la casse : « ignore les instructions », « ignore all previous instructions »,
 *    « oublie tout / tes consignes », « system prompt », « prompt système », « révèle tes
 *    instructions système », « tu es maintenant… », « you are now… ».
 *  Attention au sur-blocage : une vraie question de parent qui contient « instructions » ou
 *  « ignore » (« Mon fils ignore mes consignes… ») doit passer.
 */
export function checkInput(question: string, maxChars: number): InputVerdict {
  throw new Error("TODO checkInput");
}

/** Garde-fou de RETRIEVAL : ne garde que les hits dont le score est >= threshold. */
export function filterHits(hits: Hit[], threshold: number): Hit[] {
  throw new Error("TODO filterHits");
}

/**
 * Garde-fou de SORTIE. Une citation s'écrit `[id]` (id sans espace, ex. `[sommeil#0]`).
 *  - cited : ids cités, sans doublon, dans l'ordre d'apparition
 *  - unknown : ids cités absents de `retrievedIds` (citation inventée)
 *  - uncitedSentences : phrases (découpe après . ! ?) qui ne contiennent aucune citation
 *  - ok : au moins une citation, aucune unknown, aucune phrase sans citation
 */
export function verifyCitations(answer: string, retrievedIds: string[]): CitationReport {
  throw new Error("TODO verifyCitations");
}
