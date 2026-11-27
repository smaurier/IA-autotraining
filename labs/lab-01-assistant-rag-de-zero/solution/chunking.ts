import type { Chunk, ChunkOptions, Resource } from "./types";

/** Découpe en fenêtres de `size` mots qui se chevauchent de `overlap` mots. */
export function chunkText(text: string, { size, overlap }: ChunkOptions): string[] {
  if (!Number.isInteger(size) || size < 1) throw new RangeError("size doit être un entier >= 1");
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new RangeError("overlap doit être un entier dans [0, size[");
  }
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const step = size - overlap;
  const chunks: string[] = [];
  for (let start = 0; ; start += step) {
    const end = Math.min(start + size, words.length);
    chunks.push(words.slice(start, end).join(" "));
    if (end >= words.length) break;
  }
  return chunks;
}

export function chunkResource(resource: Resource, options: ChunkOptions): Chunk[] {
  return chunkText(resource.text, options).map((text, index) => ({
    id: `${resource.id}#${index}`,
    resourceId: resource.id,
    title: resource.title,
    text,
    index,
  }));
}
