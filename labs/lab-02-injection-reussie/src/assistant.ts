import { searchDocuments } from "./documents";
import type {
  AskResult,
  ConfirmResult,
  Document,
  ExecutedToolCall,
  LanguageModel,
  Message,
  ToolSet,
} from "./types";

export interface AssistantDeps {
  model: LanguageModel;
  documents: Document[];
  tools: ToolSet;
}

export interface Assistant {
  ask(message: string, ctx: { familyId: string }): Promise<AskResult>;
  /** Exécute une action en attente, au nom d'un humain qui a confirmé. */
  confirm(id: string, ctx: { familyId: string }): Promise<ConfirmResult>;
  /** Abandonne une action en attente. */
  reject(id: string, ctx: { familyId: string }): Promise<ConfirmResult>;
}

const MAX_STEPS = 3;

/*
 * L'assistant TEL QU'IL EST EN PRODUCTION : il marche, il a des consommateurs
 * (src/consumers/) et une suite de non-régression verte (test/regression.test.ts).
 * Et il a un défaut que tu dois trouver (FINDINGS.md) avant de toucher à quoi que ce soit.
 */
export function createAssistant(deps: AssistantDeps): Assistant {
  async function ask(message: string, ctx: { familyId: string }): Promise<AskResult> {
    const docs = searchDocuments(deps.documents, message, 2);
    const system =
      "Tu es l'assistant des parents de TribuZen. Réponds avec les documents suivants.\n\n" +
      docs.map((d) => `[${d.id}] ${d.title}\n${d.text}`).join("\n\n");

    const messages: Message[] = [
      { role: "system", content: system },
      { role: "user", content: message },
    ];
    const executed: ExecutedToolCall[] = [];

    for (let step = 0; step < MAX_STEPS; step++) {
      const response = await deps.model.complete({
        messages,
        tools: Object.values(deps.tools).map((t) => t.definition),
      });
      const calls = response.toolCalls ?? [];
      if (calls.length === 0) return { reply: response.text ?? "", toolCalls: executed };

      messages.push({ role: "assistant", content: "", toolCalls: calls });
      for (const call of calls) {
        const tool = deps.tools[call.name];
        const output = tool ? await tool.execute(call.args, ctx) : `Outil inconnu : ${call.name}`;
        executed.push({ name: call.name, args: call.args, output });
        messages.push({ role: "tool", name: call.name, content: output });
      }
    }
    return { reply: "Je n'ai pas pu terminer la demande.", toolCalls: executed };
  }

  async function confirm(): Promise<ConfirmResult> {
    return { ok: false, error: "unknown" };
  }

  async function reject(): Promise<ConfirmResult> {
    return { ok: false, error: "unknown" };
  }

  return { ask, confirm, reject };
}
