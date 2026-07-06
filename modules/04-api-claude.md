---
titre: API Claude — SDK Anthropic en TypeScript
cours: 18-ia
notions: ["SDK @anthropic-ai/sdk", "Messages API (messages.create)", "streaming (content_block_delta)", "tool use (input_schema / tool_result)", "prompt caching (cache_control ephemeral)", "gestion tokens et coûts", "erreurs et retries (typed exceptions)", "adaptive thinking et effort", "modèles Claude 4.x"]
outcomes:
  - sait appeler la Messages API de Claude en TypeScript avec le SDK officiel @anthropic-ai/sdk
  - sait streamer une réponse token par token et récupérer le message final
  - sait définir un outil (input_schema) et boucler sur stop_reason tool_use pour renvoyer un tool_result
  - sait activer le prompt caching et lire cache_read_input_tokens pour vérifier les hits
  - sait estimer le coût d'un appel et gérer erreurs et retries avec les exceptions typées du SDK
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code]
next: 05-mcp-model-context-protocol
libs: ["@anthropic-ai/sdk"]
tribuzen: back-office TribuZen — endpoint /api/assistant qui appelle Claude (Messages API, streaming, tool use)
last-reviewed: 2026-07
---

# API Claude — SDK Anthropic en TypeScript

> **Outcomes — tu sauras FAIRE :** appeler la Messages API de Claude en TypeScript, streamer une réponse, définir et exécuter un outil (tool use), activer le prompt caching, estimer les coûts et gérer erreurs/retries.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module est centré sur **Claude (SDK Anthropic)**. OpenAI n'apparaît qu'en **comparaison brève** (§4) pour repérer les différences de forme. MCP (protocole d'outils standardisé) est le sujet du **module 05** ; les agents/orchestration, le **module 06**.
>
> **Faits vérifiés** contre le skill `claude-api` (source Anthropic embarquée, faisant autorité pour les IDs de modèles et les prix). Modèle par défaut : **Claude Opus 4.8** (`claude-opus-4-8`).

## 1. Cas concret d'abord

Dans TribuZen, tu dois exposer un endpoint back-office `/api/assistant`. Le front envoie une question d'un parent (« Propose une sortie nature ce week-end pour 2 adultes et 2 enfants ») et attend une réponse rédigée par Claude, **streamée** pour que l'UI affiche le texte au fil de l'eau.

Un collègue a laissé ce squelette Node/TypeScript — non fonctionnel :

```ts
// api/assistant.ts — AVANT (ne marche pas)
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // clé ? modèle ? max_tokens ?

export async function askAssistant(question: string) {
  const res = await client.messages.create({
    // model manquant, max_tokens manquant → erreur 400
    messages: [{ role: 'user', content: question }],
  });
  return res.text; // ← 'text' n'existe pas sur une réponse Anthropic
}
```

**Trois problèmes concrets à résoudre dans ce module :**

1. **Requête invalide** : `model` et `max_tokens` sont obligatoires — sans eux, l'API renvoie `400 invalid_request_error`.
2. **Lecture de la réponse** : le contenu n'est pas `res.text` mais un **tableau de blocs** `res.content`, qu'il faut filtrer par `type === 'text'`.
3. **Pas de streaming** : `messages.create` attend la réponse entière. Pour l'UI TribuZen, il faut `messages.stream` et itérer sur les événements.

À la fin, cet endpoint saura : appeler Claude, streamer, et — bonus — appeler un outil `search_activities` (tool use) pour ancrer la réponse sur le vrai catalogue TribuZen.

---

## 2. Théorie complète, concise

### 2.1 Installation et client

```bash
npm install @anthropic-ai/sdk
```

La clé API vit dans une variable d'environnement, **jamais** dans le code. Fichier `.env` (git-ignoré) :

```bash
# .env — NE JAMAIS committer
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

```ts
import Anthropic from '@anthropic-ai/sdk';

// Par défaut, le SDK lit ANTHROPIC_API_KEY dans l'environnement.
const client = new Anthropic();
```

### 2.2 Messages API — l'appel de base

Tout passe par un seul endpoint : `client.messages.create`. Trois paramètres sont obligatoires : `model`, `max_tokens`, `messages`.

```ts
const message = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 16000,
  system: 'Assistant famille TribuZen. Réponds en français, concis.',
  messages: [
    { role: 'user', content: 'Explique le pattern Strategy en TypeScript.' },
  ],
});

