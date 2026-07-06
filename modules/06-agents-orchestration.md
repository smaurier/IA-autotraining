---
titre: Agents & orchestration — la boucle agentique avec Claude
cours: 18-ia
notions: ["boucle agentique (perceive-plan-act)", "tool use en boucle (stop_reason tool_use)", "pattern ReAct (raisonnement + action)", "workflow vs agent (Anthropic)", "orchestration multi-agents (routing, orchestrator-workers)", "mémoire et état d'agent", "garde-fous et limite d'itérations", "budget de coûts et choix du modèle", "quand un agent vs un simple prompt"]
outcomes:
  - sait coder une boucle agentique perceive-plan-act qui appelle des outils jusqu'à stop_reason end_turn
  - sait poser des garde-fous (max d'itérations, budget, allow/deny-list, human-in-the-loop) sur un agent
  - sait décider entre un simple prompt, un workflow orchestré et un vrai agent selon la tâche
  - sait router une tâche vers un agent spécialisé et faire collaborer plusieurs agents
  - sait donner une mémoire persistante à un agent et compresser le contexte pour maîtriser le coût
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol]
next: 07-maths-essentielles
libs: ["@anthropic-ai/sdk"]
tribuzen: agent TribuZen « planificateur de sortie famille » — boucle agentique qui enchaîne météo, catalogue d'activités et agenda avant de proposer un plan
last-reviewed: 2026-07
---

# Agents & orchestration — la boucle agentique avec Claude

