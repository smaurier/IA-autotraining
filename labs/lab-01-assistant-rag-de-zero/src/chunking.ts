import type { Chunk, ChunkOptions, Resource } from "./types";

/**
 * Découpe `text` en fenêtres de `size` MOTS qui se chevauchent de `overlap` MOTS.
 * - texte vide ou blanc : []
 * - `size` entier >= 1, `overlap` entier dans [0, size[ : sinon RangeError
 * - la dernière fenêtre s'arrête au dernier mot ; pas de fenêtre en plus qui ne ferait que
 *   répéter la fin de la précédente
 * - chaque chunk est ses mots rejoints par une espace simple
 */
export function chunkText(text: string, options: ChunkOptions): string[] {
  throw new Error("TODO chunkText");
}

/** Un chunk par fenêtre : id `${resource.id}#${index}`, index à partir de 0. */
export function chunkResource(resource: Resource, options: ChunkOptions): Chunk[] {
  throw new Error("TODO chunkResource");
}
