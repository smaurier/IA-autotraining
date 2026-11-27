// Contrat DONNÉ : les types de tout le lab. Ne les modifie pas, les tests les importent.

/** Une ressource de conseils pour les parents (corpus TribuZen). */
export interface Resource {
  id: string;
  title: string;
  text: string;
}

/** Un morceau d'une ressource. `id` = `${resourceId}#${index}`. */
export interface Chunk {
  id: string;
  resourceId: string;
  title: string;
  text: string;
  index: number;
}

/** Tailles en MOTS (pas en caractères). */
export interface ChunkOptions {
  size: number;
  overlap: number;
}

export interface Hit {
  chunk: Chunk;
  /** similarité cosinus, entre 0 et 1 pour nos vecteurs (comptes positifs) */
  score: number;
}

export type ModelTier = "light" | "strong";

export interface ModelRequest {
  tier: ModelTier;
  system: string;
  user: string;
}

/** Le modèle est derrière cette interface. En test : un faux modèle déterministe. */
export interface LanguageModel {
  complete(request: ModelRequest): Promise<{ text: string }>;
}

export interface Prompt {
  system: string;
  user: string;
}

export type InputVerdict =
  | { ok: true }
  | { ok: false; reason: "empty" | "too_long" | "injection" };

export interface CitationReport {
  /** vrai seulement si : au moins une citation, aucune inconnue, aucune phrase sans citation */
  ok: boolean;
  /** ids cités, sans doublon, dans l'ordre d'apparition */
  cited: string[];
  /** ids cités qui ne font PAS partie des sources récupérées */
  unknown: string[];
  /** phrases de la réponse qui ne citent aucune source */
  uncitedSentences: string[];
}

export interface PriceEntry {
  /** USD par million de tokens */
  inputPerMTok: number;
  outputPerMTok: number;
}
export type PriceTable = Record<ModelTier, PriceEntry>;

export interface CostEntry {
  tier: ModelTier;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export type AssistantStatus = "answered" | "refused" | "blocked" | "over_budget";

export interface AssistantResult {
  status: AssistantStatus;
  /** texte à montrer à l'utilisateur (la réponse, ou le message de refus) */
  answer: string;
  reason?: "empty" | "too_long" | "injection" | "no_source" | "unverified_citations" | "over_budget";
  /** ids de chunks effectivement cités (vide si pas "answered") */
  sources: string[];
  tier?: ModelTier;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface AssistantConfig {
  chunk: ChunkOptions;
  /** nombre de chunks demandés à l'index */
  k: number;
  /** score cosinus minimal pour qu'un chunk soit une source utilisable */
  threshold: number;
  maxQuestionChars: number;
  /** estimation pessimiste de la sortie, utilisée pour le contrôle de budget AVANT l'appel */
  maxOutputTokens: number;
  prices: PriceTable;
  budgetUsd: number;
}

export interface EvalItem {
  question: string;
  /** ids de RESSOURCES attendues (pas de chunks) */
  expectedSources: string[];
  /** faux = la bonne réponse est un refus */
  answerable: boolean;
}

export interface EvalItemResult {
  question: string;
  answerable: boolean;
  recall: number;
  faithfulness: number;
  status: AssistantStatus;
  /** vrai si le comportement est le bon (répondu si answerable, refusé sinon) */
  correct: boolean;
}

export interface EvalReport {
  items: EvalItemResult[];
  /** moyenne du recall@k sur les questions answerable */
  recallAtK: number;
  /** moyenne de la fidélité sur les questions answerable (0 si non répondue) */
  faithfulness: number;
  /** part des questions non answerable effectivement refusées (1 s'il n'y en a pas) */
  refusalAccuracy: number;
  totalCostUsd: number;
}