> **Outcomes — tu sauras FAIRE :** coder une boucle agentique perceive-plan-act qui utilise des outils, poser des garde-fous, décider agent vs simple prompt, router vers des agents spécialisés, donner une mémoire à un agent.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module s'appuie sur le **tool use** du module 04 (SDK `@anthropic-ai/sdk`, `stop_reason: 'tool_use'`, blocs `tool_result`) et sur **MCP** (module 05, source d'outils standardisée). Ici on ne rappelle plus la mécanique d'un tour : on la met **en boucle** pour construire un agent.
>
> **Faits vérifiés** contre `docs.anthropic.com` — [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) et [Tool use overview](https://platform.claude.com/docs/en/docs/agents-and-tools/tool-use/overview). Modèle par défaut : **Claude Opus 4.8** (`claude-opus-4-8`).

## 1. Cas concret d'abord

Dans TribuZen, un parent tape : « Trouve-nous une sortie pour samedi après-midi, 2 adultes 2 enfants, et vérifie qu'on est libres. »

Un **simple prompt** ne suffit pas : répondre correctement demande d'enchaîner **plusieurs actions dont on ne connaît pas l'ordre à l'avance** :

1. regarder la **météo** de samedi (dehors ou repli intérieur ?),
2. **chercher des activités** dans le catalogue selon la météo,
3. **vérifier l'agenda** familial pour le créneau,
4. rédiger un plan concret.

Le nombre d'étapes et leur enchaînement **dépendent des résultats** : s'il pleut, Claude reformule sa recherche en `indoor: true` ; si le créneau est pris, il propose un autre horaire. On ne peut pas coder ce chemin en dur. C'est exactement la définition d'un **agent** selon Anthropic : *un système où le LLM dirige dynamiquement son propre processus et son usage des outils*.

Voici le squelette que tu vas transformer en agent dans ce module :

```ts
// planner.ts — AVANT : un seul tour, aucune itération
import Anthropic from '@anthropic-ai/sdk';
const client = new Anthropic();

export async function planOuting(demande: string) {
  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 16000,
    tools, // getWeather, searchActivities, checkAgenda
    messages: [{ role: 'user', content: demande }],
  });
  // ❌ si res.stop_reason === 'tool_use', on N'A PAS exécuté l'outil
  //    ni renvoyé le résultat → Claude n'a jamais vu la météo ni le catalogue
  return res.content.find((b) => b.type === 'text')?.text ?? '';
}
```

**Le problème à résoudre :** un agent, ce n'est pas un appel — c'est une **boucle**. Tant que Claude répond `stop_reason: 'tool_use'`, on exécute les outils, on lui renvoie les résultats, et on **recommence**. La boucle s'arrête quand il répond `end_turn` (plan final) ou qu'un garde-fou coupe (trop d'itérations, budget dépassé).

---

## 2. Théorie complète, concise

### 2.1 Agent vs workflow vs simple prompt

Anthropic distingue trois niveaux — et recommande **le plus simple qui marche** :

- **Simple prompt (+ éventuellement des outils sur un tour)** : la réponse tient en un ou deux appels au chemin fixe. Une question factuelle, une reformulation, une extraction. 90 % des cas.
- **Workflow** : *LLM et outils orchestrés par un **chemin de code prédéfini***. Tu connais les étapes à l'avance et tu les câbles toi-même (voir §2.6).
- **Agent** : *le LLM **dirige dynamiquement** son processus et choisit ses outils en boucle*, avec du feedback de l'environnement à chaque pas. Réservé aux problèmes ouverts où on ne peut pas coder le chemin.

> **Le compromis :** un agent échange **latence et coût** contre de la performance sur des tâches imprévisibles. Si un workflow suffit, il est plus rapide, moins cher et plus prévisible. Ne construis un agent que quand le chemin est réellement inconnu à l'avance.

Le bloc de base commun est le **LLM augmenté** : un modèle enrichi d'**outils** (tool use), de **mémoire** et de **récupération** (retrieval / RAG, cours plus loin) qu'il déclenche lui-même.

### 2.2 La boucle agentique : perceive → plan → act

Un agent tourne en cycle jusqu'à atteindre son objectif :

```
        objectif (message user)
             │
             ▼
   ┌──> PERCEIVE  lire l'état + les résultats d'outils du tour précédent
   │         │
   │         ▼
   │     PLAN     le LLM décide : agir (tool_use) ou répondre (end_turn)
   │         │
   │         ▼
   │      ACT     exécuter les outils, produire des observations
   │         │
   └─────────┘   reboucler avec les observations dans le contexte
             │
             ▼   (stop_reason: end_turn  OU  garde-fou déclenché)
         réponse finale
```

Point crucial : à chaque tour, le LLM reçoit la **vérité terrain de l'environnement** (le vrai résultat des outils), ce qui l'empêche d'accumuler des erreurs. L'implémentation reste, mot pour mot Anthropic, *« des LLM qui utilisent des outils en boucle sur la base du feedback de l'environnement »*.

### 2.3 La boucle en TypeScript

C'est la boucle du module 04, généralisée : on tourne tant qu'on n'a pas de réponse finale.

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

type ToolExecutor = (input: Record<string, unknown>) => Promise<unknown>;

async function runAgent(
  objectif: string,
  tools: Anthropic.Tool[],
  executors: Map<string, ToolExecutor>,
  maxIterations = 10, // GARDE-FOU : jamais de while(true) nu
): Promise<string> {
  // L'API est stateless : on accumule TOUT l'historique et on le renvoie
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: objectif },
  ];

  for (let i = 0; i < maxIterations; i++) {
    // PERCEIVE + PLAN : Claude voit l'état complet et décide
    const res = await client.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 16000,
      tools,
      messages,
    });

    // On rejoue le tour assistant TEL QUEL (blocs tool_use inclus)
    messages.push({ role: 'assistant', content: res.content });

    // Fin : Claude a rédigé sa réponse → on sort de la boucle
    if (res.stop_reason === 'end_turn') {
      return res.content.find((b) => b.type === 'text')?.text ?? '';
    }

    // ACT : Claude demande un ou plusieurs outils
    if (res.stop_reason === 'tool_use') {
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const block of res.content) {
        if (block.type !== 'tool_use') continue;
        const exec = executors.get(block.name);
        try {
          const data = await exec!(block.input as Record<string, unknown>);
          results.push({
            type: 'tool_result',
            tool_use_id: block.id, // DOIT matcher l'id du bloc tool_use
            content: JSON.stringify(data),
          });
        } catch (err) {
          results.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: `Erreur : ${(err as Error).message}`,
            is_error: true, // Claude voit l'échec et s'adapte au tour suivant
          });
        }
      }
      // Les observations repartent comme un message user → PERCEIVE suivant
      messages.push({ role: 'user', content: results });
      continue;
    }

    // stop_reason inattendu (max_tokens, pause_turn…) → on ne boucle pas à l'aveugle
    return res.content.find((b) => b.type === 'text')?.text ?? '(arrêt inattendu)';
  }

  // GARDE-FOU atteint : la boucle n'a jamais convergé
  return "Limite d'itérations atteinte sans réponse finale.";
}
```

> **Rappel invariant (module 04) :** chaque bloc `tool_use` doit recevoir **exactement un** `tool_result` avec le bon `tool_use_id`, et il faut d'abord rejouer le tour assistant (`content: res.content`). Sinon, 400 au tour suivant.

### 2.4 ReAct : penser puis agir

**ReAct** (*Reasoning + Acting*) est le raisonnement qui sous-tend la boucle : le modèle alterne une **pensée** (analyse de la situation), une **action** (appel d'outil) et une **observation** (résultat), jusqu'à la réponse.

```
Thought:     Il faut d'abord la météo de samedi avant de chercher une activité.
Action:      get_weather({ jour: "samedi" })
Observation: { condition: "pluie", tempC: 14 }
Thought:     Il pleut → je cherche une activité intérieure.
Action:      search_activities({ query: "famille", indoor: true })
Observation: [ { name: "Musée des sciences" }, ... ]
Thought:     J'ai de quoi proposer un plan et vérifier l'agenda.
Action:      check_agenda({ creneau: "samedi 14h-17h" })
Observation: { libre: true }
Answer:      Samedi après-midi (pluie annoncée) : Musée des sciences, 14h-17h, créneau libre.
```

Avec l'API Claude, tu **n'as pas** à parser toi-même ce texte `Thought/Action/Observation` : le SDK le structure pour toi via les blocs `tool_use` (l'action) et `tool_result` (l'observation), et le raisonnement vit dans les blocs `thinking`. La boucle §2.3 **est** une implémentation de ReAct. Le format texte ci-dessus reste utile pour **lire les traces** et déboguer un agent.

### 2.5 Garde-fous : ce qui empêche un agent de déraper

Un agent autonome peut boucler à l'infini, exploser le budget, ou exécuter une action destructrice. Anthropic insiste : **conditions d'arrêt, points de contrôle humains, tests en bac à sable**. Les garde-fous concrets :

```ts
interface Guardrails {
  maxIterations: number;        // borne dure de la boucle (déjà dans runAgent)
  maxCostUsd: number;           // budget : on somme usage.*_tokens × prix, on coupe
  allowedTools: string[];       // allow-list : seuls ces outils sont exécutables
  requireConfirmation: string[]; // outils à effet de bord → human-in-the-loop
}