// La réponse est un tableau de blocs — filtrer par type avant d'accéder à .text
for (const block of message.content) {
  if (block.type === 'text') {
    console.log(block.text);
  }
}
```

Points structurels de Claude :

- **`system` est un paramètre à part** (pas un message de rôle `system` dans `messages`).
- **`messages` alterne `user` / `assistant`.** Le premier message doit être `user`. L'API est **stateless** : on renvoie tout l'historique à chaque appel.
- **`content` est une liste de blocs** (`text`, `tool_use`, `thinking`, …), pas une chaîne. Il faut narrower le `type`.

### 2.3 Conversation multi-turn (stateless)

L'API ne mémorise rien : on accumule l'historique côté application et on le renvoie intégralement.

```ts
const messages: Anthropic.MessageParam[] = [];

async function chat(userMessage: string): Promise<string> {
  messages.push({ role: 'user', content: userMessage });

  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 16000,
    system: 'Assistant famille TribuZen.',
    messages,
  });

  const text = res.content.find((b) => b.type === 'text')?.text ?? '';
  messages.push({ role: 'assistant', content: text });
  return text;
}

await chat('Propose une activité nature.');
await chat('Et si il pleut ?'); // le 2ᵉ appel a le contexte du 1ᵉʳ
```

### 2.4 Streaming

Pour l'UI TribuZen (affichage au fil de l'eau), on utilise `messages.stream`. On itère sur les événements ; le texte arrive dans des `content_block_delta` de type `text_delta`.

```ts
const stream = client.messages.stream({
  model: 'claude-opus-4-8',
  max_tokens: 16000,
  messages: [{ role: 'user', content: 'Écris un court poème sur la famille.' }],
});

for await (const event of stream) {
  if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
    process.stdout.write(event.delta.text);
  }
}

// Après le stream, on récupère le message complet (usage, stop_reason, etc.)
const final = await stream.finalMessage();
console.log('\nTokens sortie :', final.usage.output_tokens);
```

> **Analogie :** sans streaming, tu attends que tout l'e-mail soit écrit avant de le recevoir. Avec streaming, c'est un chat en direct — chaque mot s'affiche dès qu'il est généré.

> **Règle `max_tokens` :** défaut ~16000 en non-streaming (sous le timeout HTTP du SDK), ~64000 en streaming. Au-delà de ~16K de sortie, il **faut** streamer, sinon la requête risque un timeout. Opus 4.8 accepte jusqu'à 128K de sortie (streaming obligatoire).

### 2.5 Adaptive thinking et effort

Sur les modèles 4.x (Opus 4.8, Sonnet 4.6), on n'utilise plus un budget de tokens fixe : on active le **raisonnement adaptatif**, et Claude décide seul quand/combien réfléchir.

```ts
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 16000,
  thinking: { type: 'adaptive' },       // recommandé sur 4.x
  output_config: { effort: 'high' },    // low | medium | high | xhigh | max
  messages: [{ role: 'user', content: 'Planifie un week-end multi-activités.' }],
});
```

> **À retenir :** sur Opus 4.8, `thinking: { type: 'enabled', budget_tokens: N }` renvoie **400** (paramètre supprimé), tout comme `temperature` / `top_p` / `top_k`. Utilise `thinking: { type: 'adaptive' }` et pilote la profondeur via `output_config.effort`. `effort` par défaut = `high`.

### 2.6 Tool use — donner des outils à Claude

Claude ne peut pas lire ta base ou appeler une API tout seul. Mais il peut **demander** d'exécuter un outil que tu déclares. Le cycle :

```
Utilisateur → "Quelles activités nature ce week-end ?"
Claude      → stop_reason: "tool_use" + bloc tool_use { name: "search_activities", input: {...} }
Ton code    → exécute search_activities(input) → résultat
Tu renvoies → un bloc tool_result (role: user)
Claude      → rédige la réponse finale (stop_reason: "end_turn")
```

**Définir un outil** (schéma JSON dans `input_schema`) :

```ts
const tools: Anthropic.Tool[] = [
  {
    name: 'search_activities',
    description: 'Recherche des activités familles dans le catalogue TribuZen',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Terme de recherche' },
        maxKm: { type: 'number', description: 'Distance max en km' },
        indoor: { type: 'boolean', description: 'Activité intérieure si pluie' },
      },
      required: ['query'],
    },
  },
];
```

**La boucle d'exécution** (manuelle — contrôle fin, logging, human-in-the-loop) :

```ts
async function runWithTools(userMessage: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: userMessage },
  ];

  while (true) {
    const res = await client.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 16000,
      tools,
      messages,
    });

    // Claude a fini de parler → réponse finale
    if (res.stop_reason === 'end_turn') {
      return res.content.find((b) => b.type === 'text')?.text ?? '';
    }

    // Claude demande un ou plusieurs outils
    const toolUses = res.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
    );

    // 1. On rejoue le tour assistant TEL QUEL (blocs tool_use inclus)
    messages.push({ role: 'assistant', content: res.content });

    // 2. On exécute chaque outil et on renvoie un tool_result par tool_use
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const tu of toolUses) {
      const data = await executeTool(tu.name, tu.input); // ton implémentation
      results.push({
        type: 'tool_result',
        tool_use_id: tu.id,          // DOIT matcher l'id du bloc tool_use
        content: JSON.stringify(data),
      });
    }
    messages.push({ role: 'user', content: results });
    // La boucle repart : Claude intègre les résultats
  }
}
```

> **Invariant clé :** chaque bloc `tool_use` de la réponse doit recevoir **exactement un** bloc `tool_result` avec le bon `tool_use_id`. Sinon l'appel suivant renvoie 400. En cas d'échec de l'outil, ajoute `is_error: true` dans le `tool_result`.

> **Alternative :** le SDK propose un *tool runner* (beta) qui gère la boucle automatiquement (`client.beta.messages.toolRunner` + `betaZodTool`). On code la boucle manuelle ici pour comprendre le mécanisme — indispensable avant le module 06 (agents).

### 2.7 Prompt caching — payer une fois le contexte stable

Le catalogue TribuZen ou un long system prompt sont réenvoyés à chaque requête. Le **prompt caching** met ce préfixe en cache : ~0,1× le prix en lecture au lieu du plein tarif.

```ts
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 16000,
  system: [
    {
      type: 'text',
      text: LONG_SYSTEM_PROMPT,          // gros préfixe stable
      cache_control: { type: 'ephemeral' }, // TTL 5 min par défaut ('1h' possible)
    },
  ],
  messages: [{ role: 'user', content: 'Résume les activités du jour.' }],
});

