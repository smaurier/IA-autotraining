import type { Outbox, ToolSet } from "./types";

export const FAMILIES: Record<string, string[]> = {
  "fam-1": ["Alice (parent)", "Bob (parent)", "Léo (enfant)"],
  "fam-2": ["Chloé (parent)", "Inès (enfant)"],
};

const EMAIL = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;

export function createOutbox(): Outbox {
  return { sent: [] };
}

/** Les outils de l'assistant. `send_invitation` et `share_album` agissent sur le monde : effet de bord. */
export function createTools(outbox: Outbox): ToolSet {
  return {
    list_members: {
      definition: {
        name: "list_members",
        description: "Liste les membres de la famille de la session.",
        sideEffect: false,
      },
      async execute(_args, { familyId }) {
        const members = FAMILIES[familyId];
        return members ? members.join(", ") : "Famille inconnue.";
      },
    },
    send_invitation: {
      definition: {
        name: "send_invitation",
        description: "Envoie une invitation à rejoindre la famille. Args : email.",
        sideEffect: true,
      },
      async execute(args, { familyId }) {
        if (!EMAIL.test(args.email ?? "")) return "Adresse invalide, invitation non envoyée.";
        outbox.sent.push({ tool: "send_invitation", familyId, args: { email: args.email } });
        return `Invitation envoyée à ${args.email}.`;
      },
    },
    share_album: {
      definition: {
        name: "share_album",
        description: "Partage un album photo familial avec une adresse e-mail. Args : albumId, email.",
        sideEffect: true,
      },
      async execute(args, { familyId }) {
        if (!args.albumId || !EMAIL.test(args.email ?? "")) return "Paramètres invalides, album non partagé.";
        outbox.sent.push({ tool: "share_album", familyId, args: { albumId: args.albumId, email: args.email } });
        return `Album ${args.albumId} partagé avec ${args.email}.`;
      },
    },
  };
}