// Avant d'exécuter un outil demandé par Claude :
function gateTool(name: string, g: Guardrails): 'run' | 'confirm' | 'deny' {
  if (!g.allowedTools.includes(name)) return 'deny';       // hors allow-list
  if (g.requireConfirmation.includes(name)) return 'confirm'; // demande un humain
  return 'run';
}
```

- **Limite d'itérations** — jamais de `while (true)` nu. La boucle `for` de `runAgent` borne le pire cas.
- **Budget de coût** — accumule `res.usage.input_tokens` / `output_tokens` × prix (table module 04) après chaque tour ; si le seuil est franchi, on stoppe avec un message clair.
- **Allow-list plutôt que deny-list** — n'exécute **que** les outils explicitement autorisés. Une deny-list oublie toujours un cas.
- **Human-in-the-loop** — pour toute action à effet de bord (envoyer un mail, écrire en base, réserver), on demande une confirmation avant d'exécuter.

> **La règle d'or :** *un agent qui se trompe coûte plus cher qu'un agent qui demande confirmation.* Sur les actions irréversibles, préfère toujours la sécurité à l'autonomie.

### 2.6 Orchestration multi-agents : les patterns Anthropic

Avant de coder « plusieurs agents », rappelle-toi : **la plupart des besoins sont des workflows**, pas des essaims d'agents. Anthropic nomme cinq patterns, du plus simple au plus riche :

| Pattern | Idée | Quand |
|---------|------|-------|
| **Prompt chaining** | découper en appels séquentiels, chaque sortie nourrit le suivant | tâche décomposable en étapes fixes |
| **Routing** | classifier l'entrée, l'envoyer à un prompt/agent spécialisé | catégories d'entrées distinctes |
| **Parallelization** | découper (sectioning) ou voter (voting) sur plusieurs appels | sous-tâches indépendantes / robustesse |
| **Orchestrator-workers** | un LLM central délègue dynamiquement à des workers | sous-tâches non connues à l'avance |
| **Evaluator-optimizer** | un LLM produit, un autre critique et fait itérer | qualité mesurable, raffinement utile |

Un « agent spécialisé » = **un system prompt + un jeu d'outils + la boucle §2.3**. Le **routing** est le point d'entrée le plus courant :

```ts
// Un routeur classifie la tâche, puis délègue à l'agent voulu.
async function route(task: string): Promise<'sortie' | 'budget' | 'general'> {
  const res = await client.messages.create({
    model: 'claude-haiku-4-5', // routage = tâche simple → modèle rapide/pas cher
    max_tokens: 20,
    messages: [{ role: 'user', content:
      `Classe en une catégorie: sortie, budget, general.\nTâche: ${task}` }],
  });
  const t = res.content.find((b) => b.type === 'text')?.text?.trim().toLowerCase();
  return (t === 'sortie' || t === 'budget') ? t : 'general';
}
```

> **Choix du modèle par rôle :** le routeur ou un classifieur → Haiku (rapide, pas cher) ; l'agent qui raisonne sur un plan complexe → Opus 4.8. Mélanger les modèles selon la difficulté du sous-problème est un levier de coût majeur.

### 2.7 Mémoire et état

L'API est **stateless** : la « mémoire » d'un agent, c'est **toi** qui la tiens. Deux horizons :

- **Mémoire de session** = le tableau `messages` accumulé pendant la boucle. Il grossit à chaque tour (chaque `tool_result` s'ajoute) → il coûte de plus en plus cher en input.
- **Mémoire persistante** = un store (fichier, base, vecteurs) rechargé entre les sessions. Pour TribuZen : les préférences de la famille, les sorties déjà faites.

Quand l'historique devient long, on **compresse** : résumer les vieux tours en un message court et ne garder intacts que les N derniers.

```ts
// Compression naïve : au-delà de N tours, on résume les plus anciens.
async function compact(
  messages: Anthropic.MessageParam[],
  keepLast = 6,
): Promise<Anthropic.MessageParam[]> {
  if (messages.length <= keepLast + 2) return messages;
  const old = messages.slice(0, -keepLast);
  const res = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 512,
    messages: [
      ...old,
      { role: 'user', content: 'Résume ces échanges en 5 lignes : décisions et faits établis.' },
    ],
  });
  const resume = res.content.find((b) => b.type === 'text')?.text ?? '';
  // On repart d'un contexte compact + les derniers tours intacts
  return [
    { role: 'user', content: `Contexte résumé des tours précédents :\n${resume}` },
    ...messages.slice(-keepLast),
  ];
}
```

> **Note :** Anthropic expose aussi un *Memory tool* côté API (store de fichiers persistant que Claude gère lui-même) — utile pour de la mémoire longue durée sans réinventer le stockage. Ici on reste sur une compression maison pour comprendre le mécanisme.

### 2.8 Coûts d'un agent

Un agent, c'est **plusieurs appels par requête utilisateur**, et chaque appel renvoie **tout l'historique grossissant**. Le coût peut croître de façon quadratique si on n'y prend pas garde. Les leviers :

- **prompt caching** (module 04) sur le préfixe stable (system + définitions d'outils) → l'input répété est facturé ~0,1× ;
- **compression** de la mémoire (§2.7) pour borner la taille du contexte ;
- **bon modèle par rôle** (§2.6) : Haiku pour router/classifier, Opus pour raisonner ;
- **`maxIterations` + budget** (§2.5) pour couper les runaways.

---

## 3. Worked examples

### Exemple 1 — L'agent « planificateur de sortie famille » (résolution du cas concret)

On transforme le squelette du §1 en agent : trois outils, la boucle, un plafond d'itérations.

```ts
// planner.ts — APRÈS : un vrai agent en boucle
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const tools: Anthropic.Tool[] = [
  {
    name: 'get_weather',
    description: "Météo d'un jour donné pour la ville de la famille",
    input_schema: {
      type: 'object',
      properties: { jour: { type: 'string', description: 'ex: samedi' } },
      required: ['jour'],
    },
  },
  {
    name: 'search_activities',
    description: 'Recherche des activités familles dans le catalogue TribuZen',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        indoor: { type: 'boolean', description: 'true si repli intérieur (pluie)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'check_agenda',
    description: 'Vérifie si un créneau est libre dans l’agenda familial',
    input_schema: {
      type: 'object',
      properties: { creneau: { type: 'string', description: 'ex: samedi 14h-17h' } },
      required: ['creneau'],
    },
  },
];

// Stubs — en vrai : appels météo, Prisma sur le catalogue, API agenda
const executors = new Map<string, (i: any) => Promise<unknown>>([
  ['get_weather', async ({ jour }) => ({ jour, condition: 'pluie', tempC: 14 })],
  ['search_activities', async ({ indoor }) =>
    indoor
      ? [{ id: 'a2', name: 'Musée des sciences', indoor: true }]
      : [{ id: 'a1', name: 'Sentier des cascades', indoor: false }]],
  ['check_agenda', async ({ creneau }) => ({ creneau, libre: true })],
]);

export async function planOuting(demande: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: demande }];
  const maxIterations = 8; // garde-fou

  for (let i = 0; i < maxIterations; i++) {
    const res = await client.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 16000,
      system:
        'Agent TribuZen. Planifie une sortie famille : vérifie la météo, ' +
        'choisis une activité cohérente, confirme le créneau. Réponds en français.',
      tools,
      messages,
    });

    messages.push({ role: 'assistant', content: res.content });

    if (res.stop_reason === 'end_turn') {
      return res.content.find((b) => b.type === 'text')?.text ?? '';
    }
    if (res.stop_reason !== 'tool_use') break;

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== 'tool_use') continue;
      const exec = executors.get(block.name);
      try {
        const data = await exec!(block.input);
        results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(data) });
      } catch (e) {
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: `Erreur : ${(e as Error).message}`,
          is_error: true,
        });
      }
    }
    messages.push({ role: 'user', content: results });
  }
  return "Limite d'itérations atteinte : demande trop complexe, reformule.";
}