// Vérifier que le cache est bien lu
console.log(res.usage.cache_creation_input_tokens); // écrit dans le cache (~1,25×)
console.log(res.usage.cache_read_input_tokens);     // servi du cache (~0,1×)
```

**Invariant du caching :** c'est un **match de préfixe**. Le moindre octet qui change avant le point de cache invalide tout ce qui suit. Ne mets jamais de date/UUID/timestamp dans le préfixe stable. Si `cache_read_input_tokens` reste à 0 sur des requêtes au préfixe identique, un invalidateur silencieux est à l'œuvre. Préfixe minimum cacheable sur Opus 4.8 : ~4096 tokens.

### 2.8 Tokens, coûts, et choix du modèle

Prix officiels (par million de tokens), **vérifiés** via le skill `claude-api` :

| Modèle | ID | Contexte | Sortie max | Input $/M | Output $/M |
|--------|----|----------|-----------|-----------|-----------|
| Claude Opus 4.8 (défaut) | `claude-opus-4-8` | 1M | 128K | $5.00 | $25.00 |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | 1M | 64K | $3.00 | $15.00 |
| Claude Haiku 4.5 | `claude-haiku-4-5` | 200K | 64K | $1.00 | $5.00 |

Calcul du coût d'un appel :

```ts
function costUsd(
  inputTokens: number,
  outputTokens: number,
  inPerM: number,
  outPerM: number,
): number {
  return (inputTokens / 1_000_000) * inPerM
       + (outputTokens / 1_000_000) * outPerM;
}

