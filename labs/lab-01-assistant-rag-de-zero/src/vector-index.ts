import type { Chunk, Hit } from "./types";

/**
 * Similarité cosinus de deux vecteurs.
 * - tailles différentes : RangeError
 * - un des deux vecteurs nul : 0 (jamais NaN)
 */
export function cosine(a: number[], b: number[]): number {
  throw new Error("TODO cosine");
}

export class VectorIndex {
  /** nombre de chunks indexés */
  get size(): number {
    throw new Error("TODO size");
  }

  /** Ajoute des chunks, en les embeddant avec `embed` (src/embedding.ts). Même id : remplace. */
  add(chunks: Chunk[]): void {
    throw new Error("TODO add");
  }

  /**
   * Les `k` chunks les plus proches de `query`, score cosinus décroissant.
   * Égalité de score : ordre d'id croissant (résultat stable). k <= 0 : [].
   */
  search(query: string, k: number): Hit[] {
    throw new Error("TODO search");
  }
}