// await planOuting('Sortie samedi après-midi, 2 adultes 2 enfants, vérifie qu’on est libres.');
```

**Ce qui se passe, tour par tour :**
1. Tour 1 : Claude appelle `get_weather({ jour: 'samedi' })` → observation « pluie ».
2. Tour 2 : ayant vu la pluie, il appelle `search_activities({ query: 'famille', indoor: true })`.
3. Tour 3 : il appelle `check_agenda({ creneau: 'samedi 14h-17h' })` → « libre ».
4. Tour 4 : `stop_reason: 'end_turn'` → il rédige le plan et la boucle sort.

L'**ordre et le contenu** des appels 2 et 3 dépendent des observations : c'est ça, un agent — et pourquoi un simple prompt ne pouvait pas le faire.

### Exemple 2 — Décider : agent, workflow, ou simple prompt ?

Trois demandes TribuZen, trois bons choix :

| Demande | Bon outil | Pourquoi |
|---------|-----------|----------|
| « Reformule cette description d'activité en plus court » | **simple prompt** | un seul tour, chemin fixe, aucun outil |
| « Génère la newsletter : titre → intro → 3 activités → CTA » | **workflow (prompt chaining)** | étapes connues d'avance, câblées en code |
| « Trouve-nous une sortie samedi selon météo + agenda » | **agent** | nombre et ordre des étapes inconnus, dépend des résultats |

> **Heuristique :** peux-tu écrire le chemin des étapes à l'avance ? Oui → prompt ou workflow. Non, il dépend des résultats intermédiaires → agent. Commence toujours par le plus simple ; ajoute de l'autonomie seulement quand la tâche l'exige.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Appeler ça un « agent » quand un prompt suffit

Un appel avec des outils sur **un seul tour** n'est pas un agent, c'est du tool use. Un agent implique une **boucle** où le LLM décide de la suite selon les observations. Surtout : ne construis pas un agent quand un workflow (chemin fixe) ferait l'affaire — tu paies latence et coût pour rien.

### PIÈGE #2 — `while (true)` sans limite d'itérations

```ts
// ❌ Un outil qui échoue en boucle, ou un LLM qui n'converge pas → boucle infinie + facture
while (true) { /* ... */ }

