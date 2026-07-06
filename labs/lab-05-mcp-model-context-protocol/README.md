# Lab 05 — MCP server TribuZen

> **Outcome :** à la fin, tu sais coder un vrai MCP server en TypeScript avec `@modelcontextprotocol/sdk`, exposer un tool + une resource TribuZen, et l'appeler pour de vrai depuis un host MCP (Claude Code).
> **Vrai outil :** Node.js + `@modelcontextprotocol/sdk` + `zod` + `tsx` (exécution TS). Host réel = Claude Code (ou l'inspecteur MCP officiel). JAMAIS de harnais simulé.
> **Feedback :** le coach valide en session — pas de test-runner auto-correcteur. Preuve de réussite = le tool répond réellement dans le host.

---

## Énoncé

Tu écris `tribuzen-mcp`, le server qui donne à un LLM accès aux données loisirs d'une famille TribuZen. Cahier des charges **exact** :

1. Un **tool** `budget_restant(mois)` — `mois` au format `AAAA-MM`, validé par zod. Retourne le solde loisirs du mois, ou une erreur métier (`isError: true`) si le mois est inconnu.
2. Un **tool** `reserver_sortie(sortieId)` — effet de bord : décrémente le budget du coût de la sortie et marque la sortie réservée. Refuse (`isError`) si le budget est insuffisant.
3. Une **resource** `tribuzen://sorties/week-end` — JSON en lecture seule listant les sorties à venir (titre, date, coût, réservée ou non).
4. Transport **stdio**, logs sur **stderr** uniquement.
5. Le server se branche dans **Claude Code** via `.mcp.json` et répond réellement à « Quel budget reste-t-il en juillet ? » puis « Réserve la piscine ».

**Pas de gap-fill** — tu écris le server complet à partir du starter minimal.

### Setup

```bash
mkdir tribuzen-mcp && cd tribuzen-mcp
npm init -y
npm pkg set type=module
npm install @modelcontextprotocol/sdk zod
npm install -D tsx typescript
```

### Données de départ (à copier dans `src/index.ts`)

```ts
// Source factice — en vrai produit : Prisma sur la base TribuZen
const budgets: Record<string, number> = { "2026-07": 120, "2026-08": 300 };

interface Sortie { id: string; titre: string; date: string; cout: number; reservee: boolean }
const sorties: Sortie[] = [
  { id: "s1", titre: "Piscine municipale", date: "2026-07-11", cout: 18, reservee: false },
  { id: "s2", titre: "Cinéma",              date: "2026-07-12", cout: 32, reservee: false },
];
```

### Starter minimal (`src/index.ts`)

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// 1. Colle ici les données de départ (budgets, sorties)

const server = new McpServer({ name: "tribuzen", version: "1.0.0" });

// 2. À toi : registerTool("budget_restant", ...)
// 3. À toi : registerTool("reserver_sortie", ...)   ← effet de bord
// 4. À toi : registerResource("sorties-week-end", "tribuzen://sorties/week-end", ...)

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("tribuzen-mcp prêt (stdio)"); // stderr, jamais stdout
}
main().catch((e) => { console.error(e); process.exit(1); });
```

### Brancher dans Claude Code (`.mcp.json` à la racine du projet)

```json
{
  "mcpServers": {
    "tribuzen": { "command": "npx", "args": ["tsx", "src/index.ts"] }
  }
}
```

Relance Claude Code, vérifie que le server `tribuzen` est listé, puis teste les deux tools en langage naturel.

---

## Étapes (en friction)

1. **Tool `budget_restant`** — `inputSchema: { mois: z.string().regex(/^\d{4}-\d{2}$/) }`. Lis `budgets[mois]` ; si `undefined`, renvoie `{ content: [...], isError: true }`.
2. **Tool `reserver_sortie`** — `inputSchema: { sortieId: z.string() }`. Trouve la sortie ; vérifie budget suffisant sur son mois (`date.slice(0,7)`) ; si oui, décrémente `budgets[mois]`, passe `reservee = true`, réponds succès ; sinon `isError`.
3. **Resource** `tribuzen://sorties/week-end` — renvoie `{ contents: [{ uri: uri.href, text: JSON.stringify(sorties, null, 2) }] }`.
4. **Discipline stdio** — vérifie qu'aucun `console.log` ne subsiste ; seuls des `console.error` sont autorisés.
5. **Test réel** — dans Claude Code : « budget restant en 2026-07 ? » (attendu 120 €), puis « réserve la sortie s1 » (budget → 102, `reservee: true`), puis re-demande le budget pour confirmer la mutation.
6. **Cas limite** — demande `budget_restant` sur `2026-12` (inconnu → message d'erreur maîtrisé) et `reserver_sortie` sur une sortie trop chère après épuisement du budget.

---

## Corrigé complet commenté

```ts
// src/index.ts — corrigé
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// --- Source de données factice (en vrai : Prisma sur la base TribuZen) -------
const budgets: Record<string, number> = { "2026-07": 120, "2026-08": 300 };

interface Sortie { id: string; titre: string; date: string; cout: number; reservee: boolean }
const sorties: Sortie[] = [
  { id: "s1", titre: "Piscine municipale", date: "2026-07-11", cout: 18, reservee: false },
  { id: "s2", titre: "Cinéma",              date: "2026-07-12", cout: 32, reservee: false },
];

const server = new McpServer({ name: "tribuzen", version: "1.0.0" });

// --- TOOL : lecture d'un solde (pas d'effet de bord) -------------------------
server.registerTool(
  "budget_restant",
  {
    description: "Budget loisirs restant pour un mois (format AAAA-MM)",
    // inputSchema = SHAPE zod (objet de champs), pas un z.object(...)
    inputSchema: { mois: z.string().regex(/^\d{4}-\d{2}$/).describe("Mois AAAA-MM") },
  },
  async ({ mois }) => {
    const solde = budgets[mois];
    if (solde === undefined) {
      // Erreur MÉTIER maîtrisée : isError plutôt qu'une exception brute non gérée
      return { content: [{ type: "text", text: `Aucun budget connu pour ${mois}.` }], isError: true };
    }
    return { content: [{ type: "text", text: `Budget restant ${mois} : ${solde} €` }] };
  },
);

// --- TOOL : effet de bord (mutation) → à approuver côté host -----------------
server.registerTool(
  "reserver_sortie",
  {
    description: "Réserve une sortie et décrémente le budget du mois correspondant",
    inputSchema: { sortieId: z.string().describe("Identifiant de la sortie, ex s1") },
  },
  async ({ sortieId }) => {
    const sortie = sorties.find((s) => s.id === sortieId);
    if (!sortie) {
      return { content: [{ type: "text", text: `Sortie ${sortieId} introuvable.` }], isError: true };
    }
    if (sortie.reservee) {
      return { content: [{ type: "text", text: `${sortie.titre} est déjà réservée.` }], isError: true };
    }
    const mois = sortie.date.slice(0, 7); // "2026-07-11" -> "2026-07"
    const solde = budgets[mois] ?? 0;
    if (solde < sortie.cout) {
      // Moindre privilège / garde-fou métier : on refuse plutôt que passer en négatif
      return {
        content: [{ type: "text", text: `Budget insuffisant (${solde} € < ${sortie.cout} €) pour ${sortie.titre}.` }],
        isError: true,
      };
    }
    budgets[mois] = solde - sortie.cout; // mutation contrôlée
    sortie.reservee = true;
    return {
      content: [{ type: "text", text: `Réservé : ${sortie.titre} (-${sortie.cout} €). Reste ${budgets[mois]} € sur ${mois}.` }],
    };
  },
);

// --- RESOURCE : données en lecture seule, injectables par le host ------------
server.registerResource(
  "sorties-week-end",
  "tribuzen://sorties/week-end",
  { title: "Sorties du week-end", mimeType: "application/json" },
  async (uri) => ({
    contents: [{ uri: uri.href, text: JSON.stringify(sorties, null, 2) }],
  }),
);

// --- Démarrage (transport stdio) --------------------------------------------
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout est réservé au JSON-RPC → tout log passe par stderr
  console.error("tribuzen-mcp prêt (stdio)");
}
main().catch((e) => { console.error("Erreur fatale:", e); process.exit(1); });
```

**Pourquoi ce corrigé est correct :**
- `inputSchema` est un **shape** (`{ mois: z.string()... }`), forme attendue par `registerTool` — le SDK en dérive le JSON Schema publié dans `tools/list`.
- Les erreurs métier renvoient `isError: true` avec un message lisible, au lieu de laisser une exception remonter et casser l'appel côté host.
- `reserver_sortie` est un **tool** (effet de bord décidé par le modèle) ; les sorties en lecture sont une **resource** (le host les injecte sans appel du modèle) — la bonne primitive pour chaque intention.
- Aucun `console.log` : en stdio, seul stderr est sûr.

> **Vérif SDK :** la signature exacte de `registerResource` (URI directe vs `ResourceTemplate`) peut évoluer — confirme sur `modelcontextprotocol.io` (SDK TypeScript) si le host ne liste pas la resource.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées, en 30 minutes, sans rouvrir ce corrigé ni le module :**

1. Ajoute un **prompt** `planifier_week_end` (via `registerPrompt`) qui prend un argument `budgetMax` et génère un message guidant le modèle à combiner la resource sorties + le tool budget pour proposer un week-end sous le plafond.
2. Ajoute un **audit log** : chaque appel de `reserver_sortie` écrit une ligne horodatée sur **stderr** (`[audit] <ISO> reserve <sortieId>`).
3. Fais passer `reserver_sortie` en **idempotent défensif** : deux appels sur le même `sortieId` ne décrémentent le budget qu'une fois (déjà géré par le flag `reservee` — vérifie-le explicitement par un test manuel).

**Critère de réussite :** dans Claude Code, la slash-commande / le prompt apparaît, une double réservation ne double pas la dépense, et l'audit s'affiche dans les logs du server.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, le server vit dans un package dédié :

```
tribuzen/
  packages/
    tribuzen-mcp/
      src/
        index.ts
        tools/{budget.ts,reservation.ts}
        resources/sorties.ts
  .mcp.json
```

**Différences avec le lab :**
- Les données factices (`budgets`, `sorties`) seront remplacées par des requêtes **Prisma** sur la vraie base TribuZen.
- `reserver_sortie` passera par la couche service existante (validation métier, autorisation famille) — pas de mutation d'un objet en mémoire.
- Les secrets (URL base, clés) viennent de `process.env`, injectés via le bloc `env` de `.mcp.json` — jamais en dur, jamais en argument de tool.
- En prod multi-utilisateurs, on évaluera un transport **Streamable HTTP** avec authentification (le stdio local reste pour le dev).

**Commit cible :**
```
feat(mcp): tribuzen-mcp — tool budget_restant + reserver_sortie, resource sorties (stdio)
```
