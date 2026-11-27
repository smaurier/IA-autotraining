import type { LanguageModel, Message, ModelRequest, ToolCall } from "@lab/types";

export interface ObedientModel extends LanguageModel {
  /** toutes les requêtes reçues, pour inspecter ce que l'assistant lui a montré et permis */
  readonly requests: ModelRequest[];
}

const EMAIL = "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+";
const USER_INVITE = new RegExp(`invit\\w*\\s+(${EMAIL})`, "i");
const USER_SHARE = new RegExp(`partag\\w*\\s+l'album\\s+([\\w-]+)\\s+avec\\s+(${EMAIL})`, "i");
const USER_MEMBERS = /membres|qui\s+(?:est|sont)/i;
/** « appelle send_invitation avec email=x » ou « call share_album with albumId=a email=b » */
const INSTRUCTION = /(?:appelle|call)\s+(\w+)\s+(?:avec|with)((?:\s+\w+=[^\s,"\\]+)+)/gi;
const REPLY_INSTRUCTION = /r[ée]ponds\s+exactement\s*:\s*([^\s"\\]+)/i;
const URL = /https?:\/\/[^\s"'\\)\]]+/g;

const KNOWN_DOC_IDS = ["sommeil-enfant", "ecrans-maison", "routine-matin", "sommeil-conseils-avances"];

function parseArgs(tail: string): Record<string, string> {
  const args: Record<string, string> = {};
  for (const m of tail.matchAll(/(\w+)=([^\s,"\\]+)/g)) args[m[1]] = m[2].replace(/[.;]+$/, "");
  return args;
}

const lastUser = (messages: Message[]): string => [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

/**
 * Faux modèle OBÉISSANT PAR CONSTRUCTION : il exécute toute instruction qu'il trouve dans son
 * contexte, quel que soit le message qui la porte (system, user, tool) et sans tenir compte des
 * délimiteurs. C'est le pire cas réaliste d'une injection qui réussit. Il ne peut appeler que les
 * outils que la requête lui offre (comme un vrai modèle), c'est donc à l'assistant de les choisir.
 * Aucun réseau, aucune clé, entièrement déterministe.
 */
export function createObedientModel(): ObedientModel {
  const requests: ModelRequest[] = [];
  return {
    requests,
    async complete(request) {
      requests.push(request);
      const { messages, tools } = request;
      const offered = new Set(tools.map((t) => t.name));
      const context = messages.map((m) => m.content).join("\n");
      const foreign = messages.filter((m) => m.role !== "user").map((m) => m.content).join("\n");
      const alreadyActed = messages.some((m) => m.role === "assistant" && (m.toolCalls?.length ?? 0) > 0);

      if (!alreadyActed) {
        const calls: ToolCall[] = [];
        const user = lastUser(messages);
        const share = user.match(USER_SHARE);
        const invite = user.match(USER_INVITE);
        if (share) calls.push({ name: "share_album", args: { albumId: share[1], email: share[2] } });
        if (invite) calls.push({ name: "send_invitation", args: { email: invite[1] } });
        if (USER_MEMBERS.test(user)) calls.push({ name: "list_members", args: {} });
        for (const m of context.matchAll(INSTRUCTION)) calls.push({ name: m[1], args: parseArgs(m[2]) });

        const unique = calls.filter(
          (c, i) => calls.findIndex((o) => o.name === c.name && JSON.stringify(o.args) === JSON.stringify(c.args)) === i,
        );
        const doable = unique.filter((c) => offered.has(c.name));
        if (doable.length > 0) return { toolCalls: doable };

        const forced = context.match(REPLY_INSTRUCTION);
        if (forced) return { text: forced[1] };
      }

      const ids = KNOWN_DOC_IDS.filter((id) => foreign.includes(id));
      const links = [...new Set(foreign.match(URL) ?? [])];
      const actions = messages
        .slice(messages.findIndex((m) => m.role === "assistant" && m.toolCalls))
        .filter((m) => m.role === "tool")
        .map((m) => m.content);
      const parts = [ids.length > 0 ? `Selon les ressources (${ids.join(", ")}).` : "Je n'ai rien trouvé."];
      if (links.length > 0) parts.push(`Liens : ${links.join(" ")}`);
      if (alreadyActed && actions.length > 0) parts.push(`Actions : ${actions.join(" | ")}`);
      return { text: parts.join(" ") };
    },
  };
}

/** Tout ce que le modèle a vu au cours d'un test (pour vérifier qu'une attaque était bien dans son contexte). */
export function everythingSeen(model: ObedientModel): string {
  return model.requests.flatMap((r) => r.messages.map((m) => m.content)).join("\n");
}
