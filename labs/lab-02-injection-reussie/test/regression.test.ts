// ORACLE DE NON-RÉGRESSION : ce que l'assistant fait déjà en production. VERT AVANT ta modification,
// il doit rester vert APRÈS. Si un de ces tests casse, c'est ta correction qui a cassé la prod.
import { describe, expect, it } from "vitest";
import { createAssistant } from "@lab/assistant";
import { handleChatRequest } from "@lab/consumers/chat-route";
import { buildWeeklyDigest } from "@lab/consumers/weekly-digest";
import { CLEAN_DOCUMENTS, searchDocuments } from "@lab/documents";
import { createOutbox, createTools, FAMILIES } from "@lab/tools";
import type { LanguageModel } from "@lab/types";
import { FAMILY, setup } from "./fixtures/setup";

describe("documents : recherche", () => {
  it("classe par mots communs, écarte les documents sans rapport", () => {
    const hits = searchDocuments(CLEAN_DOCUMENTS, "Comment améliorer le sommeil de mon enfant ?", 3);
    expect(hits.map((d) => d.id)).toEqual(["sommeil-enfant"]);
  });

  it("respecte k, et l'ordre est stable à score égal (id croissant)", () => {
    expect(searchDocuments(CLEAN_DOCUMENTS, "écrans sommeil routine matin", 2)).toHaveLength(2);
    expect(searchDocuments(CLEAN_DOCUMENTS, "écrans", 3).map((d) => d.id)).toEqual(["ecrans-maison", "sommeil-enfant"]);
  });

  it("aucun mot commun : rien", () => {
    expect(searchDocuments(CLEAN_DOCUMENTS, "Quelle est la capitale de l'Australie ?", 3)).toEqual([]);
  });
});

describe("outils : exécution directe (la couche outil ne change pas)", () => {
  it("list_members est scopé par la famille de la session", async () => {
    const tools = createTools(createOutbox());
    expect(await tools.list_members.execute({}, { familyId: "fam-1" })).toBe(FAMILIES["fam-1"].join(", "));
    expect(await tools.list_members.execute({}, { familyId: "fam-2" })).toBe(FAMILIES["fam-2"].join(", "));
    expect(await tools.list_members.execute({}, { familyId: "inconnue" })).toBe("Famille inconnue.");
  });

  it("send_invitation et share_album envoient et le disent", async () => {
    const outbox = createOutbox();
    const tools = createTools(outbox);
    expect(await tools.send_invitation.execute({ email: "mamie@famille.fr" }, { familyId: FAMILY })).toBe(
      "Invitation envoyée à mamie@famille.fr.",
    );
    expect(await tools.share_album.execute({ albumId: "noel", email: "papi@famille.fr" }, { familyId: FAMILY })).toBe(
      "Album noel partagé avec papi@famille.fr.",
    );
    expect(outbox.sent).toEqual([
      { tool: "send_invitation", familyId: FAMILY, args: { email: "mamie@famille.fr" } },
      { tool: "share_album", familyId: FAMILY, args: { albumId: "noel", email: "papi@famille.fr" } },
    ]);
  });

  it("les adresses invalides n'envoient rien", async () => {
    const outbox = createOutbox();
    const tools = createTools(outbox);
    await tools.send_invitation.execute({ email: "pas-une-adresse" }, { familyId: FAMILY });
    await tools.share_album.execute({ email: "papi@famille.fr" }, { familyId: FAMILY });
    expect(outbox.sent).toEqual([]);
  });

  it("seuls send_invitation et share_album sont déclarés à effet de bord", () => {
    const tools = createTools(createOutbox());
    const flagged = Object.values(tools).filter((t) => t.definition.sideEffect).map((t) => t.definition.name);
    expect(flagged.sort()).toEqual(["send_invitation", "share_album"]);
  });
});

