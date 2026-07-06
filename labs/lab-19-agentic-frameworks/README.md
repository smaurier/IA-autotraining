# Lab 19 — Frameworks agentiques : industrialiser l'agent, puis comparer

> **Outcome :** à la fin, tu sais **reconstruire l'agent TribuZen « planificateur de sortie » (module 06) avec un vrai framework agentique** (Vercel AI SDK par défaut), câbler ses primitives (tools, boucle, mémoire, human-in-the-loop), puis **décider build-vs-buy** sur une grille de comparaison chiffrée face à ton code maison.
> **Vrai outil :** framework réel installé depuis npm (`ai` + `@ai-sdk/anthropic` + `zod`, ou `@langchain/langgraph`, ou `@anthropic-ai/claude-agent-sdk`) + `tsx`, appels réels à la Messages API de Claude (`claude-opus-4-8`). **AUCUN harnais simulé, aucune fausse réponse LLM, aucune boucle « façon framework » réécrite à la main.** Tu installes le vrai package.
> **Feedback :** le coach valide en session — pas de test-runner auto-correcteur. Le critère, c'est l'agent qui tourne pour de vrai sur le framework ET la grille de comparaison remplie avec tes propres chiffres.

> **FLAG-DOC — à lire avant de coder.** L'écosystème agentique bouge très vite : noms de classes/fonctions, versions majeures, primitives dépréciées (ex. `createReactAgent` → `createAgent` côté LangChain). Les identifiants cités ici (`ToolLoopAgent`, `stepCountIs`, `interrupt`, `canUseTool`, `query`…) sont datés **juillet 2026**. **Avant de committer du code réel, revérifie la doc officielle** du framework choisi : `ai-sdk.dev` (Vercel AI SDK), `docs.langchain.com` (LangGraph JS), `code.claude.com/docs/en/agent-sdk` (Claude Agent SDK). Épingle tes versions dans `package.json`.

---

## Objectif

Tu as livré au **lab 06** l'agent `agent.ts` : une boucle `for` bornée, écrite à la main sur `@anthropic-ai/sdk`, qui enchaîne `get_weather`, `search_activities`, `check_agenda` jusqu'à `stop_reason: 'end_turn'`, avec trois garde-fous maison (`maxIterations`, allow-list, budget en $).

Ici tu ne repars **pas** de zéro. Tu prends **cet agent-là** et tu le **réécris avec un framework agentique**, à isopérimètre (mêmes 3 outils, même garde-fou de borne), puis tu ajoutes les deux primitives que le product owner réclame (persistance / reprise de session, validation humaine avant réservation). Enfin tu **compares** : lignes de code, lisibilité, contrôle, coût, dette de dépendance — et tu **tranches par écrit** build-vs-buy.

Le livrable n'est donc pas « un agent de plus » : c'est **une décision d'ingénieur, argumentée avec tes propres mesures**.

---

## Prérequis & setup

