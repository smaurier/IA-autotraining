# Lab 04 — API Claude en TypeScript (streaming + tool use)

> **Outcome :** à la fin, tu sais écrire un vrai appel à la Messages API de Claude en TypeScript qui **streame** la réponse et exécute un **outil** (tool use) via la boucle `stop_reason: 'tool_use'`.
> **Vrai outil :** SDK officiel `@anthropic-ai/sdk` + une vraie clé API Anthropic (Node 20+, `tsx` ou `ts-node`). Zéro harnais simulé.
> **Feedback :** le coach valide en session (exécution réelle observée) — pas de test-runner auto-correcteur.

---

## Énoncé

Tu construis `assistant.ts`, le cœur de l'endpoint `/api/assistant` de TribuZen. Un parent pose une question ; Claude doit pouvoir interroger le catalogue via un outil `search_activities`, puis rédiger une réponse **streamée** au terminal.

Cahier des charges **exact** :

1. Instancier le client `@anthropic-ai/sdk` en lisant `ANTHROPIC_API_KEY` dans l'environnement.
2. Déclarer un outil `search_activities` avec un `input_schema` JSON (`query: string` requis, `indoor: boolean` optionnel).
3. Implémenter la boucle d'appel :
   - appeler `client.messages.stream(...)` avec `model: 'claude-opus-4-8'`, `max_tokens`, `tools`, `messages` ;
   - streamer le texte au terminal au fil de l'eau (`content_block_delta` / `text_delta`) ;
   - après le stream, lire `stream.finalMessage()` ;
   - si `stop_reason === 'end_turn'` → terminé ;
   - sinon, exécuter chaque `tool_use`, renvoyer **un** `tool_result` par outil (bon `tool_use_id`), et reboucler.
4. Le stub `searchActivities` renvoie 2-3 activités en dur (pas de vraie base pour ce lab).
5. Gérer au moins une erreur typée (ex. `Anthropic.RateLimitError`).

**Pré-requis d'environnement :**

```bash
npm install @anthropic-ai/sdk
# .env (git-ignoré) — NE JAMAIS committer de vraie clé
# ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
export ANTHROPIC_API_KEY=...   # ta clé perso, hors du repo
```

**Pas de gap-fill** — tu écris le fichier complet à partir du starter minimal.

### Starter minimal

```ts
// assistant.ts — starter
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

// TODO 1 : déclarer tools: Anthropic.Tool[] avec search_activities

// Stub catalogue — en vrai produit, requête Prisma sur la base TribuZen
async function searchActivities(input: { query: string; indoor?: boolean }) {
  return [
    { id: 'a1', name: 'Sentier des cascades', indoor: false, km: 12 },
    { id: 'a2', name: 'Musée des sciences', indoor: true, km: 5 },
  ].filter((a) => input.indoor === undefined || a.indoor === input.indoor);
}

async function askAssistant(question: string): Promise<void> {
  // TODO 2 : construire messages, boucler stream → finalMessage → tool loop
}

askAssistant('Quelles activités nature ce week-end, ou en intérieur si il pleut ?')
  .catch((e) => console.error(e));
```

Lance avec `npx tsx assistant.ts` et observe le texte se dérouler au terminal.

---

## Étapes (en friction)

1. **Déclare l'outil** — `tools: Anthropic.Tool[]` avec `name`, `description`, et `input_schema` (`type: 'object'`, `properties`, `required: ['query']`).
2. **Amorce l'historique** — `const messages: Anthropic.MessageParam[] = [{ role: 'user', content: question }]`.
3. **Ouvre le stream** — `client.messages.stream({ model, max_tokens, tools, messages })` dans une boucle `while (true)`.
4. **Streame le texte** — `for await (const event of stream)`, écris `event.delta.text` quand `event.type === 'content_block_delta' && event.delta.type === 'text_delta'`.
5. **Récupère le message final** — `const res = await stream.finalMessage()`.
6. **Sors si fini** — `if (res.stop_reason === 'end_turn') return`.
7. **Sinon, exécute les outils** — filtre les blocs `tool_use`, rejoue le tour assistant (`messages.push({ role: 'assistant', content: res.content })`), exécute `searchActivities`, pousse un `tool_result` par `tool_use` (même `tool_use_id`), puis laisse la boucle repartir.
8. **Vérifie les cas limites** — pose une question sans besoin d'outil (Claude répond direct, `end_turn` au 1ᵉʳ tour) ; puis une question qui force l'outil (deux tours). Coupe le réseau → observe le retry du SDK / l'exception typée.

---

## Corrigé complet commenté