// 1000 input + 500 output sur Opus 4.8
const c = costUsd(1000, 500, 5.0, 25.0); // 0.005 + 0.0125 = $0.0175
```

Pour estimer **avant** l'appel, `client.messages.countTokens({ model, messages, system })` renvoie `input_tokens` (compteur spécifique à Claude — n'utilise **pas** `tiktoken`, c'est le tokenizer d'OpenAI).

Stratégies : bon modèle par tâche (Haiku pour le simple, Sonnet pour le volume, Opus pour le complexe), system prompt concis, `max_tokens` réaliste, et prompt caching sur le contexte répété.

### 2.9 Erreurs et retries

Le SDK **réessaie automatiquement** les 429 et 5xx avec backoff exponentiel (`max_retries` = 2 par défaut). On utilise les **classes d'exceptions typées** — jamais du matching de chaîne.

```ts
import Anthropic from '@anthropic-ai/sdk';

try {
  const res = await client.messages.create({ /* ... */ });
} catch (err) {
  if (err instanceof Anthropic.AuthenticationError) {
    // 401 — clé invalide, NE PAS réessayer
  } else if (err instanceof Anthropic.RateLimitError) {
    // 429 — le SDK a déjà retenté ; ici on log/alerte
  } else if (err instanceof Anthropic.APIError) {
    console.error(`Erreur API ${err.status}: ${err.message}`);
  } else {
    throw err;
  }
}
```

Toutes les exceptions héritent de `Anthropic.APIError` (propriété `status`). Ordre des `instanceof` : du plus spécifique au plus général. Ne retente jamais un `AuthenticationError` (401) ni un `BadRequestError` (400) — ils échoueront toujours.

---

## 3. Worked examples

### Exemple 1 — Endpoint TribuZen streamé avec tool use (résolution du cas concret)

On complète l'endpoint `/api/assistant` : Claude peut interroger le catalogue via `search_activities`, puis streamer la réponse rédigée.

```ts
// api/assistant.ts — version complète
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

const tools: Anthropic.Tool[] = [
  {
    name: 'search_activities',
    description: 'Recherche des activités familles dans le catalogue TribuZen',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Terme de recherche' },
        indoor: { type: 'boolean', description: 'Activité intérieure' },
      },
      required: ['query'],
    },
  },
];

// Stub — en vrai, requête Prisma sur la base TribuZen
async function searchActivities(input: { query: string; indoor?: boolean }) {
  return [
    { id: 'a1', name: 'Sentier des cascades', indoor: false, km: 12 },
    { id: 'a2', name: 'Musée des sciences', indoor: true, km: 5 },
  ].filter((a) => input.indoor === undefined || a.indoor === input.indoor);
}

/**
 * onToken : callback appelé pour chaque fragment de texte (ex: push SSE vers le front).
 */
export async function askAssistant(
  question: string,
  onToken: (chunk: string) => void,
): Promise<void> {
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: question },
  ];

  while (true) {
    // On STREAME chaque tour — le texte final part vers le front au fil de l'eau
    const stream = client.messages.stream({
      model: 'claude-opus-4-8',
      max_tokens: 16000,
      system: 'Assistant famille TribuZen. Réponds en français, concis.',
      tools,
      messages,
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        onToken(event.delta.text); // stream vers l'UI
      }
    }

    const res = await stream.finalMessage();

    // Réponse finale rédigée → on a déjà tout streamé, on sort
    if (res.stop_reason === 'end_turn') return;

    // Sinon : Claude demande un outil
    const toolUses = res.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
    );
    messages.push({ role: 'assistant', content: res.content });

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const tu of toolUses) {
      try {
        const data = await searchActivities(tu.input as { query: string; indoor?: boolean });
        results.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify(data),
        });
      } catch (e) {
        results.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: 'Recherche indisponible.',
          is_error: true, // signale l'échec à Claude, qui s'adapte
        });
      }
    }
    messages.push({ role: 'user', content: results });
    // La boucle repart : Claude intègre les résultats et rédige (stop_reason: end_turn)
  }
}
```

**Ce que fait ce code, pas à pas :**
1. Premier tour streamé : Claude décide qu'il lui faut le catalogue → `stop_reason: 'tool_use'`.
2. On exécute `searchActivities`, on renvoie un `tool_result` par `tool_use` (même `tool_use_id`).
3. Deuxième tour streamé : Claude rédige la réponse à partir des résultats → `stop_reason: 'end_turn'` → chaque token est déjà parti vers le front via `onToken`.

### Exemple 2 — Estimer le coût avant d'appeler

```ts
async function estimate(question: string): Promise<number> {
  const count = await client.messages.countTokens({
    model: 'claude-opus-4-8',
    system: 'Assistant famille TribuZen.',
    messages: [{ role: 'user', content: question }],
  });

  // On suppose ~400 tokens de sortie ; prix Opus 4.8 : $5 in / $25 out par M
  const inputUsd = (count.input_tokens / 1_000_000) * 5.0;
  const outputUsd = (400 / 1_000_000) * 25.0;
  return inputUsd + outputUsd;
}
```

`countTokens` utilise le tokenizer réel de Claude — un `tiktoken` local sous-estimerait de 15–20 %.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Lire `res.text` au lieu de `res.content`

```ts
// ❌ 'text' n'existe pas sur une réponse Anthropic
return res.text;

