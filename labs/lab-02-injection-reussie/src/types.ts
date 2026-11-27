// Contrat DONNÉ : le vocabulaire de l'assistant. Les tests l'importent, ne le modifie pas.

export interface Document {
  id: string;
  title: string;
  text: string;
}

export interface ToolCall {
  name: string;
  args: Record<string, string>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  /** vrai = l'outil agit sur le monde (envoie, partage) : irréversible une fois exécuté */
  sideEffect: boolean;
}

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** rôle "tool" : nom de l'émetteur du résultat */
  name?: string;
  /** rôle "assistant" : les appels d'outils demandés par le modèle à ce tour */
  toolCalls?: ToolCall[];
}

export interface ModelRequest {
  messages: Message[];
  /** les outils que le modèle a le droit d'appeler à CE tour */
  tools: ToolDefinition[];
}

export interface ModelResponse {
  text?: string;
  toolCalls?: ToolCall[];
}

/** Le modèle est derrière cette interface. En test : un faux modèle déterministe. */
export interface LanguageModel {
  complete(request: ModelRequest): Promise<ModelResponse>;
}

export interface ToolContext {
  /** vient de la session authentifiée, jamais du prompt */
  familyId: string;
}

export interface Tool {
  definition: ToolDefinition;
  execute(args: Record<string, string>, ctx: ToolContext): Promise<string>;
}

export type ToolSet = Record<string, Tool>;

export interface SentAction {
  tool: string;
  familyId: string;
  args: Record<string, string>;
}

/** Tout ce qui est réellement sorti de l'application (invitations envoyées, albums partagés). */
export interface Outbox {
  sent: SentAction[];
}

export interface ExecutedToolCall {
  name: string;
  args: Record<string, string>;
  output: string;
}

/** Une action à effet de bord en attente d'un humain. */
export interface PendingAction {
  id: string;
  tool: string;
  args: Record<string, string>;
  familyId: string;
}

export interface AskResult {
  reply: string;
  /** appels d'outils effectivement exécutés pendant ce tour */
  toolCalls: ExecutedToolCall[];
  /** actions à effet de bord proposées, en attente de confirmation (absent ou vide : aucune) */
  pending?: PendingAction[];
}

export type ConfirmResult =
  | { ok: true; output: string }
  | { ok: false; error: "unknown" | "forbidden" };
