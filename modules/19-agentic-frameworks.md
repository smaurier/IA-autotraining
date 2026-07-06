---
titre: Frameworks agentiques — industrialiser l'agent, ou rester au SDK brut
cours: 18-ia
notions: ["framework agentique (définition)", "panorama (LangChain/LangGraph, LlamaIndex, Claude Agent SDK, Vercel AI SDK)", "graphe d'états (StateGraph, nodes, edges conditionnels)", "boucle d'outils gérée (ToolLoopAgent, stopWhen)", "mémoire et checkpointing (thread persistant)", "human-in-the-loop (interrupt, canUseTool)", "framework vs code maison (build vs buy)", "coût d'abstraction et lock-in", "quand un framework vs le SDK brut du module 06"]
outcomes:
  - sait situer LangGraph, LlamaIndex, Claude Agent SDK et Vercel AI SDK et ce que chacun apporte vs une boucle maison
  - sait reconstruire un agent à outils avec un framework (Vercel AI SDK ToolLoopAgent) au lieu de la boucle for du module 06
  - sait décider framework vs SDK brut selon la complexité (graphe d'états, persistance, multi-agents, human-in-the-loop)
  - sait nommer le coût d'un framework — abstraction, dépendances, lock-in, débogage indirect
  - sait retrouver garde-fous et mémoire (module 06) dans les primitives d'un framework
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings, 12-llms-locaux-ollama, 13-rag-fondamental, 14-rag-avance, 15-chatbot-rag-projet, 16-evaluation-et-observabilite-llm, 17-securite-et-ethique, 18-production-et-couts]
next: 20-projet-final
libs: []
tribuzen: industrialiser l'agent famille — reprendre l'agent « planificateur de sortie » (module 06) et le réécrire avec un framework agentique pour comparer coût et bénéfice
last-reviewed: 2026-07
---

# Frameworks agentiques — industrialiser l'agent, ou rester au SDK brut

> **Outcomes — tu sauras FAIRE :** situer les grands frameworks agentiques, reconstruire un agent à outils avec un framework, décider framework vs SDK brut, nommer le coût d'un framework, retrouver garde-fous et mémoire dans ses primitives.
> **Difficulté :** :star::star::star::star:
>
> **Portée :** ce module part de l'agent **codé à la main au module 06** (la boucle `for` perceive-plan-act sur `@anthropic-ai/sdk`) et pose **une seule question de décision** : quand vaut-il mieux confier cette boucle à un framework ? On y répond avec **un** exemple concret réécrit, pas un tour d'horizon de toutes les API.
>
> **Faits vérifiés** (WebFetch, juillet 2026) contre `ai-sdk.dev` (Vercel AI SDK), `code.claude.com/docs/en/agent-sdk` (Claude Agent SDK), `docs.langchain.com` (LangGraph JS). Modèle par défaut cité : **Claude Opus 4.8** (`claude-opus-4-8`).
> <!-- FLAG-DOC: l'écosystème agentique bouge très vite (noms de classes, versions majeures, dépréciations). Revérifier chaque API avant de committer du code réel — les IDs de classes/fonctions cités ici sont datés juillet 2026. -->

## 1. Cas concret d'abord

Au module 06, tu as livré l'agent TribuZen « planificateur de sortie » : une boucle `for` bornée qui appelle `get_weather`, `search_activities`, `check_agenda` jusqu'à `stop_reason: 'end_turn'`. Elle marche. Mais le product owner de TribuZen ajoute trois exigences :

1. **Reprendre une session interrompue** — le parent ferme l'app à mi-parcours, l'agent doit continuer là où il s'était arrêté (persistance d'état).
2. **Validation humaine avant réservation** — l'agent ne doit *jamais* réserver une activité payante sans un « OK » explicite (human-in-the-loop).
3. **Observabilité** — voir chaque décision, chaque outil, chaque coût, sans coller des `console.log` partout.

Tu peux tout coder à la main : un store pour l'état, un flag de pause, un système de trace. C'est **exactement** ce qu'un framework agentique fournit déjà. La question n'est pas « est-ce que je *peux* » — tu sais, depuis le module 06 — mais **« est-ce que je dois recoder ces primitives ou les prendre sur étagère ? »**

Voici la même intention, exprimée avec un framework (Vercel AI SDK) au lieu de la boucle manuelle :