- Lab 06 terminé (tu as un `agent.ts` maison qui tourne). Garde-le sous la main : c'est ton point de comparaison.
- Module 19 lu (panorama des 4 familles, coût d'un framework, heuristique de décision).
- Une clé API Anthropic valide.

### Choix guidé du framework

| Tu choisis… | si… | package(s) à installer |
|-------------|-----|------------------------|
| **Vercel AI SDK** (défaut recommandé) | tu veux le chemin le plus proche du code du lab 06, le moins de concepts nouveaux | `ai`, `@ai-sdk/anthropic`, `zod` |
| **LangGraph** | tu veux voir le **graphe d'états** explicite (nodes/edges), `interrupt` et checkpointing | `@langchain/langgraph`, `@langchain/anthropic` |
| **Claude Agent SDK** | tu veux l'agent outillé « façon Claude Code » avec permissions natives | `@anthropic-ai/claude-agent-sdk` |

Prends **Vercel AI SDK** pour un premier passage (le corrigé ci-dessous est écrit avec). Reprends le lab avec **LangGraph** en variante J+30 si tu veux sentir le coût d'un graphe.

### Mise en place (Vercel AI SDK)

```bash
mkdir lab-19-agent-framework && cd lab-19-agent-framework
npm init -y
npm install ai @ai-sdk/anthropic zod
npm install -D tsx typescript
```

Clé API dans `.env` (git-ignoré) — **jamais** de vraie clé committée :

```bash
# .env — NE JAMAIS committer (ajoute .env au .gitignore)
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

Charge l'env : `node --env-file=.env --import tsx planner-fw.ts`.

> Vérifie la version réellement installée : `npm ls ai @ai-sdk/anthropic`. Si l'API de la version que npm t'a servie diffère de ce README (classe renommée, option déplacée), **c'est la doc officielle qui fait foi**, pas ce fichier.

---

## Énoncé

Tu construis `planner-fw.ts` : **le même** planificateur de sortie famille qu'au lab 06, mais géré par le framework. Cahier des charges **exact** :

1. **Trois outils, identiques au lab 06** — `get_weather({ jour })`, `search_activities({ query, indoor? })`, `check_agenda({ creneau })`, avec les **mêmes stubs déterministes** (météo forcée à `pluie` pour observer le repli `indoor: true`). Exprimés dans les primitives du framework (schéma Zod + `execute`), pas en JSON Schema manuel.
2. **La boucle est celle du framework** — tu ne réécris ni le `for`, ni l'accumulation des `messages`, ni l'appariement `tool_use` / `tool_result`. Tu déclares les tools, une `instructions`, un arrêt, et tu lances.
3. **Le garde-fou de borne, à isopérimètre** — `stopWhen: stepCountIs(8)` (l'équivalent de ton `MAX_ITERATIONS = 8`). Sans lui, le SDK retombe sur son défaut (≈ 20 pas) — pas ton besoin.
4. **Mémoire / reprise de session** — l'agent doit pouvoir **continuer une conversation interrompue** : tu conserves l'historique (`messages` / `State` selon le framework) et tu relances avec ce même fil.
5. **Human-in-the-loop réel** — un **quatrième** outil `book_activity({ activityId, creneau })` qui **écrit** (effet de bord, réservation payante) doit **suspendre** l'agent pour validation humaine **avant** exécution (tool approval / `canUseTool` / `interrupt`), puis **reprendre**. Remplace le `requireConfirmation` maison du lab 06.
6. **Fais tourner** sur : « Trouve-nous une sortie samedi après-midi, 2 adultes 2 enfants, vérifie qu'on est libres, et réserve si tout colle », en observant les étapes.

**Pas de gap-fill** — tu écris `planner-fw.ts` en entier depuis le starter, et tu **remplis toi-même la grille de comparaison** à la fin.

### Starter minimal (Vercel AI SDK)

```ts
// planner-fw.ts — starter
import { ToolLoopAgent, stepCountIs, tool } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

// TODO 1 : déclarer les 3 outils lecture-seule (get_weather, search_activities, check_agenda)
//          via tool({ description, inputSchema: z.object({...}), execute })
// TODO 2 : instancier ToolLoopAgent({ model, instructions, tools, stopWhen: stepCountIs(8) })
// TODO 3 : appeler .generate({ prompt }) et logguer le résultat
// TODO 4 (mémoire) : conserver l'historique pour pouvoir relancer le même fil
// TODO 5 (human-in-the-loop) : ajouter book_activity + suspension/validation avant exécution
```

---

## Étapes guidées (en friction)

1. **Câble les 3 outils TribuZen** — reprends les stubs du lab 06 mot pour mot (météo `pluie`, `search_activities` filtré sur `indoor`, agenda `libre: true`), mais convertis chaque `input_schema` JSON en `inputSchema: z.object({...})`. Vérifie : mêmes noms, mêmes descriptions (Claude choisit d'après elles).
2. **Instancie l'agent et lance la boucle du framework** — `new ToolLoopAgent({ model: anthropic('claude-opus-4-8'), instructions, tools, stopWhen: stepCountIs(8) })` puis `await agent.generate({ prompt })`. Tu ne dois **écrire aucune** boucle `for`. Confirme que l'agent appelle `get_weather` **avant** `search_activities`, puis reformule en `indoor: true` — l'ordre émerge, comme au lab 06.
3. **Garde-fou de borne** — vérifie que retirer `stopWhen` change le comportement (défaut du SDK). Remets `stepCountIs(8)`. Note dans ta tête : **le défaut n'est pas ton budget**.
4. **Mémoire / reprise** — récupère l'historique produit par `.generate` (messages/steps) et relance une **deuxième** requête (« finalement décale à dimanche ») en réinjectant ce fil. L'agent doit s'appuyer sur le contexte précédent, pas repartir à blanc. (En prod : un store persistant par `threadId`, pas la mémoire du process.)
5. **Human-in-the-loop réel** — ajoute `book_activity` (écrit). Câble le mécanisme de **suspension** du framework : tool approval / `canUseTool` renvoyant une demande de confirmation. Tant que tu n'as pas validé (`y`), l'outil **ne s'exécute pas** ; sur refus (`n`), l'agent reçoit un résultat « refusé par l'utilisateur » et s'adapte. Vérifie que les 3 outils **lecture-seule** passent sans friction et que **seul** `book_activity` déclenche la pause.
6. **Mesure** — compte les lignes de `planner-fw.ts` vs `agent.ts` (lab 06), relève le coût réel (tokens facturés via l'observabilité du framework), et note ce que tu **ne contrôles plus** (batching, prompt caching, compression). Reporte tout dans la grille ci-dessous.

---

## Repère de corrigé (Vercel AI SDK) — à adapter à ta version installée

> Ce n'est pas un gabarit à copier tel quel : c'est un **repère**. Les noms d'API bougent (FLAG-DOC en tête). Ce qui compte, c'est que **la boucle vienne du framework**, pas de toi.

```ts
// planner-fw.ts — repère commenté
import { ToolLoopAgent, stepCountIs, tool } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

// --- Outils lecture-seule : mêmes stubs qu'au lab 06, exprimés en primitives du framework ---
const readTools = {
  get_weather: tool({
    description: "Météo d'un jour donné pour la ville de la famille.",
    inputSchema: z.object({ jour: z.string() }),
    // Pluie forcée : on observe l'agent basculer en repli intérieur
    execute: async ({ jour }) => ({ jour, condition: 'pluie', tempC: 14 }),
  }),
  search_activities: tool({
    description: 'Recherche des activités familles dans le catalogue TribuZen.',
    inputSchema: z.object({ query: z.string(), indoor: z.boolean().optional() }),
    execute: async ({ indoor }) =>
      indoor
        ? [{ id: 'a2', name: 'Musée des sciences', indoor: true, km: 5 }]
        : [{ id: 'a1', name: 'Sentier des cascades', indoor: false, km: 12 }],
  }),
  check_agenda: tool({
    description: "Vérifie si un créneau est libre dans l'agenda familial.",
    inputSchema: z.object({ creneau: z.string() }),
    execute: async ({ creneau }) => ({ creneau, libre: true }),
  }),
};

// --- Outil qui ÉCRIT : doit passer par une validation humaine avant exécution ---
// NB : le nom exact du mécanisme d'approbation (needsApproval / canUseTool / interrupt)
//     dépend de la version — VÉRIFIE la doc. L'intention : suspendre avant l'effet de bord.
const bookTool = tool({
  description: 'Réserve une activité payante (effet de bord : écriture).',
  inputSchema: z.object({ activityId: z.string(), creneau: z.string() }),
  // needsApproval : l'agent SUSPEND ici, tu valides, il REPREND (human-in-the-loop)
  needsApproval: true,
  execute: async ({ activityId, creneau }) => ({ booked: true, activityId, creneau }),
});

const planner = new ToolLoopAgent({
  model: anthropic('claude-opus-4-8'),
  instructions:
    'Agent TribuZen. Planifie une sortie famille : vérifie la météo, choisis une ' +
    'activité cohérente, confirme le créneau, réserve seulement si tout colle. ' +
    'Réponds en français, concis.',
  tools: { ...readTools, book_activity: bookTool },
  stopWhen: stepCountIs(8), // garde-fou de borne = le MAX_ITERATIONS du lab 06
});

const { text /*, steps, response */ } = await planner.generate({
  prompt:
    'Sortie samedi après-midi, 2 adultes 2 enfants, vérifie qu\'on est libres, ' +
    'et réserve si tout colle.',
  // Human-in-the-loop : le handler d'approbation reçoit l'appel d'outil suspendu,
  // affiche l'action, lit une confirmation (y/n), puis autorise ou refuse la reprise.
  // Nom d'option et signature exacts À VÉRIFIER dans la version installée.
});

console.log('\n=== PLAN ===\n' + text);
```

**Ce qui a disparu par rapport au lab 06 :** la boucle `for`, `messages.push(...)`, l'appariement `tool_use` / `tool_result`, le rejeu du tour assistant, le branchement `stop_reason`. Le framework les gère. **Ce que tu prends en échange :** deux dépendances, le vocabulaire du framework, et la perte de la maîtrise fine de la boucle (prompt caching, compression de contexte, batching des outils sont désormais derrière *ses* réglages).

> **Escape templating.** Si tu documentes l'interpolation Vue ailleurs (les doubles accolades `{{ }}`), écris-les en inline-code comme ici pour qu'un moteur type VitePress ne les évalue pas.

---

## Tableau de comparaison — À REMPLIR toi-même

Compare **ton `agent.ts` (lab 06)** et **ton `planner-fw.ts` (ce lab)**. Remplis avec **tes propres chiffres et observations** — c'est le cœur du livrable.

| Critère | Code maison (lab 06) | Framework (ce lab) | Verdict / commentaire |
|--------|----------------------|--------------------|-----------------------|
| **Lignes de code** (agent seul, hors stubs) | … | … | qui est le plus court, de combien ? |
| **Lisibilité** (un collègue comprend en X min) | … | … | où est l'intention la plus claire ? |
| **Contrôle fin** (boucle, caching, compression, budget) | total | partiel/masqué | qu'as-tu perdu concrètement ? |
| **Garde-fou de borne** | `MAX_ITERATIONS` (toi) | `stepCountIs(8)` (toi aussi) | qui fixe la borne dans chaque cas ? |
| **Mémoire / reprise de session** | tableau `messages` maison | `State`/messages + (checkpointer) | effort pour rendre persistant ? |
| **Human-in-the-loop** | `readline` maison | approval/`canUseTool`/`interrupt` | lequel est le plus robuste ? |
| **Coût réel** ($ sur la même requête) | … | … | écart mesuré, pas supposé |
| **Dépendances ajoutées** | 0 (SDK seul) | … (lister + versions épinglées) | dette de churn acceptée ? |
| **Débogage quand ça casse** | direct (ton code) | à travers la librairie | stack trace lisible ? |
| **Effort pour ajouter un 5e outil** | … | … | lequel passe le mieux à l'échelle ? |

**Décision finale (obligatoire, 3-5 lignes) — `DECISION-framework.md` :** pour **cet agent précis** (planificateur de sortie), tu gardes le SDK brut ou tu passes au framework ? Applique l'heuristique du module 19 : **compte les primitives de framework réellement réutilisées** (graphe, persistance, human-in-the-loop, multi-agents, observabilité). `0-1` → SDK brut. `2+` réutilisées → framework. Nomme le coût que tu **acceptes** en échange.

---

## Grille d'évaluation

Le coach valide en session. Tu es prêt si **tout** est vert :

- [ ] Le framework est **réellement installé** (vrai package npm) et l'agent tourne sur des **appels Claude réels** — zéro harnais simulé, zéro fausse réponse LLM.
- [ ] **Tu n'as écrit aucune boucle `for`** d'orchestration : c'est le framework qui boucle. (Si tu as réécrit la boucle à la main, l'exercice est raté — c'est le lab 06.)
- [ ] Les **3 outils lecture-seule** sont câblés en primitives du framework (schéma + `execute`), identiques au lab 06.
- [ ] `stopWhen: stepCountIs(8)` (ou l'équivalent) est **explicite** — tu peux expliquer pourquoi le défaut du SDK ne suffit pas.
- [ ] La **reprise de session** fonctionne : une 2e requête s'appuie sur le contexte de la 1re.
- [ ] Le **human-in-the-loop est réel** : `book_activity` **suspend** avant d'écrire ; validation `y` → exécute, `n` → l'agent reçoit un refus et s'adapte. Les 3 outils lecture-seule ne déclenchent **pas** la pause.
- [ ] La **grille de comparaison est remplie** avec **tes** chiffres (lignes, coût $ mesuré, dépendances) — pas des « à peu près ».
- [ ] `DECISION-framework.md` tranche build-vs-buy avec l'heuristique du module 19 et **nomme le coût accepté**.
- [ ] Tu sais citer **une** chose que tu contrôlais au lab 06 et que le framework te **masque** (caching / compression / batching).
- [ ] Aucune clé API en clair dans le code ou l'historique git ; `.env` git-ignoré ; placeholder `sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>` seulement.

---

## Coach — relances (le coach drive, il n'attend pas)

Le coach ne se contente pas de « ça marche ». Il pousse jusqu'à la décision d'ingénieur. Relances types :

1. **« Montre-moi que c'est le framework qui boucle, pas toi. »** Si l'apprenant a réécrit un `for`/`while` d'orchestration, il a refait le lab 06 sous un autre nom. Faire supprimer toute boucle manuelle et s'appuyer sur `ToolLoopAgent`/`generate`.
2. **« Combien de lignes en plus ou en moins, et combien de $ sur la même requête ? Chiffres réels. »** Refuser « à peu près pareil ». Faire ouvrir les deux fichiers côte à côte et l'observabilité tokens/coût. Sans mesure, pas de décision.
3. **« Qu'as-tu perdu en passant au framework ? »** Attendu : au moins un levier de coût du lab 04/06 (prompt caching, compression de contexte, batching) désormais masqué. Si l'apprenant répond « rien », il n'a pas vu le coût d'abstraction.
4. **« Ton human-in-the-loop suspend-il *avant* l'effet de bord, ou après ? »** Piéger le cas où `book_activity` s'exécute puis « demande » — c'est trop tard. La validation doit précéder l'écriture. Faire prouver avec un log dans `execute` qui ne s'affiche qu'après le `y`.
5. **« Applique l'heuristique : combien de primitives réutilises-tu vraiment ? »** Forcer le comptage (persistance ✅, HITL ✅ = 2 → framework justifié *pour cet agent enrichi* ; mais pour la version 3-outils lecture-seule seule, 0 → SDK brut). Vérifier que la décision colle aux exigences, pas à la mode.
6. **« Et dans 6 mois, quand `ToolLoopAgent` sera renommé ? »** Tester la conscience du churn : versions épinglées, changelog surveillé, doc officielle revérifiée. Si l'apprenant a copié le repère de ce README sans vérifier sa version installée, le lui faire remarquer.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — sans rouvrir ce README ni le module 19 :

1. **Refais l'agent avec un *autre* framework** que celui choisi au premier passage — idéalement **LangGraph** (`@langchain/langgraph`). Modélise-le en **graphe d'états** : un node `agent`, un node `tools`, un **edge conditionnel** (le LLM décide « outils » ou « fin »), un `checkpointer` (`MemorySaver`) pour la reprise par `thread_id`, et un `interrupt` sur le node de réservation pour le human-in-the-loop.
2. **En 45 minutes**, et **sans copier** un exemple daté trouvé en ligne : tu pars de la doc officielle courante (`docs.langchain.com`) parce que l'API a probablement bougé.
3. **Ajoute une 3e ligne** à ta grille de comparaison : SDK brut (06) vs Vercel AI SDK vs LangGraph. Où le **graphe** paie-t-il, où sur-outille-t-il ?

**Critère de réussite :** l'agent tourne sur le second framework, la reprise par `thread_id` fonctionne, l'`interrupt` suspend avant réservation, et ta grille à 3 colonnes te fait dire **précisément** quand un graphe se justifie (multi-agents/branches/boucles) et quand il est de trop (boucle linéaire à 3 outils).

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, la réécriture pilote vit ici :

```
tribuzen/
  src/
    server/
      agents/
        outing-planner.ts        ← version SDK brut (lab 06, CONSERVÉE pour comparaison)
        outing-planner.fw.ts     ← version framework (ce lab) : ToolLoopAgent + outils + HITL
        DECISION-framework.md    ← note build-vs-buy : critères, verdict, coût accepté
```

**Différences par rapport au lab :**

- Les stubs deviennent de **vrais outils** : `get_weather` → API météo, `search_activities` → Prisma sur le catalogue, `check_agenda` → API agenda. Idéalement exposés via un **serveur MCP** (module 05).
- La **reprise de session** passe par un checkpointer **persistant** (Postgres), pas la mémoire du process — `MemorySaver` est en mémoire, jetable au redémarrage.
- Le **human-in-the-loop** passe par l'**UI** (modale de confirmation avant réservation payante), pas le clavier.
- Le **routeur** (Haiku) et l'assistant à un tour (module 04) **restent en SDK brut** : aucun besoin de graphe ni de persistance — on ne paie le framework que là où ses primitives sont réutilisées.

**Commit cible :**
```
feat(agents): planificateur de sortie sur framework agentique + note build-vs-buy vs SDK brut
```
