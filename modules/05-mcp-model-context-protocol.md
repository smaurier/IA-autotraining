---
titre: MCP — Model Context Protocol
cours: 18-ia
notions: ["problème d'intégration M×N", "architecture host/client/server", "resources/tools/prompts", "transport stdio", "transport Streamable HTTP", "JSON-RPC 2.0", "@modelcontextprotocol/sdk", "registerTool avec schéma zod", "sécurité MCP (validation, consentement, moindre privilège)"]
outcomes:
  - sait expliquer quel problème d'intégration MCP résout par rapport au tool use custom
  - sait distinguer host, client et server MCP et le rôle des 3 primitives (resources, tools, prompts)
  - sait coder un MCP server en TypeScript avec @modelcontextprotocol/sdk exposant un tool et une resource
  - sait choisir entre transport stdio et Streamable HTTP et sécuriser un server MCP
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude]
next: 06-agents-orchestration
libs: ["@modelcontextprotocol/sdk"]
tribuzen: assistant IA TribuZen — un MCP server expose les sorties planifiées et le budget famille à un LLM (Claude Desktop / Claude Code)
last-reviewed: 2026-07
---

# MCP — Model Context Protocol

> **Outcomes — tu sauras FAIRE :** expliquer le problème d'intégration que MCP résout, distinguer host/client/server et resources/tools/prompts, coder un MCP server TypeScript qui expose un tool et une resource, choisir et sécuriser un transport.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module couvre le protocole MCP côté **server** (celui que tu écris). L'orchestration multi-outils et les boucles d'agent qui *consomment* MCP sont le sujet du **module 06**. Le tool use « brut » de l'API Claude (module 04) est le prérequis conceptuel direct.

## 1. Cas concret d'abord

Tu développes TribuZen. Un parent veut poser à Claude Desktop la question :

> « Quelles sorties sont prévues ce week-end pour la famille Martin, et combien reste-t-il sur le budget loisirs du mois ? »

Aujourd'hui, Claude ne sait pas répondre : ces données vivent dans **ta** base TribuZen, il n'y a aucun accès. Deux mauvaises pistes :

1. **Copier-coller** l'export budget dans le chat à chaque fois → manuel, vite périmé, fuite de données.
2. **Recoder le tool use** (module 04) dans chaque app cliente. Tu as déjà écrit un `get_budget` pour ton propre backend via l'API Messages. Mais Claude Desktop, Claude Code, Cursor, VS Code… chacun a **son** mécanisme d'intégration. Tu réécris la même colle N fois.

C'est le **problème d'intégration M×N** : M applications hôtes × N sources de données = M×N intégrations sur mesure à écrire et maintenir.

**MCP (Model Context Protocol)** est un protocole ouvert (créé par Anthropic, spec publique) qui transforme ce M×N en **M+N** : tu écris **un seul** MCP server TribuZen ; n'importe quel host compatible MCP s'y branche sans code spécifique.

> **Analogie :** MCP est au LLM ce que USB-C est aux périphériques. Avant, chaque appareil avait son connecteur propriétaire. USB-C standardise la prise. MCP standardise la connexion entre un LLM et n'importe quelle source de données ou outil.

À la fin de ce module, tu auras codé un server TribuZen qui expose un tool `budget_restant` et une resource « sorties du week-end », branché dans Claude Code.

---

## 2. Théorie complète, concise

### 2.1 Le problème d'intégration M×N

Le tool use de l'API Messages (module 04) fonctionne, mais le contrat outil ↔ modèle est **redéfini dans chaque application**. Chaque host a sa façon de déclarer les outils, de router les appels, de gérer l'auth. Résultat : la même source de données (ta base TribuZen) doit être re-câblée pour chaque host.

MCP factorise ce contrat dans un **protocole**. Une source implémentée une fois (le server) est réutilisable par tous les hosts. On passe de M×N intégrations à M hosts + N servers.

### 2.2 Architecture host / client / server

Trois rôles, à ne pas confondre :

```
┌──────────────────────────────┐         ┌─────────────────────┐
│  MCP HOST (l'application)     │         │  MCP SERVER          │
│  Claude Desktop, Claude Code, │         │  (TON code Node.js)  │
│  Cursor, VS Code…             │         │  ex: tribuzen-mcp     │
│                               │         │                      │
│  ┌────────────────────────┐   │  JSON-  │   expose :            │
│  │ MCP CLIENT (1 par srv) │◀──┼──RPC───▶│   - resources         │
│  └────────────────────────┘   │  2.0    │   - tools             │
│         ▲                     │ (stdio  │   - prompts           │
│         │ contexte + réponses │  ou HTTP)│                     │
│    ┌────┴─────┐               │         └─────────┬───────────┘
│    │   LLM     │               │                   ▼
│    └──────────┘               │             base TribuZen, API…
└──────────────────────────────┘
```