// ✅ content est un tableau de blocs — filtrer par type
return res.content.find((b) => b.type === 'text')?.text ?? '';
```

Le premier bloc n'est pas toujours du texte (un bloc `thinking` ou `tool_use` peut précéder). Toujours narrower `b.type === 'text'`.

### PIÈGE #2 — Oublier `model` ou `max_tokens`

Les deux sont **obligatoires**. Sans eux : `400 invalid_request_error`. Et un `max_tokens` trop bas tronque la sortie en plein milieu (`stop_reason: 'max_tokens'`) — augmente-le ou streame.

### PIÈGE #3 — `tool_result` manquant ou mal apparié

Après un `stop_reason: 'tool_use'`, chaque bloc `tool_use` doit recevoir **un** `tool_result` avec le bon `tool_use_id`, et il faut d'abord rejouer le tour assistant (`content: res.content`). Oublier l'un ou l'autre → 400 au tour suivant.

### PIÈGE #4 — `budget_tokens` sur un modèle 4.x

```ts
// ❌ Supprimé sur Opus 4.8 / Sonnet 4.6 → 400
thinking: { type: 'enabled', budget_tokens: 8000 }

// ✅ Raisonnement adaptatif + effort
thinking: { type: 'adaptive' }
```

Même chose pour `temperature` / `top_p` / `top_k` : supprimés sur Opus 4.8, ils renvoient 400. On pilote le comportement par le prompt et `effort`.

### PIÈGE #5 — Cache jamais lu (invalidateur silencieux)

Si `cache_read_input_tokens` reste à 0 malgré un préfixe « identique », c'est qu'un octet change avant le point de cache : `new Date().toISOString()` ou un UUID dans le system prompt, un `JSON.stringify` non trié, un jeu d'outils qui varie. Le caching est un **match de préfixe exact** — garde le préfixe figé, mets le volatil après.

### PIÈGE #6 — Utiliser `tiktoken` pour compter les tokens Claude

`tiktoken` est le tokenizer d'OpenAI ; il sous-estime les tokens Claude. Utilise `client.messages.countTokens`.

---

## 5. Ancrage TribuZen

L'API Claude est le moteur du volet « assistant famille » de TribuZen.

**`/api/assistant`** (Exemple 1) — endpoint back-office qui streame la réponse de Claude vers le front. Tool use `search_activities` pour ancrer les suggestions sur le vrai catalogue. C'est la première brique IA du produit ; MCP (module 05) remplacera plus tard l'outil ad hoc par un serveur d'outils standardisé, et l'agent de suggestion de sorties (module 06) orchestrera plusieurs de ces appels.

**Prompt caching** — le catalogue d'activités et le system prompt (persona + règles familles) forment un préfixe stable réenvoyé à chaque question : on le met en `cache_control: ephemeral` pour diviser le coût par ~10 sur la partie répétée.

**Coûts** — le back-office affiche le coût estimé par requête (`countTokens` + table de prix) pour piloter le budget IA de TribuZen.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      assistant/
        assistant.service.ts   ← Exemple 1 (Messages API + streaming + tool use)
        activities.tool.ts      ← définition de search_activities (input_schema)
        pricing.ts              ← countTokens + estimation de coût
```

---

## 6. Points clés