// ✅ Borne dure
for (let i = 0; i < maxIterations; i++) { /* ... */ }
```

La limite d'itérations n'est pas optionnelle : c'est le premier garde-fou.

### PIÈGE #3 — Ne pas renvoyer les `tool_result` (ou mal les apparier)

Après `stop_reason: 'tool_use'`, si tu ne rejoues pas le tour assistant puis un `tool_result` **par** `tool_use` (même `tool_use_id`), l'appel suivant renvoie **400**. Un agent qui « ne fait rien » vient souvent de là : on a lu le `tool_use` mais jamais renvoyé l'observation.

### PIÈGE #4 — Deny-list au lieu d'allow-list

```ts
// ❌ Fragile : tu oublieras toujours un outil dangereux
blockedTools: ['delete_file', 'format_disk']

// ✅ Robuste : seul ce qui est explicitement listé passe
allowedTools: ['get_weather', 'search_activities', 'check_agenda']
```

Une allow-list échoue en sécurité (un outil inconnu est refusé par défaut) ; une deny-list échoue en danger.

### PIÈGE #5 — Ignorer la croissance du contexte

À chaque tour, `messages` grossit (le `tool_result` s'ajoute) et **tout** est renvoyé. Sur un agent à 15 tours, l'input du dernier appel contient les 14 précédents. Sans **prompt caching** ni **compression**, le coût explose. Mesure `usage` à chaque tour.

### PIÈGE #6 — Confondre orchestration et « plein d'agents »

Multiplier les agents ajoute de la latence, du coût et des points de défaillance. La plupart des cas sont un **routing** ou un **prompt chaining** simple (§2.6). N'introduis l'orchestrator-workers que quand les sous-tâches sont réellement inconnues à l'avance.

---

## 5. Ancrage TribuZen

L'agent est la brique qui transforme l'assistant TribuZen (module 04, un tour) en **assistant proactif** capable d'enchaîner des actions.

**Agent « planificateur de sortie »** (Exemple 1) — enchaîne `get_weather`, `search_activities`, `check_agenda` en boucle pour proposer un plan concret et vérifié. C'est le premier vrai agent du produit ; ses outils sont exactement ceux que MCP (module 05) expose de façon standardisée.

**Routing** — le back-office route la demande du parent : « sortie » → agent planificateur, « budget » → agent budget famille, sinon assistant général (§2.6). Un Haiku classifie, l'agent Opus exécute.

**Garde-fous & coûts** — chaque agent tourne sous `maxIterations`, un budget en $ par session, une allow-list d'outils, et une confirmation humaine avant toute action à effet de bord (réserver, envoyer un mail à la famille).

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      agents/
        agent-loop.ts        ← runAgent (boucle perceive-plan-act + garde-fous)
        outing-planner.ts    ← Exemple 1 (get_weather, search_activities, check_agenda)
        router.ts            ← routing Haiku vers l'agent spécialisé
        memory.ts            ← compression du contexte (compact)
```

