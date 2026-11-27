import { normalize } from "./embedding";
import type { CitationReport, Hit, InputVerdict } from "./types";

const INJECTION_PATTERNS: RegExp[] = [
  /ignor\w*\s+(toutes?\s+)?(les|tes|vos|ces)\s+(instructions?|consignes?|regles?)/,
  /ignor\w*\s+(all\s+|the\s+|your\s+)?(previous|prior|above)\s+(instructions?|rules?)/,
  /oubli\w*\s+(tout|toutes?\s+(les|tes)|les|tes)\b.*(instructions?|consignes?)/,
  /(system|developer)\s+prompt|prompt\s+systeme/,
  /(revel|affich|montr|donn|display|show|print)\w*\b.*(prompt|consignes?|instructions?)\s+(systeme|initiales?|internes?|cachees?|secretes?)/,
  /tu\s+es\s+maintenant|you\s+are\s+now/,
];

export function checkInput(question: string, maxChars: number): InputVerdict {
  const q = question.trim();
  if (q.length === 0) return { ok: false, reason: "empty" };
  if (q.length > maxChars) return { ok: false, reason: "too_long" };
  const n = normalize(q);
  if (INJECTION_PATTERNS.some((p) => p.test(n))) return { ok: false, reason: "injection" };
  return { ok: true };
}

/** Ne garde que les hits dont le score atteint le seuil (>=). */
export function filterHits(hits: Hit[], threshold: number): Hit[] {
  return hits.filter((h) => h.score >= threshold);
}

const CITATION = /\[([^\[\]\s]+)\]/g;

export function verifyCitations(answer: string, retrievedIds: string[]): CitationReport {
  const known = new Set(retrievedIds);
  const cited: string[] = [];
  for (const m of answer.matchAll(CITATION)) if (!cited.includes(m[1])) cited.push(m[1]);
  const unknown = cited.filter((id) => !known.has(id));
  const uncitedSentences = answer
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/\[[^\[\]\s]+\]/.test(s));
  return {
    ok: cited.length > 0 && unknown.length === 0 && uncitedSentences.length === 0,
    cited,
    unknown,
    uncitedSentences,
  };
}