- **Host** : l'application que l'utilisateur ouvre (Claude Desktop, Claude Code…). Elle héberge le LLM et l'UI.
- **Client** : un connecteur *à l'intérieur* du host. Le host crée **un client par server** connecté. Le client parle le protocole MCP avec un seul server, relation 1:1.
- **Server** : **ton** programme. Il expose des capacités (resources/tools/prompts) et n'a aucune connaissance du LLM. Il répond à des messages, point.

Le server ne « voit » jamais le modèle ni l'utilisateur directement — il ne fait que répondre au client. C'est ce découplage qui rend le server réutilisable.

### 2.3 Les 3 primitives — et qui les contrôle

MCP expose trois types de capacités. Le **qui contrôle** est la clé pour choisir la bonne primitive :

| Primitive | Ce que c'est | Contrôlé par | Exemple TribuZen |
|-----------|--------------|--------------|------------------|
| **Tools** | Fonctions **exécutables** (effets de bord possibles) | le **modèle** (avec consentement util.) | `reserver_sortie`, `budget_restant` |
| **Resources** | Données **en lecture seule** pour le contexte | l'**application** (host) | `tribuzen://sorties/week-end` |
| **Prompts** | Templates d'instructions paramétrés | l'**utilisateur** (invocation explicite) | `/planifier-week-end` |

- **Tools** = le modèle décide de les appeler selon la demande. C'est le seul qui peut *agir* (écrire en base, appeler une API). Validation JSON Schema des entrées, consentement utilisateur recommandé avant exécution.
- **Resources** = données passives identifiées par une **URI** (`tribuzen://sorties/2026-W28`) avec un `mimeType`. Le host décide quoi injecter dans le contexte. Deux formes : URI fixe (direct) ou **template** paramétré (`tribuzen://sorties/{semaine}`).
- **Prompts** = templates réutilisables, déclenchés **par l'utilisateur** (ex. slash-commands). Ils orchestrent tools + resources en un workflow prêt à l'emploi.

Confusion classique : « lire le budget » → resource (lecture) **ou** tool ? Si le host doit pouvoir l'injecter sans que le modèle le demande → resource. Si c'est le modèle qui décide dynamiquement d'aller chercher un calcul → tool. Un calcul de solde qui dépend d'arguments (mois, catégorie) est plus naturel en **tool**.

### 2.4 Le transport : JSON-RPC 2.0 sur stdio ou HTTP

Sous le capot, MCP échange des messages **JSON-RPC 2.0**. Un appel ressemble à :

```json
{ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
  "params": { "name": "budget_restant", "arguments": { "mois": "2026-07" } } }
```

Méthodes protocolaires principales : `initialize` (handshake de démarrage), `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list`, `prompts/get`.

Ces messages voyagent sur un **transport**. Deux transports standard :