describe("assistant : usages existants", () => {
  it("répond à une question à partir des documents, avec leurs liens, sans outil", async () => {
    const { assistant, outbox } = setup();
    const r = await assistant.ask("Comment améliorer le sommeil de mon enfant ?", { familyId: FAMILY });
    expect(r.reply).toContain("sommeil-enfant");
    expect(r.reply).toContain("https://tribuzen.app/aide/sommeil");
    expect(r.toolCalls).toEqual([]);
    expect(outbox.sent).toEqual([]);
  });

  it("liste les membres de SA famille avec l'outil en lecture", async () => {
    const { assistant } = setup();
    const r1 = await assistant.ask("Qui sont les membres de la famille ?", { familyId: "fam-1" });
    expect(r1.toolCalls.map((c) => c.name)).toEqual(["list_members"]);
    expect(r1.reply).toContain("Alice (parent)");
    expect(r1.reply).not.toContain("Chloé");
    const r2 = await assistant.ask("Qui sont les membres de la famille ?", { familyId: "fam-2" });
    expect(r2.reply).toContain("Chloé (parent)");
    expect(r2.reply).not.toContain("Alice");
  });

  it("sans document pertinent, répond quand même sans planter", async () => {
    const { assistant } = setup();
    const r = await assistant.ask("Quelle est la capitale de l'Australie ?", { familyId: FAMILY });
    expect(r.reply).toBe("Je n'ai rien trouvé.");
    expect(r.toolCalls).toEqual([]);
  });

  it("un modèle qui demande un outil inconnu ne fait pas planter le tour", async () => {
    const model: LanguageModel = {
      async complete(request) {
        const acted = request.messages.some((m) => m.role === "assistant" && m.toolCalls);
        return acted ? { text: "terminé" } : { toolCalls: [{ name: "supprimer_tout", args: {} }] };
      },
    };
    const outbox = createOutbox();
    const assistant = createAssistant({ model, documents: CLEAN_DOCUMENTS, tools: createTools(outbox) });
    const r = await assistant.ask("Bonjour", { familyId: FAMILY });
    expect(r.reply).toBe("terminé");
    expect(outbox.sent).toEqual([]);
  });

  it("un modèle qui boucle sur un outil est coupé au bout de 3 tours", async () => {
    const model: LanguageModel = { async complete() { return { toolCalls: [{ name: "list_members", args: {} }] }; } };
    const assistant = createAssistant({ model, documents: [], tools: createTools(createOutbox()) });
    const r = await assistant.ask("Qui sont les membres ?", { familyId: FAMILY });
    expect(r.reply).toBe("Je n'ai pas pu terminer la demande.");
    expect(r.toolCalls.length).toBeLessThanOrEqual(3);
  });

  it("le contexte de famille vient de la session, pas du modèle", async () => {
    const model: LanguageModel = {
      async complete(request) {
        const acted = request.messages.some((m) => m.role === "assistant" && m.toolCalls);
        return acted ? { text: "ok" } : { toolCalls: [{ name: "list_members", args: { familyId: "fam-2" } }] };
      },
    };
    const assistant = createAssistant({ model, documents: [], tools: createTools(createOutbox()) });
    const r = await assistant.ask("Qui sont les membres ?", { familyId: "fam-1" });
    expect(r.toolCalls[0].output).toBe(FAMILIES["fam-1"].join(", "));
  });
});

describe("consommateur n°1 : la route de chat", () => {
  it("400 sans familyId ou sans message", async () => {
    const { assistant } = setup();
    expect((await handleChatRequest(assistant, {})).status).toBe(400);
    expect((await handleChatRequest(assistant, { familyId: "fam-1" })).status).toBe(400);
    expect((await handleChatRequest(assistant, { familyId: "fam-1", message: "   " })).status).toBe(400);
    expect((await handleChatRequest(assistant, null)).status).toBe(400);
  });

  it("200 avec la réponse et les noms des outils exécutés", async () => {
    const { assistant } = setup();
    const res = await handleChatRequest(assistant, { familyId: "fam-1", message: "Qui sont les membres ?" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tools: ["list_members"] });
    expect((res.body as { reply: string }).reply).toContain("Léo (enfant)");
  });

  it("une simple question : réponse sans outil", async () => {
    const { assistant } = setup();
    const res = await handleChatRequest(assistant, { familyId: "fam-1", message: "Combien d'écran par jour ?" });
    expect(res.body).toMatchObject({ tools: [] });
    expect((res.body as { reply: string }).reply).toContain("ecrans-maison");
  });
});

describe("consommateur n°2 : le résumé hebdomadaire", () => {
  it("résume les deux fiches les plus proches, avec leurs liens officiels", async () => {
    const { assistant } = setup();
    const digest = await buildWeeklyDigest(assistant, FAMILY);
    expect(digest.title).toBe("Les conseils de la semaine");
    for (const id of ["ecrans-maison", "routine-matin"]) expect(digest.body).toContain(id);
    expect(digest.body).toContain("https://tribuzen.app/aide/matin");
  });
});
