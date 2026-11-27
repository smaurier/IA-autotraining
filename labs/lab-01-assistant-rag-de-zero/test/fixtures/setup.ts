import { chunkResource } from "@lab/chunking";
import { DEFAULT_CONFIG } from "@lab/constants";
import { VectorIndex } from "@lab/vector-index";
import type { Resource } from "@lab/types";
import { CORPUS } from "./corpus";

export function buildIndex(resources: Resource[] = CORPUS): VectorIndex {
  const index = new VectorIndex();
  for (const r of resources) index.add(chunkResource(r, DEFAULT_CONFIG.chunk));
  return index;
}