```ts
// assistant.ts — corrigé
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement

// 1. Définition de l'outil — le schéma JSON dit à Claude comment l'appeler
const tools: Anthropic.Tool[] = [
  {
    name: 'search_activities',
    description: 'Recherche des activités familles dans le catalogue TribuZen',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Terme de recherche' },
        indoor: { type: 'boolean', description: 'Activité intérieure (si pluie)' },
      },
      required: ['query'], // seul query est obligatoire
    },
  },
];

// Stub catalogue — en vrai produit, requête Prisma sur la base TribuZen
async function searchActivities(input: { query: string; indoor?: boolean }) {
  return [
    { id: 'a1', name: 'Sentier des cascades', indoor: false, km: 12 },
    { id: 'a2', name: 'Musée des sciences', indoor: true, km: 5 },
  ].filter((a) => input.indoor === undefined || a.indoor === input.indoor);
}

async function askAssistant(question: string): Promise<void> {
  // 2. Historique — l'API est stateless, on garde tout côté application
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: question },
  ];

  try {
    // Boucle agentique : on reboucle tant que Claude demande des outils
    while (true) {
      // 3. On STREAME chaque tour (le texte final part au fil de l'eau)
      const stream = client.messages.stream({
        model: 'claude-opus-4-8',
        max_tokens: 16000,
        system: 'Assistant famille TribuZen. Réponds en français, concis.',
        tools,
        messages,
      });

      // 4. Affichage token par token
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          process.stdout.write(event.delta.text);
        }
      }

      // 5. Message complet (usage, stop_reason, blocs tool_use)
      const res = await stream.finalMessage();

      // 6. Claude a fini de parler → terminé (le texte est déjà affiché)
      if (res.stop_reason === 'end_turn') {
        process.stdout.write('\n');
        return;
      }

      // 7. Claude demande un/des outils
      const toolUses = res.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      );

      // 7a. On rejoue le tour assistant TEL QUEL (blocs tool_use inclus) —
      //     sinon l'appel suivant renvoie 400
      messages.push({ role: 'assistant', content: res.content });

      // 7b. Un tool_result par tool_use, avec le bon tool_use_id
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        try {
          const data = await searchActivities(
            tu.input as { query: string; indoor?: boolean },
          );
          results.push({
            type: 'tool_result',
            tool_use_id: tu.id, // DOIT matcher l'id du bloc tool_use
            content: JSON.stringify(data),
          });
        } catch {
          results.push({
            type: 'tool_result',
            tool_use_id: tu.id,
            content: 'Recherche indisponible.',
            is_error: true, // Claude voit l'échec et s'adapte
          });
        }
      }
      messages.push({ role: 'user', content: results });
      // La boucle repart : Claude intègre les résultats et rédige
    }
  } catch (err) {
    // 5 (énoncé) : exceptions typées, jamais de matching de chaîne
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('\nClé API invalide — vérifie ANTHROPIC_API_KEY.');
    } else if (err instanceof Anthropic.RateLimitError) {
      console.error('\nRate limit atteint (le SDK a déjà retenté).');
    } else if (err instanceof Anthropic.APIError) {
      console.error(`\nErreur API ${err.status}: ${err.message}`);
    } else {
      throw err;
    }
  }
}

askAssistant('Quelles activités nature ce week-end, ou en intérieur si il pleut ?')
  .catch((e) => console.error(e));
```

**Pourquoi ce corrigé est correct :**
- La boucle `while (true)` est la boucle agentique minimale : on ne sort que sur `stop_reason === 'end_turn'`. Tout `tool_use` déclenche un tour supplémentaire.
- On streame **à chaque tour**, mais seul le dernier tour produit du texte visible (les tours intermédiaires servent à appeler l'outil) — le front reçoit donc uniquement la rédaction finale.
- Le trio invariant du tool use est respecté : rejouer `res.content` comme tour assistant, puis **un** `tool_result` par `tool_use` avec le bon `tool_use_id`. Manquer l'un des trois → 400 au tour suivant.
- `is_error: true` dans le `tool_result` laisse Claude gérer l'échec (réessayer autrement, ou le dire à l'utilisateur) au lieu de crasher l'endpoint.
- Les erreurs sont attrapées par classe (`instanceof`), du plus spécifique au plus général — le SDK a déjà retenté les 429/5xx.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — sans rouvrir ce corrigé ni le module 04, **en 30 minutes** :

1. Ajoute un **deuxième outil** `get_weather` (`input_schema` avec `city: string`) qui renvoie un stub météo. Claude doit choisir seul entre `search_activities` et `get_weather` — voire enchaîner les deux (météo → puis activités intérieures si pluie).
2. Après la réponse, **affiche le coût estimé** de l'échange : additionne `usage.input_tokens` et `usage.output_tokens` de chaque `finalMessage`, applique le tarif Opus 4.8 ($5/M in, $25/M out).
3. **Active le prompt caching** sur le system prompt (`cache_control: { type: 'ephemeral' }`) et vérifie `usage.cache_read_input_tokens` sur le 2ᵉ appel.

**Critère de réussite :** l'échange fonctionne en réel, Claude appelle le bon outil selon la question, et le coût affiché est cohérent avec `usage`.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce code devient le service back-office de l'assistant :

```
tribuzen/
  src/
    server/
      assistant/
        assistant.service.ts   ← ce lab (Messages API + streaming + tool use)
        activities.tool.ts      ← search_activities (input_schema)
```

**Différences par rapport au lab :**

- `searchActivities` deviendra une vraie requête Prisma sur la base des activités TribuZen (le lab renvoie des stubs).
- Le streaming passera par du **SSE** vers le front (le lab écrit au terminal via `process.stdout`).
- La clé API viendra d'un gestionnaire de secrets (env de prod), jamais d'un `.env` committé.
- Au module 05, l'outil ad hoc `search_activities` sera remplacé par un **serveur MCP** ; au module 06, plusieurs de ces appels seront orchestrés par un agent de suggestion de sorties.

**Commit cible :**
```
feat(assistant): endpoint Claude streamé + tool use search_activities
```