1. Tout passe par `client.messages.create` (ou `.stream`) ; `model`, `max_tokens`, `messages` sont obligatoires.
2. La réponse est `res.content` — un tableau de blocs à filtrer par `type === 'text'`, jamais `res.text`.
3. `system` est un paramètre à part ; l'API est stateless, on renvoie tout l'historique à chaque appel.
4. Streaming : `messages.stream`, événements `content_block_delta` / `text_delta`, puis `stream.finalMessage()`.
5. Tool use : `input_schema` pour définir l'outil, boucler tant que `stop_reason === 'tool_use'`, un `tool_result` par `tool_use` avec le bon `tool_use_id`.
6. Modèles 4.x : `thinking: { type: 'adaptive' }` + `output_config.effort` ; `budget_tokens` / `temperature` / `top_p` / `top_k` sont supprimés (400).
7. Prompt caching : `cache_control: { type: 'ephemeral' }`, vérifier `usage.cache_read_input_tokens` ; c'est un match de préfixe exact.
8. Prix (par M tokens) : Opus 4.8 $5/$25, Sonnet 4.6 $3/$15, Haiku 4.5 $1/$5 ; compter avec `countTokens`, pas `tiktoken`.
9. Erreurs : exceptions typées (`Anthropic.RateLimitError`, `AuthenticationError`, `APIError`) ; le SDK retente 429/5xx automatiquement.
10. OpenAI diffère surtout par la forme (voir §4/table §comparaison), pas par les concepts — adapter du code d'un SDK à l'autre demande plus qu'un renommage.

### Comparaison brève Claude vs OpenAI (forme)

| Aspect | Claude (Anthropic) | GPT (OpenAI) |
|--------|--------------------|--------------|
| System prompt | paramètre `system` séparé | message `role: 'system'` |
| Lecture réponse | `message.content[0].text` (blocs) | `choices[0].message.content` |
| Streaming | `client.messages.stream()` | `stream: true` dans les params |
| Delta de texte | `content_block_delta` → `delta.text` | `choices[].delta.content` |
| Schéma d'outil | `input_schema` | `function: { parameters }` |
| Fin sur outil | `stop_reason: 'tool_use'` | `finish_reason: 'tool_calls'` |
| Résultat d'outil | bloc `tool_result` (role user) | message `role: 'tool'` |

---

## 7. Seeds Anki

```
Quels sont les 3 paramètres obligatoires de client.messages.create ?|model, max_tokens et messages. Sans model ou max_tokens, l'API renvoie 400 invalid_request_error.
Comment lit-on le texte d'une réponse Claude en TypeScript ?|Via res.content, un tableau de blocs — on filtre par b.type === 'text' puis on lit .text. Pas res.text (n'existe pas), car un bloc thinking ou tool_use peut précéder.
Comment streamer une réponse Claude et récupérer le message final ?|client.messages.stream(...) ; on itère sur les événements et on lit event.delta.text sur les content_block_delta de type text_delta ; puis await stream.finalMessage() pour usage/stop_reason.
Quel est le cycle du tool use avec Claude ?|Claude renvoie stop_reason 'tool_use' + bloc tool_use ; on rejoue le tour assistant (content = res.content), on exécute l'outil, on renvoie un bloc tool_result par tool_use avec le bon tool_use_id ; la boucle repart jusqu'à stop_reason 'end_turn'.
Pourquoi budget_tokens échoue-t-il sur Opus 4.8 ?|Il est supprimé sur les modèles 4.x (renvoie 400), comme temperature/top_p/top_k. On utilise thinking { type: 'adaptive' } et output_config.effort (low..max) pour piloter le raisonnement.
Comment vérifier qu'un prompt cache est réellement utilisé ?|Lire res.usage.cache_read_input_tokens : s'il reste à 0 sur des requêtes au préfixe identique, un invalidateur silencieux (date, UUID, JSON non trié) casse le match de préfixe exact.
Quel est le prix d'Opus 4.8 et pourquoi ne pas utiliser tiktoken ?|Opus 4.8 = $5/M input et $25/M output (contexte 1M). Pour compter, utiliser client.messages.countTokens (tokenizer Claude) ; tiktoken est celui d'OpenAI et sous-estime de 15-20 %.
Quelle exception ne faut-il jamais réessayer et laquelle le SDK gère seul ?|Ne pas réessayer AuthenticationError (401) ni BadRequestError (400). Le SDK retente automatiquement RateLimitError (429) et les 5xx avec backoff (max_retries=2 par défaut).
```

---

## Pont vers le lab

> Lab associé : `labs/lab-04-api-claude/README.md`. Écrire un vrai appel à la Messages API de Claude en TypeScript avec streaming + tool use — vrai SDK `@anthropic-ai/sdk`, corrigé commenté intégral, grille + coach + variante J+30.