```ts
// planner-framework.ts — la boucle du module 06, mais gérée par le framework
import { ToolLoopAgent, stepCountIs, tool } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

const planner = new ToolLoopAgent({
  model: anthropic('claude-opus-4-8'),
  instructions:
    'Agent TribuZen. Planifie une sortie famille : vérifie la météo, ' +
    'choisis une activité cohérente, confirme le créneau. Réponds en français.',
  tools: {
    get_weather: tool({
      description: "Météo d'un jour donné pour la ville de la famille",
      inputSchema: z.object({ jour: z.string() }),
      execute: async ({ jour }) => ({ jour, condition: 'pluie', tempC: 14 }),
    }),
    search_activities: tool({
      description: 'Recherche des activités familles dans le catalogue TribuZen',
      inputSchema: z.object({ query: z.string(), indoor: z.boolean().optional() }),
      execute: async ({ indoor }) =>
        indoor ? [{ id: 'a2', name: 'Musée des sciences' }]
               : [{ id: 'a1', name: 'Sentier des cascades' }],
    }),
    check_agenda: tool({
      description: 'Vérifie si un créneau est libre dans l’agenda familial',
      inputSchema: z.object({ creneau: z.string() }),
      execute: async ({ creneau }) => ({ creneau, libre: true }),
    }),
  },
  stopWhen: stepCountIs(8), // garde-fou = le maxIterations du module 06
});

const { text } = await planner.generate({
  prompt: 'Sortie samedi après-midi, 2 adultes 2 enfants, vérifie qu’on est libres.',
});
```

**Le contraste à saisir :** la boucle `for`, l'accumulation des `messages`, l'appariement `tool_use`/`tool_result`, le rejeu du tour assistant — **tout ce que tu écrivais à la main au module 06 a disparu.** Le framework le fait. En échange, tu prends une dépendance (`ai`, `@ai-sdk/anthropic`), tu perds la maîtrise fine de la boucle, et tu dois apprendre *son* vocabulaire. Ce module t'apprend à faire ce troc **en connaissance de cause**.

---

## 2. Théorie complète, concise

### 2.1 Qu'est-ce qu'un « framework agentique » ?

Un framework agentique est une **librairie qui fournit, prêtes à l'emploi, les primitives d'un agent** que tu codais à la main au module 06 :

