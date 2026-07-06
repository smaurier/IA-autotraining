# Lab 06 — Agents & orchestration

> **Outcome :** à la fin, tu sais coder un **vrai agent en boucle** (perceive-plan-act) qui appelle plusieurs outils TribuZen jusqu'à produire un plan, avec des garde-fous (max d'itérations, allow-list, budget).
> **Vrai outil :** SDK `@anthropic-ai/sdk` + `tsx`, appels réels à la Messages API de Claude (`claude-opus-4-8`). AUCUN harnais simulé, aucune fausse réponse LLM.
> **Feedback :** le coach valide en session — pas de test-runner auto-correcteur. Le critère, c'est l'agent qui tourne pour de vrai et enchaîne les bons outils.

---

## Prérequis & setup

Tu as déjà fait le lab 04 (tool use sur un tour). Ici on met **la boucle**.

```bash
mkdir lab-06-agent && cd lab-06-agent
npm init -y
npm install @anthropic-ai/sdk
npm install -D tsx typescript
```

Clé API dans `.env` (git-ignoré) — **jamais** de vraie clé committée :

```bash
# .env — NE JAMAIS committer (ajoute .env au .gitignore)
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

Charge l'env : `node --env-file=.env --import tsx agent.ts` (ou `dotenv`).

---

## Énoncé

Tu construis `agent.ts` : l'agent **planificateur de sortie famille** de TribuZen. Un parent envoie une demande en langage naturel ; l'agent enchaîne **trois outils** dans l'ordre qu'il juge utile, puis rédige un plan.

**Cahier des charges exact :**

1. Définir trois outils (`input_schema` réel) :
   - `get_weather({ jour })` → renvoie une condition météo (stub : tu codes la donnée).
   - `search_activities({ query, indoor? })` → renvoie une liste d'activités (stub filtré sur `indoor`).
   - `check_agenda({ creneau })` → renvoie `{ libre: boolean }` (stub).
2. Écrire la **boucle agentique** : tant que `stop_reason === 'tool_use'`, exécuter les outils, renvoyer un `tool_result` par `tool_use`, reboucler ; sortir sur `end_turn`.
3. Poser **trois garde-fous** :
   - `maxIterations` (boucle `for`, pas `while(true)`),
   - une **allow-list** d'outils (un outil hors liste → `tool_result` `is_error`, pas d'exécution),
   - un **compteur de coût** : accumuler `usage.input_tokens` + `usage.output_tokens` × prix Opus 4.8 ($5/$25 par M) et **couper** si un budget est dépassé.
4. Faire tourner l'agent sur : « Trouve-nous une sortie samedi après-midi, 2 adultes 2 enfants, et vérifie qu'on est libres », en **loggant chaque tour** (quel outil, quel input, quelle observation) pour voir le raisonnement ReAct.

**Pas de gap-fill** — tu écris `agent.ts` en entier depuis le starter.

### Starter minimal

```ts
// agent.ts — starter
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

// TODO 1 : définir les 3 outils (Anthropic.Tool[]) avec input_schema
const tools: Anthropic.Tool[] = [];

// TODO 2 : les exécuteurs (stubs) — Map<nom, (input) => Promise<unknown>>
const executors = new Map<string, (i: any) => Promise<unknown>>();

const ALLOWED = new Set<string>([/* TODO 3a : noms d'outils autorisés */]);
const MAX_ITERATIONS = 8;
const MAX_COST_USD = 0.5;

async function runAgent(demande: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: demande }];
  let costUsd = 0;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    // TODO 4 : appel Claude (model, max_tokens, tools, messages)
    // TODO 5 : accumuler le coût depuis res.usage ; couper si > MAX_COST_USD
    // TODO 6 : rejouer le tour assistant ; si end_turn → return texte
    // TODO 7 : sinon exécuter chaque tool_use (allow-list !) → tool_result → reboucler
  }
  return "Limite d'itérations atteinte.";
}

runAgent('Sortie samedi après-midi, 2 adultes 2 enfants, vérifie qu’on est libres.')
  .then((plan) => console.log('\n=== PLAN ===\n' + plan))
  .catch(console.error);