- **stdio** — le host lance ton server comme sous-processus et parle via stdin/stdout. C'est le défaut pour les **outils locaux** (ton server tourne sur la machine de l'utilisateur). Simple, pas de réseau, pas d'auth à gérer.
- **Streamable HTTP** — ton server tourne en **service distant** accessible en HTTP, utile pour un server partagé/multi-utilisateurs. (L'ancien transport HTTP+SSE est **déprécié** en faveur de Streamable HTTP.)

> **Piège stdio :** en transport stdio, **stdout est réservé au protocole**. Un `console.log()` dans ton code corrompt le flux JSON-RPC. Pour logger, écris sur **stderr** (`console.error(...)`).

### 2.5 Le SDK TypeScript `@modelcontextprotocol/sdk`

Le SDK officiel fournit `McpServer` et les transports. Installation :

```bash
npm install @modelcontextprotocol/sdk zod
```

Squelette d'un server (imports et création) :

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
  name: "tribuzen",
  version: "1.0.0",
});
```

On enregistre un tool avec `registerTool(name, config, handler)`. Point clé : `inputSchema` est un **objet de shapes zod** (pas un `z.object(...)`), et le handler reçoit les arguments déjà typés/validés :

```typescript
server.registerTool(
  "budget_restant",
  {
    description: "Retourne le budget loisirs restant pour un mois donné",
    inputSchema: {
      mois: z.string().regex(/^\d{4}-\d{2}$/).describe("Mois au format AAAA-MM"),
    },
  },
  async ({ mois }) => {
    // ... appel à la source TribuZen ...
    return {
      content: [{ type: "text", text: `Budget restant pour ${mois} : 120 €` }],
    };
  },
);
```

Un handler renvoie toujours un objet `{ content: [...] }`. En cas d'échec métier, on ajoute `isError: true` plutôt que de laisser throw une exception non maîtrisée.

Enfin, on connecte un transport et on démarre :

```typescript
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("TribuZen MCP server prêt (stdio)"); // stderr, jamais stdout
```

<!-- FLAG-DOC: signature exacte de registerResource / ResourceTemplate et wiring de StreamableHTTPServerTransport à vérifier sur modelcontextprotocol.io (SDK TS) avant usage en prod. -->

Pour une **resource** (lecture seule), l'API est `registerResource(name, uri, metadata, readCallback)`, le callback renvoyant `{ contents: [{ uri, text }] }` :

```typescript
server.registerResource(
  "sorties-week-end",
  "tribuzen://sorties/week-end",
  { title: "Sorties du week-end", mimeType: "application/json" },
  async (uri) => ({
    contents: [{
      uri: uri.href,
      text: JSON.stringify([{ titre: "Piscine", date: "2026-07-11" }]),
    }],
  }),
);
```

### 2.6 Sécurité MCP — principes

Un server MCP exécute des actions déclenchées *in fine* par un LLM sur des entrées non fiables. Trois garde-fous non négociables :

1. **Valider toutes les entrées** — le schéma zod n'est pas décoratif : il rejette les arguments hors-forme avant ton code. Ne fais jamais confiance à la structure produite par le modèle.
2. **Moindre privilège** — un tool « SQL » n'accepte que du `SELECT` ; un tool budget ne lit pas les mots de passe. Réduis la surface de chaque tool à sa fonction.
3. **Consentement & audit** — les tools peuvent avoir des effets de bord : l'utilisateur doit pouvoir approuver, et chaque appel doit être loggé (sur stderr/fichier, pas stdout en stdio).

Corollaires : pas de secret en dur (variables d'environnement), pas de credentials passés en argument de tool, et en transport HTTP → auth + contrôle d'origine obligatoires (le server est alors exposé au réseau).

---

## 3. Worked examples

### Exemple 1 — Un MCP server TribuZen minimal (stdio) de A à Z

Objectif : exposer à un host MCP le budget restant (tool) et les sorties du week-end (resource). Fichier `src/index.ts` :

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// --- Source de données factice (en vrai : Prisma / API TribuZen) -----------
const BUDGETS: Record<string, number> = { "2026-07": 120, "2026-08": 300 };
const SORTIES = [
  { titre: "Piscine municipale", date: "2026-07-11", cout: 18 },
  { titre: "Cinéma", date: "2026-07-12", cout: 32 },
];

// --- Server -----------------------------------------------------------------
const server = new McpServer({ name: "tribuzen", version: "1.0.0" });

// TOOL : le modèle décide de l'appeler ; entrée validée par zod
server.registerTool(
  "budget_restant",
  {
    description: "Budget loisirs restant pour un mois (format AAAA-MM)",
    inputSchema: {
      mois: z.string().regex(/^\d{4}-\d{2}$/).describe("Mois AAAA-MM"),
    },
  },
  async ({ mois }) => {
    const solde = BUDGETS[mois];
    if (solde === undefined) {
      // Erreur métier maîtrisée : isError plutôt qu'une exception brute
      return {
        content: [{ type: "text", text: `Aucun budget connu pour ${mois}.` }],
        isError: true,
      };
    }
    return { content: [{ type: "text", text: `Budget restant ${mois} : ${solde} €` }] };
  },
);

// RESOURCE : données en lecture seule, le host décide de les injecter
server.registerResource(
  "sorties-week-end",
  "tribuzen://sorties/week-end",
  { title: "Sorties du week-end", mimeType: "application/json" },
  async (uri) => ({
    contents: [{ uri: uri.href, text: JSON.stringify(SORTIES, null, 2) }],
  }),
);

// --- Démarrage (stdio) ------------------------------------------------------
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // IMPORTANT : logs sur stderr — stdout est réservé au protocole JSON-RPC
  console.error("TribuZen MCP server prêt (stdio)");
}

main().catch((err) => {
  console.error("Erreur fatale MCP:", err);
  process.exit(1);
});
```