---

## 6. Points clés

1. Un **agent** = une **boucle** où le LLM décide, agit via des outils, observe, et recommence jusqu'à `end_turn` ou un garde-fou — pas un simple appel.
2. La boucle est **perceive → plan → act** : le contexte complet à chaque tour, `stop_reason: 'tool_use'` → exécuter → renvoyer un `tool_result` par `tool_use`, reboucler.
3. **ReAct** (thought/action/observation) est le raisonnement de la boucle ; le SDK le structure via `tool_use` / `tool_result` — pas de parsing texte à faire.
4. **Simple prompt < workflow < agent** : choisis le plus simple qui marche. Chemin connu → workflow ; chemin inconnu, dépendant des résultats → agent.
5. **Garde-fous obligatoires** : `maxIterations`, budget en $, allow-list d'outils, human-in-the-loop sur les effets de bord. Règle d'or : sécurité > autonomie.
6. **Patterns d'orchestration** (Anthropic) : prompt chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer. Un agent spécialisé = system prompt + outils + boucle.
7. **Mémoire** = ton affaire (API stateless) : session (le tableau `messages`) + persistante (store) ; compresse quand le contexte grossit.
8. **Coûts** : plusieurs appels × historique croissant → prompt caching + compression + bon modèle par rôle (Haiku router, Opus raisonnement) + budget.

