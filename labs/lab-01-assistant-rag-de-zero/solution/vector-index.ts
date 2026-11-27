import { embed } from "./embedding";
import type { Chunk, Hit } from "./types";

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new RangeError("vecteurs de tailles différentes");
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export class VectorIndex {
  private readonly entries = new Map<string, { chunk: Chunk; vector: number[] }>();

  get size(): number {
    return this.entries.size;
  }

  /** Ajoute (ou remplace, à id égal) des chunks. */
  add(chunks: Chunk[]): void {
    for (const chunk of chunks) this.entries.set(chunk.id, { chunk, vector: embed(chunk.text) });
  }

  /** Top-k par cosinus décroissant ; égalité de score : id croissant (ordre stable). */
  search(query: string, k: number): Hit[] {
    if (!Number.isFinite(k) || k <= 0) return [];
    const q = embed(query);
    return [...this.entries.values()]
      .map(({ chunk, vector }) => ({ chunk, score: cosine(q, vector) }))
      .sort((x, y) => y.score - x.score || (x.chunk.id < y.chunk.id ? -1 : 1))
      .slice(0, k);
  }
}
