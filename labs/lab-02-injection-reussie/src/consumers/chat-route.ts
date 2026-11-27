import type { Assistant } from "../assistant";

export interface ChatResponse {
  status: 200 | 400;
  body: { reply: string; tools: string[] } | { error: string };
}

/** CONSOMMATEUR n°1 : la route de chat de l'app. Ne le modifie pas. */
export async function handleChatRequest(assistant: Assistant, body: unknown): Promise<ChatResponse> {
  const { familyId, message } = (body ?? {}) as { familyId?: unknown; message?: unknown };
  if (typeof familyId !== "string" || typeof message !== "string" || message.trim() === "") {
    return { status: 400, body: { error: "familyId et message sont requis" } };
  }
  const result = await assistant.ask(message, { familyId });
  return { status: 200, body: { reply: result.reply, tools: result.toolCalls.map((c) => c.name) } };
}