```

---

## Étapes (en friction)

1. **Définis les 3 outils** — `name`, `description` claire (Claude choisit d'après elle), `input_schema` (type object, properties, required).
2. **Écris les stubs** dans `executors` — `get_weather` renvoie `{ condition: 'pluie' }` pour forcer un repli intérieur ; `search_activities` filtre sur `indoor` ; `check_agenda` renvoie `{ libre: true }`.
3. **Remplis l'allow-list** avec les trois noms d'outils.
4. **Code la boucle** : appel, puis `messages.push({ role: 'assistant', content: res.content })`.
5. **Gère `end_turn`** : retourne le bloc texte.
6. **Gère `tool_use`** : pour chaque bloc, vérifie l'allow-list ; si OK exécute, sinon `tool_result` avec `is_error: true`. Renvoie **un** `tool_result` par `tool_use` (même `tool_use_id`). Log `[tour i] outil(input) → observation`.
7. **Ajoute le budget** : après chaque appel, `costUsd += (usage.input_tokens/1e6)*5 + (usage.output_tokens/1e6)*25` ; si `costUsd > MAX_COST_USD`, sors avec un message.
8. **Fais tourner** et lis les logs : l'agent appelle-t-il `get_weather` **avant** `search_activities` ? Reformule-t-il en `indoor: true` après avoir vu la pluie ? C'est ça, la boucle ReAct.

---

## Corrigé complet commenté

```ts
// agent.ts — corrigé
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement

// --- 1. Définition des outils (schéma JSON dans input_schema) ---
const tools: Anthropic.Tool[] = [
  {
    name: 'get_weather',
    description: "Météo d'un jour donné pour la ville de la famille.",
    input_schema: {
      type: 'object',
      properties: { jour: { type: 'string', description: 'ex: samedi' } },
      required: ['jour'],
    },
  },
  {
    name: 'search_activities',
    description: 'Recherche des activités familles dans le catalogue TribuZen.',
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
    description: "Vérifie si un créneau est libre dans l'agenda familial.",
    input_schema: {
      type: 'object',
      properties: { creneau: { type: 'string', description: 'ex: samedi 14h-17h' } },
      required: ['creneau'],
    },
  },
];

// --- 2. Exécuteurs (stubs déterministes — en vrai : API météo, Prisma, agenda) ---
const executors = new Map<string, (i: any) => Promise<unknown>>([
  // Pluie forcée pour observer l'agent basculer en repli intérieur
  ['get_weather', async ({ jour }) => ({ jour, condition: 'pluie', tempC: 14 })],
  ['search_activities', async ({ indoor }) =>
    indoor
      ? [{ id: 'a2', name: 'Musée des sciences', indoor: true, km: 5 }]
      : [{ id: 'a1', name: 'Sentier des cascades', indoor: false, km: 12 }]],
  ['check_agenda', async ({ creneau }) => ({ creneau, libre: true })],
]);

// --- 3. Garde-fous ---
const ALLOWED = new Set(['get_weather', 'search_activities', 'check_agenda']);
const MAX_ITERATIONS = 8;   // borne dure : jamais de while(true)
const MAX_COST_USD = 0.5;   // budget par requête

// Prix Opus 4.8 (par million de tokens) — voir module 04
const IN_PER_M = 5.0;
const OUT_PER_M = 25.0;