- la **boucle** LLM → outils → observations → LLM (tu n'écris plus le `for`) ;
- la définition d'**outils** typés (schéma + handler) ;
- la **mémoire / persistance** d'état (reprendre une session) ;
- le **routage / graphe** (qui parle à qui, dans quel ordre) ;
- des points d'**interruption humaine** et de la **trace**.

Autrement dit : le module 06 t'a appris *ce qu'est* un agent en le construisant. Un framework te vend ces briques toutes faites. Il n'ajoute aucune capacité *magique* — un LLM reste un LLM, un tour reste un tour ; il **industrialise** l'assemblage.

### 2.2 Panorama : quatre familles à connaître

Quatre acteurs dominent l'écosystème TypeScript/JS en 2026. Ils ne visent pas le même point.

| Framework | Package (vérifié) | Point fort | Modèle mental |
|-----------|-------------------|-----------|----------------|
| **Vercel AI SDK** | `ai` (+ `@ai-sdk/anthropic`) | boucle d'outils simple, provider-agnostique, streaming UI | « la boucle du module 06, en une classe » |
| **LangChain / LangGraph** | `@langchain/langgraph` | **graphe d'états** explicite, multi-agents, checkpointing | « une machine à états pour agents » |
| **LlamaIndex** | `llamaindex` (TS) | **data / RAG-first**, workflows d'agents sur tes données | « un agent branché sur ton corpus » |
| **Claude Agent SDK** | `@anthropic-ai/claude-agent-sdk` | agent **outillé façon Claude Code** (fichiers, bash, MCP), permissions | « l'agent de Claude Code, en librairie » |

Idées-clés à retenir de chacun (pas d'exhaustivité d'API) :

- **Vercel AI SDK** — `ToolLoopAgent` encapsule la boucle ; outils via `tool({ description, inputSchema, execute })` ; arrêt via `stopWhen: stepCountIs(n)` (défaut : 20 pas). Le plus proche de ce que tu as codé au module 06, avec le moins de concepts nouveaux. Provider-agnostique (Anthropic, OpenAI, local…).
- **LangGraph** — tu déclares un **graphe** : des `nodes` (fonctions qui transforment un `State`), des `edges` (dont des *edges conditionnels* où le LLM décide de la suite), un `checkpointer` (`MemorySaver`) pour persister l'état par `thread_id`, et de l'`interrupt` pour le human-in-the-loop. Le plus puissant quand le flux est un vrai graphe (boucles, branches, multi-agents), le plus verbeux pour un cas simple. <!-- FLAG-DOC: le prebuilt `createReactAgent` de @langchain/langgraph est en cours de dépréciation au profit du `createAgent` de LangChain (middleware). Vérifier l'API courante avant d'écrire du code. -->
- **LlamaIndex (TS)** — pensé **données d'abord** : indexation, retrieval, puis agents/workflows qui interrogent ton corpus. À considérer quand l'agent est surtout un **RAG outillé** (cours 13-15). <!-- FLAG-DOC: API agent/workflow de llamaindex TS non revérifiée dans ce passage — confirmer noms exacts (agent, AgentWorkflow) avant usage. -->
- **Claude Agent SDK** — `query({ prompt, options })` renvoie un **générateur asynchrone** de messages ; outils via `tool(name, description, schema, handler)` et `createSdkMcpServer` ; **permissions** natives (`allowedTools`, `disallowedTools`, `canUseTool`, `permissionMode`), `maxTurns`. C'est l'agent de Claude Code (accès fichiers/bash/MCP) exposé en librairie — puissant pour des agents « qui agissent sur un système », centré Anthropic.

### 2.3 Ce qu'un framework apporte vs le code maison

Reprends ta checklist du module 06 (boucle, garde-fous, mémoire, orchestration). Un framework te la fournit :

| Brique module 06 (codée main) | Équivalent framework |
|-------------------------------|----------------------|
| boucle `for` + `stop_reason` | boucle interne (`ToolLoopAgent`, graph `compile()`, `query`) |
| `maxIterations` | `stopWhen: stepCountIs(n)` / `maxTurns` / compteur dans le `State` |
| appariement `tool_use`/`tool_result` | géré par le framework |
| allow-list + human-in-the-loop | `canUseTool` / `permissionMode`, `interrupt` |
| mémoire de session (tableau `messages`) | `State` + `checkpointer` (persistance par thread) |
| orchestration (routing, workers) | `StateGraph` / superviseur / sous-graphes |
| trace maison | intégrations d'observabilité (traçage par pas) |

Le framework ne **remplace pas** ta compréhension : il faut *savoir ce qu'est* la boucle pour bien câbler `stopWhen` ou lire une trace. D'où l'ordre du cours : **06 d'abord (comprendre), 19 ensuite (industrialiser).**

### 2.4 Le coût d'un framework (build vs buy)

Prendre un framework n'est pas gratuit. Les contreparties, à mettre dans la balance :

- **Coût d'abstraction** — quand ça marche, tu gagnes du temps ; quand ça casse, tu débogues *à travers* la librairie (stack traces indirectes, comportements implicites).
- **Dépendances & churn** — l'écosystème bouge vite : versions majeures, API renommées, primitives dépréciées (cf. les FLAG-DOC ci-dessus). Une montée de version peut casser ton agent.
- **Lock-in** — le vocabulaire (`State`, `node`, `ToolLoopAgent`, `query`) et la structure te lient. Migrer d'un framework à l'autre, ou revenir au SDK brut, coûte.
- **Perte de contrôle fin** — batching des outils, gestion exacte du contexte, prompt caching (module 04), stratégie de compression (module 06) : possibles mais parfois masqués derrière l'abstraction.
- **Coût cognitif** — tu apprends *le framework* en plus du modèle. Pour un cas simple, c'est parfois plus long que d'écrire la boucle.

> **Règle de décision :** *un framework se justifie quand tu réutiliserais, sinon, ses primitives sur plusieurs agents* — graphe d'états, persistance, human-in-the-loop, multi-agents, observabilité. Pour **un** agent à 3 outils et une boucle linéaire, le SDK brut du module 06 est souvent plus simple, plus lisible et sans dette de dépendance.

### 2.5 Graphes d'états : la primitive qui change la donne

Le vrai saut conceptuel d'un framework comme **LangGraph**, c'est de modéliser l'agent en **machine à états** plutôt qu'en boucle linéaire :

```
         START
           │
           ▼
     ┌───────────┐   edge conditionnel (le LLM décide)
  ┌─▶│   agent   │──────────────┐
  │  └───────────┘              │
  │        │ outils demandés    │ réponse finale
  │        ▼                    ▼
  │  ┌───────────┐           ┌─────┐
  │  │   tools   │           │ END │
  │  └───────────┘           └─────┘
  └────────┘  (retour à agent avec les observations)
```

Chaque `node` transforme un objet `State` partagé ; les `edges` disent « où aller ensuite » ; un *edge conditionnel* laisse le LLM (ou une fonction) router dynamiquement. Ce modèle rend naturels les cas que la boucle `for` gère mal : **boucles internes** (retester après correction), **branches** (superviseur → worker), **pause/reprise** (checkpoint sur un node). Si ton agent *est* un graphe, un framework de graphe paie ; s'il est une ligne droite, il sur-outille.

### 2.6 Human-in-the-loop & mémoire, version framework

Deux exigences du §1, traduites en primitives :

- **Pause avant action sensible** — au lieu de ton `requireConfirmation` maison (module 06), le framework offre un point d'arrêt : `interrupt` (LangGraph, sur un node), `canUseTool` / `permissionMode` (Claude Agent SDK), *tool approvals* (Vercel AI SDK v7). L'agent **suspend**, tu valides, il **reprend**.
- **Reprise de session** — un `checkpointer` (ex. `MemorySaver`) persiste le `State` par `thread_id` ; relancer avec le même thread reprend où l'on s'était arrêté. C'est ta « mémoire de session » du module 06, mais gérée et persistable (attention : `MemorySaver` est en mémoire → pour la prod, un store persistant type Postgres). <!-- FLAG-DOC: nom exact du checkpointer Postgres et API d'interrupt à revérifier (packages LangGraph checkpoint) avant code réel. -->

---

## 3. Worked examples

### Exemple 1 — Réécrire l'agent du module 06 avec un framework (Vercel AI SDK)

**Situation.** Tu as l'agent manuel du module 06. Tu veux la même chose, moins de plomberie. On le porte sur `ToolLoopAgent`.

**Avant (module 06, extrait).** La boucle que tu maintiens toi-même :

```ts
for (let i = 0; i < maxIterations; i++) {
  const res = await client.messages.create({ model, tools, messages });
  messages.push({ role: 'assistant', content: res.content });
  if (res.stop_reason === 'end_turn') return /* texte */;
  if (res.stop_reason !== 'tool_use') break;
  // exécuter chaque tool_use, pousser un tool_result par bloc, reboucler…
}
```

**Après (framework).** Le code du §1 : tu déclares `tools` (schéma Zod + `execute`), une `instructions`, un `stopWhen`, et `.generate({ prompt })`. Correspondances exactes :

| Ce que tu écrivais (06) | Ce que le framework prend en charge |
|-------------------------|--------------------------------------|
| la boucle `for` | boucle interne de `ToolLoopAgent` |
| `messages.push(...)` + appariement `tool_use`/`tool_result` | invisible, géré |
| `maxIterations = 8` | `stopWhen: stepCountIs(8)` |
| `input_schema` JSON Schema manuel | `inputSchema: z.object({...})` |
| exécution + `tool_result` | `execute` du `tool()` |

**Ce que tu perds / dois vérifier :** le prompt caching (module 04), la compression de contexte (module 06) et le budget en $ ne sont plus « sous ta main » — ils existent dans le SDK mais via *ses* réglages. Avant de committer, tu revérifies la doc (d'où le FLAG-DOC en tête) : versions et noms d'options changent vite.

**Verdict de l'exemple :** pour cet agent précis (3 outils, boucle linéaire), le gain est **modéré** — quelques dizaines de lignes en moins. Le framework devient rentable **dès qu'on ajoute** persistance + human-in-the-loop + trace (les 3 exigences du §1), car tu ne recodes pas ces primitives.

### Exemple 2 — Décider : framework ou SDK brut ?

Quatre besoins TribuZen, quatre verdicts :

| Besoin | Décision | Pourquoi |
|--------|----------|----------|
| Agent « planificateur de sortie », 3 outils, boucle linéaire | **SDK brut (module 06)** | simple, lisible, zéro dépendance ; le framework n'amortit rien |
| Agent multi-étapes avec **reprise de session** + **validation avant réservation** | **Framework** (checkpointer + interrupt) | on réutiliserait exactement ces primitives ; les recoder est du travail jeté |
| Assistant qui **raisonne sur le catalogue** (RAG) et agit | **Framework data-first** (LlamaIndex) *ou* SDK + RAG maison | selon la taille du corpus et l'équipe |
| Système **multi-agents** (superviseur → planificateur, budget, logistique) | **Framework de graphe** (LangGraph) | routage/branches/boucles = un graphe, pénible à la main |

> **Heuristique unique :** compte les primitives de framework que tu utiliserais *vraiment* (graphe, persistance, human-in-the-loop, multi-agents, observabilité). **0-1 → SDK brut. 2+ et réutilisées → framework.**

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Croire qu'un framework rend l'agent « plus intelligent »

Un framework n'améliore **pas** le raisonnement : le LLM et le tour d'appel sont identiques au module 06. Il industrialise l'*assemblage* (boucle, état, trace), pas la *qualité* des décisions. Un mauvais prompt reste mauvais avec ou sans framework.

### PIÈGE #2 — Prendre un framework pour un agent trivial

Pour 3 outils et une boucle linéaire, `ToolLoopAgent` ou un `StateGraph` ajoutent une dépendance, un vocabulaire et une dette de version pour un gain marginal. Le SDK brut (module 06) est alors le choix *senior*. Le framework se mérite : il faut des primitives réutilisées (§2.4).

### PIÈGE #3 — Oublier les garde-fous parce que « le framework gère »

Le framework fournit `stopWhen`/`maxTurns`, mais **c'est toi** qui fixes la borne. Un `ToolLoopAgent` sans `stopWhen` explicite retombe sur un défaut (20 pas côté Vercel AI SDK) — pas forcément adapté à ton budget. Budget en $, allow-list, human-in-the-loop : mêmes obligations qu'au module 06, exprimées dans *ses* réglages.

### PIÈGE #4 — Ignorer le churn de l'écosystème

Les noms bougent : un prebuilt vedette peut être déprécié d'une version à l'autre (ex. `createReactAgent` → `createAgent` côté LangChain). Épingle les versions, lis le changelog, et **ne copie jamais un exemple daté sans revérifier la doc officielle**. (C'est la raison des FLAG-DOC de ce module.)

### PIÈGE #5 — Confondre les rôles des frameworks

Ils ne sont pas interchangeables : Vercel AI SDK = boucle d'outils + UI/streaming ; LangGraph = graphe d'états/multi-agents ; LlamaIndex = data/RAG ; Claude Agent SDK = agent outillé système façon Claude Code. Choisir « le populaire » sans regarder le point fort mène au mauvais outil.

### PIÈGE #6 — Perdre le contrôle du coût

Prompt caching (module 04), compression du contexte (module 06), choix du modèle par rôle : ces leviers de coût existent toujours, mais un framework peut les masquer. Mesure les tokens/€ **à travers** le framework (observabilité) ; ne suppose pas qu'il optimise pour toi.

---

## 5. Ancrage TribuZen

L'agent « planificateur de sortie » du module 06 est le **candidat pilote** à l'industrialisation.

**Décision documentée.** On tranche par écrit : l'agent pilote reste-t-il sur le SDK brut ou passe-t-il sur un framework ? Critère = les 3 exigences du §1 (reprise de session, validation avant réservation, observabilité). Deux réutilisent des primitives de framework → **le passage au framework se justifie** pour cet agent-là.

**Réécriture pilote.** On porte `outing-planner.ts` (module 06) sur un framework (Vercel AI SDK `ToolLoopAgent` en premier essai — le plus proche du code existant) en gardant les **mêmes 3 outils** (`get_weather`, `search_activities`, `check_agenda`) et le **même garde-fou** (`stopWhen: stepCountIs(8)`), pour comparer à isopérimètre.

**Human-in-the-loop réel.** La réservation d'activité payante devient un point d'arrêt (approbation d'outil / `interrupt`) : l'agent propose, le parent valide dans l'UI, l'agent reprend — remplace le `requireConfirmation` maison.

**Garde le SDK brut là où il gagne.** Le classifieur de routing (Haiku, module 06) et l'assistant à un tour (module 04) **restent** en SDK brut : aucun besoin de graphe ni de persistance.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      agents/
        outing-planner.ts        ← version SDK brut (module 06, conservée pour comparaison)
        outing-planner.fw.ts      ← version framework (ce module) : ToolLoopAgent + outils
        DECISION-framework.md     ← note build-vs-buy : critères, verdict, coût accepté
```

---

## 6. Points clés

1. Un **framework agentique** fournit prêtes à l'emploi les primitives que tu codais à la main au module 06 (boucle, outils, mémoire, graphe, human-in-the-loop) ; il **industrialise**, il ne rend pas l'agent plus intelligent.
2. **Panorama** : Vercel AI SDK (`ai`, boucle d'outils simple) · LangGraph (`@langchain/langgraph`, graphe d'états/multi-agents) · LlamaIndex (data/RAG-first) · Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`, agent outillé système, permissions).
3. **Chaque brique du module 06 a son équivalent** : `maxIterations`→`stopWhen/maxTurns`, mémoire→`State`+`checkpointer`, human-in-the-loop→`interrupt`/`canUseTool`, orchestration→`StateGraph`.
4. **Le graphe d'états** (LangGraph) est la primitive différenciante : boucles, branches, pause/reprise, multi-agents — utile quand l'agent *est* un graphe, sur-outillé s'il est linéaire.
5. **Coût d'un framework** : abstraction (débogage indirect), dépendances/churn, lock-in, perte de contrôle fin, coût cognitif. Build vs buy.
6. **Règle de décision** : compter les primitives réellement réutilisées. 0-1 → SDK brut du module 06 ; 2+ (persistance, HITL, multi-agents, observabilité) → framework.
7. **Garde-fous toujours à ta charge** : `stopWhen`/budget/allow-list/HITL restent obligatoires, juste exprimés dans le vocabulaire du framework (un défaut ≠ ton besoin).
8. **Écosystème volatil** : API renommées/dépréciées d'une version à l'autre → épingler les versions, revérifier la doc officielle, ne jamais copier un exemple daté sans contrôle.

---

## 7. Seeds Anki

```
Qu'apporte un framework agentique par rapport à la boucle codée à la main (module 06) ?|Il fournit prêtes à l'emploi les primitives d'un agent : la boucle LLM→outils→observations, les outils typés, la mémoire/persistance d'état, le graphe/routage, les points d'interruption humaine et la trace. Il industrialise l'assemblage — il ne rend pas le LLM plus intelligent.
Cite les quatre familles de frameworks agentiques du panorama et leur point fort.|Vercel AI SDK (package ai) : boucle d'outils simple, provider-agnostique, UI/streaming. LangGraph (@langchain/langgraph) : graphe d'états explicite, multi-agents, checkpointing. LlamaIndex : data/RAG-first. Claude Agent SDK (@anthropic-ai/claude-agent-sdk) : agent outillé système façon Claude Code, permissions natives.
Dans Vercel AI SDK, à quoi correspond le maxIterations du module 06 ?|À stopWhen: stepCountIs(n) sur le ToolLoopAgent (défaut de sécurité : 20 pas). C'est le garde-fou de borne dure ; c'est toi qui fixes n selon ton budget, sinon le défaut s'applique.
Quelle est la primitive différenciante de LangGraph, et quand paie-t-elle ?|Le graphe d'états (StateGraph) : des nodes qui transforment un State partagé, des edges (dont des edges conditionnels où le LLM route dynamiquement), un checkpointer pour persister. Elle paie quand l'agent EST un graphe (boucles, branches, pause/reprise, multi-agents) ; elle sur-outille un agent à boucle linéaire.
Quels sont les coûts (contreparties) d'adopter un framework agentique ?|Coût d'abstraction (débogage à travers la librairie), dépendances et churn (API renommées/dépréciées entre versions), lock-in au vocabulaire/structure, perte de contrôle fin (batching, caching, compression masqués), coût cognitif (apprendre le framework en plus du modèle).
Quelle heuristique pour décider framework vs SDK brut ?|Compter les primitives de framework réellement réutilisées (graphe, persistance, human-in-the-loop, multi-agents, observabilité). 0-1 → SDK brut du module 06 (simple, lisible, sans dépendance). 2+ et réutilisées → framework.
Comment un framework gère-t-il le human-in-the-loop et la reprise de session ?|Human-in-the-loop = un point d'arrêt : interrupt sur un node (LangGraph), canUseTool/permissionMode (Claude Agent SDK), tool approvals (Vercel AI SDK). Reprise = un checkpointer (ex. MemorySaver) persiste le State par thread_id ; relancer avec le même thread reprend là où on s'était arrêté (en prod : store persistant, pas la mémoire).
Pourquoi faut-il se méfier des exemples de code agentique trouvés en ligne ?|L'écosystème bouge très vite : classes/fonctions renommées, versions majeures, primitives dépréciées (ex. createReactAgent déprécié au profit de createAgent). Il faut épingler les versions, lire le changelog et revérifier la doc officielle avant de copier un exemple daté.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-19-agentic-frameworks/README.md`. Reconstruire l'agent TribuZen « planificateur de sortie » (module 06) avec **un** framework réel (Vercel AI SDK par défaut), puis **comparer** au SDK brut sur une grille (lignes de code, garde-fous, persistance, débogage, coût). Grille + coach + variante J+30, zéro harnais simulé.