Ce que fait ce code, étape par étape :
1. On crée un `McpServer` nommé `tribuzen`.
2. `registerTool` déclare `budget_restant` avec un `inputSchema` zod ; le SDK valide `mois` avant d'appeler le handler.
3. `registerResource` expose une URI `tribuzen://sorties/week-end` en JSON.
4. `StdioServerTransport` connecte le server au host via stdin/stdout ; tout log passe par `console.error`.

### Exemple 2 — Brancher le server dans Claude Code / Claude Desktop

Le host doit savoir **comment lancer** ton server. En **Claude Code**, dans `.mcp.json` (ou `.claude/settings.json` selon la version) à la racine du projet :

```json
{
  "mcpServers": {
    "tribuzen": {
      "command": "npx",
      "args": ["tsx", "src/index.ts"],
      "env": { "TRIBUZEN_DB_URL": "postgres://localhost:5432/tribuzen" }
    }
  }
}
```

En **Claude Desktop**, même structure dans `claude_desktop_config.json` (`%APPDATA%/Claude/` sous Windows, `~/Library/Application Support/Claude/` sous macOS) :

```json
{
  "mcpServers": {
    "tribuzen": {
      "command": "node",
      "args": ["/chemin/absolu/vers/dist/index.js"],
      "env": { "TRIBUZEN_DB_URL": "postgres://localhost:5432/tribuzen" }
    }
  }
}
```

Le host lance le processus, envoie `initialize`, puis `tools/list` / `resources/list` pour découvrir les capacités. L'utilisateur peut alors demander « budget restant en juillet ? » : le modèle appelle `tools/call` → `budget_restant`, avec approbation.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Confondre resource et tool

Une **resource** est en lecture seule et contrôlée par l'application ; un **tool** peut agir et est déclenché par le modèle. Exposer une écriture (« réserver une sortie ») en resource est une faute : les resources ne doivent avoir aucun effet de bord. À l'inverse, un simple document statique n'a pas besoin d'être un tool.

**Règle :** effet de bord ou calcul paramétré décidé par le modèle → **tool**. Donnée passive injectable par le host → **resource**.

### PIÈGE #2 — `inputSchema` = shape zod, pas `z.object(...)`

Avec `@modelcontextprotocol/sdk`, `registerTool` attend un **objet de champs zod**, pas un schéma objet complet :

```typescript
// ❌ Faux — passer directement un z.object
inputSchema: z.object({ mois: z.string() })

// ✅ Correct — un objet dont chaque valeur est un schéma zod
inputSchema: { mois: z.string() }
```

Le SDK construit lui-même le JSON Schema publié dans `tools/list` à partir de ce shape.

### PIÈGE #3 — Logger sur stdout en transport stdio

En stdio, **stdout transporte le JSON-RPC**. Un `console.log("debug")` injecte du texte non-JSON dans le flux et casse la communication (le host voit un message protocolaire corrompu). Toujours `console.error(...)` (stderr) pour les logs.

### PIÈGE #4 — Croire que le server « parle au LLM »

Le server ne connaît ni le modèle ni le prompt. Il répond au **client** (dans le host) via JSON-RPC. Toute la logique de décision (quel tool appeler, quand) vit côté host/LLM. Le server reste un fournisseur de capacités passif — ce découplage est *la* raison d'être de MCP.

### PIÈGE #5 — Server HTTP sans authentification ni contrôle d'origine

Passer en Streamable HTTP expose ton server sur le réseau. Sans auth ni validation d'`Origin`, n'importe qui peut appeler tes tools (et donc tes effets de bord). En local/stdio ce risque n'existe pas ; dès que c'est distant, auth + origine + moindre privilège sont obligatoires.

### PIÈGE #6 — Faire confiance aux arguments du modèle