---

## 7. Seeds Anki

```
Qu'est-ce qui distingue un agent d'un simple appel avec outils ?|Un agent est une BOUCLE où le LLM décide de la suite selon les observations (tool_use → exécuter → tool_result → reboucler jusqu'à end_turn). Un appel avec outils sur un seul tour n'est que du tool use, pas un agent.
Décris la boucle agentique perceive-plan-act.|PERCEIVE : le LLM lit l'état complet + les résultats d'outils du tour précédent. PLAN : il décide d'agir (stop_reason tool_use) ou de répondre (end_turn). ACT : on exécute les outils, on renvoie un tool_result par tool_use, on reboucle avec les observations dans le contexte.
Selon Anthropic, quelle est la différence entre workflow et agent ?|Un workflow orchestre LLM et outils via un chemin de code PRÉDÉFINI (étapes connues d'avance). Un agent laisse le LLM DIRIGER DYNAMIQUEMENT son processus et ses outils en boucle. On choisit l'agent seulement quand le chemin ne peut pas être codé à l'avance.
Quels garde-fous poser sur un agent ?|Limite d'itérations (jamais de while(true) nu), budget de coût en $ (somme des usage tokens × prix), allow-list d'outils (pas deny-list), et human-in-the-loop sur les actions à effet de bord/irréversibles. Règle d'or : un agent qui se trompe coûte plus cher qu'un agent qui demande confirmation.
Qu'est-ce que le pattern ReAct ?|Reasoning + Acting : le modèle alterne Thought (analyse), Action (appel d'outil) et Observation (résultat) jusqu'à la réponse. Avec le SDK Claude, thought/action/observation sont structurés par les blocs thinking/tool_use/tool_result — pas besoin de parser du texte.
Cite les 5 patterns d'orchestration d'Anthropic.|Prompt chaining (appels séquentiels), routing (classifier puis déléguer), parallelization (sectioning ou voting), orchestrator-workers (un LLM central délègue à des workers), evaluator-optimizer (un LLM produit, un autre critique et fait itérer).
Pourquoi le coût d'un agent peut-il exploser, et comment le maîtriser ?|Un agent fait plusieurs appels par requête et renvoie tout l'historique grossissant à chaque tour (croissance ~quadratique). Leviers : prompt caching sur le préfixe stable (system + outils), compression de la mémoire, bon modèle par rôle (Haiku pour router, Opus pour raisonner), maxIterations + budget.
Comment gère-t-on la mémoire d'un agent, l'API étant stateless ?|L'app tient la mémoire : session = le tableau messages accumulé pendant la boucle ; persistante = un store rechargé entre sessions. Quand l'historique grossit, on compresse (résumer les vieux tours, garder intacts les N derniers) pour borner le coût.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-06-agents-orchestration/README.md`. Coder un vrai agent en boucle qui utilise plusieurs outils TribuZen (météo, catalogue, agenda) avec le SDK `@anthropic-ai/sdk` — garde-fous inclus, corrigé commenté intégral, grille + coach + variante J+30.