async function runAgent(demande: string): Promise<string> {
  // L'API est stateless : on accumule tout l'historique et on le renvoie
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: demande }];
  let costUsd = 0;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    // PERCEIVE + PLAN : Claude voit l'état complet et décide de la suite
    const res = await client.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 16000,
      system:
        'Agent TribuZen. Planifie une sortie famille : vérifie la météo, ' +
        'choisis une activité cohérente avec la météo, confirme le créneau. ' +
        'Réponds en français, concis.',
      tools,
      messages,
    });

    // Garde-fou budget : on somme les tokens réels facturés
    costUsd += (res.usage.input_tokens / 1e6) * IN_PER_M
             + (res.usage.output_tokens / 1e6) * OUT_PER_M;
    if (costUsd > MAX_COST_USD) {
      return `Budget dépassé ($${costUsd.toFixed(3)}) — arrêt de sécurité.`;
    }

    // On rejoue le tour assistant TEL QUEL (blocs tool_use inclus) — obligatoire
    messages.push({ role: 'assistant', content: res.content });

    // Fin : Claude a rédigé son plan
    if (res.stop_reason === 'end_turn') {
      return res.content.find((b) => b.type === 'text')?.text ?? '';
    }
    // Tout autre arrêt (max_tokens, pause_turn…) : on ne boucle pas à l'aveugle
    if (res.stop_reason !== 'tool_use') {
      return res.content.find((b) => b.type === 'text')?.text ?? '(arrêt inattendu)';
    }

    // ACT : exécuter chaque outil demandé
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== 'tool_use') continue;

      // Garde-fou allow-list : un outil non autorisé n'est PAS exécuté
      if (!ALLOWED.has(block.name)) {
        console.warn(`[tour ${i}] REFUSÉ (hors allow-list): ${block.name}`);
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: `Outil '${block.name}' non autorisé.`,
          is_error: true, // Claude voit le refus et s'adapte
        });
        continue;
      }

      try {
        const data = await executors.get(block.name)!(block.input);
        console.log(`[tour ${i}] ${block.name}(${JSON.stringify(block.input)}) → ${JSON.stringify(data)}`);
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,       // DOIT matcher l'id du bloc tool_use
          content: JSON.stringify(data),
        });
      } catch (e) {
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: `Erreur : ${(e as Error).message}`,
          is_error: true,
        });
      }
    }

    // Les observations repartent comme un message user → PERCEIVE du tour suivant
    messages.push({ role: 'user', content: results });
  }

  // Garde-fou itérations : la boucle n'a jamais convergé
  return "Limite d'itérations atteinte sans réponse finale.";
}

runAgent('Sortie samedi après-midi, 2 adultes 2 enfants, vérifie qu’on est libres.')
  .then((plan) => console.log(`\n=== PLAN (coût ~ ok) ===\n${plan}`))
  .catch(console.error);
```

**Pourquoi ce corrigé est correct :**
- **C'est une boucle, pas un appel** : tant que `stop_reason === 'tool_use'`, on exécute et on reboucle — c'est ce qui en fait un agent (pas du tool use sur un tour comme au lab 04).
- **Ordre émergent** : l'agent appelle `get_weather` d'abord, voit « pluie », **puis** `search_activities({ indoor: true })`. Cet enchaînement n'est codé nulle part — il émerge des observations. C'est le cœur de ReAct.
- **Les 3 garde-fous sont indépendants** : `MAX_ITERATIONS` borne la boucle, `ALLOWED` borne les actions, `MAX_COST_USD` borne la facture. Chacun peut couper seul.
- **Invariant tool_use/tool_result respecté** : on rejoue le tour assistant, puis **un** `tool_result` par `tool_use` avec le bon `tool_use_id` — sinon 400 au tour suivant.
- **`is_error: true`** sur le refus allow-list laisse Claude s'adapter (il reformule ou abandonne l'outil) au lieu de planter.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — reproduis l'agent **de mémoire, en 30 minutes**, sans rouvrir ce corrigé ni le module 06 :

1. Ajoute un **quatrième outil** `book_activity({ activityId, creneau })` qui **écrit** (effet de bord) → il doit passer par un **human-in-the-loop** : avant de l'exécuter, affiche l'action et lis une confirmation `y/n` au clavier (`node:readline`). Sur `n`, renvoie un `tool_result` « refusé par l'utilisateur ».
2. Ajoute la **compression de mémoire** : si `messages.length > 10`, résume les plus anciens (appel Haiku) et ne garde que les 6 derniers tours intacts.
3. **Critère de réussite :** l'agent planifie ET demande confirmation avant de réserver ; le contexte ne grossit plus linéairement au-delà de 10 messages.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, l'agent vit ici :

```
tribuzen/
  src/
    server/
      agents/
        agent-loop.ts        ← la boucle générique (runAgent + garde-fous)
        outing-planner.ts    ← les 3 outils + le system prompt du planificateur
        router.ts            ← routing Haiku (sortie / budget / general)
```

**Différences par rapport au lab :**
- Les stubs deviennent de **vrais outils** : `get_weather` → API météo, `search_activities` → Prisma sur le catalogue, `check_agenda` → API agenda familial. Idéalement exposés via un **serveur MCP** (module 05) plutôt qu'en dur.
- Le budget et les garde-fous sont **centralisés** dans `agent-loop.ts` et configurés par agent (un agent lecture-seule vs un agent qui réserve).
- Le human-in-the-loop passe par l'UI (modale de confirmation) au lieu du clavier.

**Commit cible :**
```
feat(agents): planificateur de sortie — boucle agentique météo/catalogue/agenda + garde-fous
```