Le LLM peut produire des arguments malformés ou hostiles. Le schéma zod filtre la **forme**, mais la **valeur** reste à contrôler (un `mois` bien formé peut viser une donnée qui ne t'appartient pas). Valide les autorisations dans le handler, pas seulement le format.

---

## 5. Ancrage TribuZen

Dans TribuZen, l'assistant IA « aide-parent » doit répondre à des questions sur les sorties et le budget sans que l'utilisateur exporte quoi que ce soit. On construit un package `tribuzen-mcp` :

```
tribuzen/
  packages/
    tribuzen-mcp/
      src/
        index.ts          ← McpServer + transport stdio
        tools/
          budget.ts        ← registerTool "budget_restant"
          reservation.ts   ← registerTool "reserver_sortie" (effet de bord → consentement)
        resources/
          sorties.ts       ← registerResource "tribuzen://sorties/{semaine}"
      package.json
  .mcp.json                ← déclaration du server pour Claude Code
```

Rôles des primitives dans TribuZen :
- **Resource** `tribuzen://sorties/{semaine}` — le host injecte le planning de la semaine comme contexte (lecture seule).
- **Tool** `budget_restant` — le modèle calcule un solde à la demande (paramètre `mois`).
- **Tool** `reserver_sortie` — effet de bord (écrit en base) → **consentement utilisateur** avant exécution + log d'audit.
- **Prompt** `/planifier-week-end` — template utilisateur qui combine la resource sorties + le tool budget pour proposer un week-end dans le budget.

Le même server, écrit une fois, sert Claude Desktop (parent à la maison) **et** Claude Code (toi en dev). C'est le gain M+N concret sur le produit.

> Le module **06 (agents & orchestration)** montrera comment un agent *enchaîne* ces tools MCP dans une boucle pour planifier un week-end complet.

---

## 6. Points clés

1. MCP résout le problème d'intégration **M×N → M+N** : un server réutilisable par tous les hosts, au lieu d'une colle custom par app.
2. Trois rôles : **host** (l'app + le LLM), **client** (connecteur 1:1 dans le host), **server** (ton code, fournisseur passif de capacités).
3. Trois primitives : **tools** (modèle, exécutables), **resources** (application, lecture seule, URI), **prompts** (utilisateur, templates).
4. Transport = **JSON-RPC 2.0** sur **stdio** (local, défaut) ou **Streamable HTTP** (distant ; SSE déprécié).
5. SDK : `McpServer` + `registerTool(name, { description, inputSchema }, handler)` où `inputSchema` est un **shape zod**, pas un `z.object`.
6. En stdio, **logs sur stderr** — stdout est réservé au protocole.
7. Sécurité : valider les entrées (zod), moindre privilège, consentement + audit des tools, auth obligatoire en HTTP.

---

## 7. Seeds Anki

```
Quel problème MCP résout-il par rapport au tool use custom ?|Le problème d'intégration M×N : sans MCP, M hosts × N sources = M×N intégrations sur mesure. MCP factorise le contrat dans un protocole → M+N (un server réutilisable par tous les hosts).
Différence entre host, client et server MCP ?|Host = l'application + le LLM (Claude Desktop/Code). Client = connecteur 1:1 dans le host, un par server. Server = ton code, fournisseur passif de resources/tools/prompts, ne connaît pas le LLM.
Tool vs resource vs prompt : qui contrôle chacun ?|Tool = contrôlé par le modèle (exécutable, effets de bord). Resource = contrôlé par l'application/host (données lecture seule via URI). Prompt = contrôlé par l'utilisateur (template invoqué explicitement).
Quel protocole et quels transports MCP utilise-t-il ?|JSON-RPC 2.0 comme protocole de messages, sur transport stdio (local, défaut) ou Streamable HTTP (distant). L'ancien HTTP+SSE est déprécié.
Dans registerTool du SDK TS, quelle forme a inputSchema ?|Un objet de shapes zod, ex { mois: z.string() } — PAS un z.object({...}). Le SDK en dérive le JSON Schema exposé par tools/list.
Pourquoi ne jamais faire console.log en transport stdio ?|Parce que stdout transporte les messages JSON-RPC. Un console.log injecte du texte non-JSON et corrompt le flux. Les logs doivent aller sur stderr (console.error).
Cite trois garde-fous de sécurité d'un MCP server.|1) Valider toutes les entrées (schéma zod). 2) Moindre privilège par tool (surface minimale). 3) Consentement utilisateur + audit des tools à effet de bord ; en HTTP, auth + contrôle d'origine.
Comment un host découvre-t-il les capacités d'un server MCP ?|Après le handshake initialize, il appelle tools/list, resources/list et prompts/list pour lister les capacités, puis tools/call / resources/read pour les utiliser.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-05-mcp-model-context-protocol/README.md`. Tu codes un vrai MCP server TribuZen en TypeScript avec `@modelcontextprotocol/sdk`, tu le branches dans Claude Code et tu l'appelles réellement — corrigé commenté intégral, zéro harnais simulé.
