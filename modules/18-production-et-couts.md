---
titre: Mettre un LLM en production — coûts, latence et fiabilité
cours: 18-ia
notions: ["routing par modèle (Haiku/Sonnet/Opus)", "prompt caching (cache_control ephemeral, write 1.25x / read 0.1x)", "Message Batches API (remise 50%)", "streaming et latence (TTFT)", "rate limits (429, retry-after)", "retries et fallback (typed exceptions)", "cache applicatif (clé exacte vs sémantique)", "budget et quotas", "monitoring des coûts (usage par requête)", "sécurité des clés et secrets"]
outcomes:
  - sait router chaque tâche vers le bon modèle (Haiku/Sonnet/Opus) selon complexité et volume
  - sait réduire le coût input avec le prompt caching et vérifier les hits via usage
  - sait basculer les traitements non temps réel sur la Message Batches API à moitié prix
  - sait piloter la latence (streaming, TTFT, choix de modèle) et gérer 429/retries/fallback
  - sait mesurer le coût par requête, poser un budget/quota et sécuriser les clés API
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings, 12-llms-locaux-ollama, 13-rag-fondamental, 14-rag-avance, 15-chatbot-rag-projet, 16-evaluation-et-observabilite-llm, 17-securite-et-ethique]
next: 19-agentic-frameworks
libs: ["@anthropic-ai/sdk"]
tribuzen: back-office TribuZen — optimisation du coût et de la latence de l'assistant Claude (routing par modèle, caching, budget)
last-reviewed: 2026-07
---

# Mettre un LLM en production — coûts, latence et fiabilité

> **Outcomes — tu sauras FAIRE :** router chaque tâche vers le bon modèle, réduire le coût input avec le prompt caching, basculer le non-temps-réel sur les Message Batches à moitié prix, piloter la latence (streaming/TTFT), gérer les rate limits (429/retries/fallback), et mesurer/plafonner le budget tout en sécurisant les clés.
> **Difficulté :** :star::star::star::star:
>
> **Portée :** ce module traite la **mise en prod côté coût, latence et fiabilité** d'un LLM. L'**observabilité générale** (traces, dashboards, éval en ligne) est le **module 16** ; le **déploiement CI/CD** (pipelines, secrets manager) est le **cours 15**. Ici on se concentre sur ce qui touche directement la facture Claude et la robustesse de l'appel.
>
> **Faits vérifiés** contre les docs Anthropic (prompt caching, Message Batches, rate limits) et le skill `claude-api` (IDs de modèles et prix). Modèle par défaut : **Claude Opus 4.8** (`claude-opus-4-8`).

## 1. Cas concret d'abord

L'assistant famille de TribuZen a été lancé (module 04). Trois semaines plus tard, la **facture Claude explose** : plusieurs centaines de dollars pour un trafic modeste. Le back-office `/api/assistant` fait tout passer par Opus 4.8, réenvoie le catalogue complet à chaque question, et rejoue chaque nuit un « digest famille » de 5 000 requêtes en synchrone.

Voici le service actuel — fonctionnel mais ruineux :

```ts
// api/assistant.ts — AVANT (fonctionne, mais la facture explose)
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();
const CATALOG = loadCatalog(); // ~6000 tokens, réenvoyé à CHAQUE appel

export async function askAssistant(question: string): Promise<string> {
  const res = await client.messages.create({
    model: 'claude-opus-4-8',          // Opus pour TOUT, même « bonjour »
    max_tokens: 16000,
    system: `Assistant famille TribuZen.\n\nCatalogue:\n${CATALOG}`, // jamais caché
    messages: [{ role: 'user', content: question }],
  });
  return res.content.find((b) => b.type === 'text')?.text ?? '';
}
```

**Trois problèmes concrets à résoudre dans ce module :**

1. **Mauvais modèle par tâche.** Classer une intention ou dire bonjour ne demande pas Opus 4.8 ($5/$25 par M). Haiku 4.5 ($1/$5) fait ça 5× moins cher. → **routing par modèle** (§2.2).
2. **Contexte stable repayé plein tarif.** Le catalogue (~6000 tokens) est réenvoyé à chaque requête et facturé plein pot. Le **prompt caching** le sert à ~0,1× (§2.3).
3. **Batch nocturne en synchrone.** Les 5 000 digests ne sont pas urgents : la **Message Batches API** les traite à **-50 %** (§2.4).

À la fin, le même service coûtera une fraction du prix, restera rapide pour l'utilisateur, tiendra sous un budget mensuel, et échouera proprement quand l'API est saturée.

---

## 2. Théorie complète, concise

### 2.1 D'où vient la facture

Tu paies **des tokens**, séparément en entrée et en sortie, au prix du modèle choisi. Prix officiels (par million de tokens), **vérifiés** via le skill `claude-api` :

| Modèle | ID | Contexte | Sortie max | Input $/M | Output $/M |
|--------|----|----------|-----------|-----------|-----------|
| Claude Opus 4.8 (défaut) | `claude-opus-4-8` | 1M | 128K | $5.00 | $25.00 |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | 1M | 64K | $3.00 | $15.00 |
| Claude Haiku 4.5 | `claude-haiku-4-5` | 200K | 64K | $1.00 | $5.00 |

Le coût d'un appel :

```ts
function costUsd(inputTokens: number, outputTokens: number, inPerM: number, outPerM: number): number {
  return (inputTokens / 1_000_000) * inPerM + (outputTokens / 1_000_000) * outPerM;
}
// 6000 in + 400 out sur Opus 4.8 : 0.030 + 0.010 = $0.040 par requête
// Le même appel sur Haiku 4.5   : 0.006 + 0.002 = $0.008 (5× moins cher)
```

**La sortie coûte 5× l'entrée** (sur les trois modèles, le ratio output/input est de 5). Donc : un `max_tokens` réaliste et un prompt qui demande de la concision réduisent la facture bien plus que tu ne le crois. Pour **compter** les tokens avant l'appel, `client.messages.countTokens(...)` (tokenizer réel de Claude — pas `tiktoken`, module 04).

Cinq leviers, du plus rentable au moins rentable : **(1)** bon modèle par tâche, **(2)** prompt caching sur le contexte répété, **(3)** batch pour le non-urgent, **(4)** prompt concis + `max_tokens` juste, **(5)** cache applicatif sur les requêtes redondantes.

### 2.2 Routing par modèle — le plus gros levier

N'utilise pas le modèle le plus cher par défaut. **Route chaque tâche vers le plus petit modèle qui la réussit :**

- **Haiku 4.5** — classification, extraction simple, salutations, garde-fous rapides. Le moins cher, le plus rapide.
- **Sonnet 4.6** — volume, résumés, rédaction courante, RAG standard. Bon rapport qualité/prix.
- **Opus 4.8** — raisonnement complexe, planification multi-étapes, agents (module 06).

```ts
type Task = 'classify' | 'summarize' | 'chat' | 'plan';

function modelForTask(task: Task): string {
  switch (task) {
    case 'classify':  return 'claude-haiku-4-5';   // simple, à fort volume
    case 'summarize': return 'claude-sonnet-4-6';   // volume, qualité correcte
    case 'chat':      return 'claude-sonnet-4-6';   // conversation courante
    case 'plan':      return 'claude-opus-4-8';      // raisonnement complexe
  }
}
```

> **Pattern « triage » :** un premier appel Haiku classe l'intention, puis on route vers le bon modèle. Le petit surcoût du triage est négligeable devant l'économie de ne pas envoyer chaque « bonjour » à Opus.

### 2.3 Prompt caching — payer une fois le contexte stable

Un préfixe stable (long system prompt, catalogue, documents RAG) réenvoyé à chaque requête est du gaspillage. Le **prompt caching** le met en cache : la **lecture** coûte ~**0,1×** le prix input, l'**écriture** ~**1,25×** (TTL 5 min) ou ~**2×** (TTL 1h).

```ts
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 16000,
  system: [
    {
      type: 'text',
      text: CATALOG,                          // gros préfixe stable
      cache_control: { type: 'ephemeral' },   // TTL 5 min par défaut ('1h' possible)
    },
  ],
  messages: [{ role: 'user', content: 'Suggère une sortie nature ce week-end.' }],
});

console.log(res.usage.cache_creation_input_tokens); // écrit dans le cache (~1,25×)
console.log(res.usage.cache_read_input_tokens);     // servi du cache (~0,1×)
console.log(res.usage.input_tokens);                // non caché (plein tarif)
```

**Trois invariants à retenir :**

1. **C'est un match de préfixe exact.** Le moindre octet qui change avant le point de cache invalide tout ce qui suit. Ordre de rendu : `tools` → `system` → `messages`. Garde le stable devant, le volatil derrière (module 04, §2.7).
2. **Préfixe minimum cacheable ≈ 4096 tokens sur Opus 4.8** (2048 sur Sonnet 4.6). En dessous, le cache **ne s'écrit pas silencieusement** — `cache_creation_input_tokens` reste à 0, sans erreur.
3. **Vérifie toujours `cache_read_input_tokens`.** S'il reste à 0 sur des requêtes au préfixe identique, un invalidateur silencieux est à l'œuvre (date, UUID, JSON non trié).

**Rentabilité :** en TTL 5 min, deux requêtes suffisent à rentabiliser l'écriture (1,25× + 0,1× < 2×). En TTL 1h, il en faut ~trois (l'écriture coûte 2×), mais le cache survit aux trous de trafic.

### 2.4 Message Batches API — moitié prix pour le non-urgent

Tout ce qui n'a pas besoin d'une réponse **immédiate** (digests nocturnes, pré-calcul de suggestions, enrichissement de catalogue, évaluations offline) passe par la **Message Batches API** : mêmes fonctionnalités, **-50 % sur tous les tokens**, en asynchrone.

Faits (docs Anthropic) : jusqu'à **100 000 requêtes** ou **256 Mo** par batch ; la plupart terminent en < 1 h (max 24 h) ; résultats disponibles 29 jours.

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

// 1. Créer le batch — un custom_id par requête pour recoller les résultats
const batch = await client.messages.batches.create({
  requests: familles.map((f) => ({
    custom_id: `digest-${f.id}`,
    params: {
      model: 'claude-haiku-4-5',
      max_tokens: 400,
      messages: [{ role: 'user', content: `Résume la semaine de la famille ${f.id}.` }],
    },
  })),
});

// 2. Poller jusqu'à la fin
let done = await client.messages.batches.retrieve(batch.id);
while (done.processing_status !== 'ended') {
  await new Promise((r) => setTimeout(r, 60_000));
  done = await client.messages.batches.retrieve(batch.id);
}

// 3. Récupérer les résultats (streaming, un par custom_id)
for await (const r of await client.messages.batches.results(batch.id)) {
  if (r.result.type === 'succeeded') {
    const text = r.result.message.content.find((b) => b.type === 'text')?.text ?? '';
    saveDigest(r.custom_id, text);
  }
}
```

> **Batch = à moitié prix, mais pas temps réel.** Ne l'utilise **jamais** pour répondre à un utilisateur qui attend. Le batch, c'est pour le travail de fond.

### 2.5 Latence et streaming

Le coût n'est pas le seul enjeu prod : la **latence perçue** l'est autant. Décomposition d'un appel LLM :

- **TTFT** (Time To First Token) — temps avant le premier token. C'est ce que l'utilisateur ressent comme « ça rame ».
- **Génération** — proportionnelle au nombre de tokens de sortie.
- **Réseau** — négligeable en comparaison.

Trois leviers, sans changer la qualité :

1. **Streamer** (`messages.stream`, module 04). Le TTFT réel ne change pas, mais l'utilisateur voit le texte arriver au fil de l'eau → latence **perçue** divisée. Obligatoire dès `max_tokens` élevé (au-delà de ~16K, sinon timeout HTTP du SDK).
2. **Modèle plus petit.** Haiku génère plus vite que Opus. Pour une tâche simple, c'est 2–5× plus rapide *et* moins cher.
3. **Sortie plus courte.** Un `max_tokens` juste et un prompt « réponds en 2 phrases » réduisent le temps de génération.

### 2.6 Rate limits, retries et fallback

En prod tu **vas** heurter les limites de débit. L'API renvoie alors un **`429 rate_limit_error`** avec un en-tête **`retry-after`** (secondes à attendre). Les limites sont par organisation, exprimées en requêtes/minute et tokens/minute (input et output séparés), selon ton palier.

**Le SDK réessaie déjà** automatiquement les 429 et 5xx avec backoff exponentiel (`max_retries` = 2 par défaut). On s'appuie sur les **exceptions typées** — jamais du matching de chaîne :

```ts
import Anthropic from '@anthropic-ai/sdk';

try {
  const res = await client.messages.create({ /* ... */ });
} catch (err) {
  if (err instanceof Anthropic.RateLimitError) {
    // 429 — le SDK a déjà retenté ; ici on log/alerte ou on bascule en fallback
  } else if (err instanceof Anthropic.AuthenticationError) {
    // 401 — clé invalide, NE PAS réessayer
  } else if (err instanceof Anthropic.APIError) {
    console.error(`Erreur API ${err.status}: ${err.message}`);
  } else {
    throw err;
  }
}
```

Pour la **résilience**, on chaîne une cascade de **fallback** : modèle principal saturé → modèle secondaire (ou Sonnet → Haiku), et en dernier recours un message dégradé.

```ts
const CASCADE = ['claude-opus-4-8', 'claude-sonnet-4-6', 'claude-haiku-4-5'];

async function chatWithFallback(question: string): Promise<string> {
  for (const model of CASCADE) {
    try {
      const res = await client.messages.create({
        model, max_tokens: 1024,
        messages: [{ role: 'user', content: question }],
      });
      return res.content.find((b) => b.type === 'text')?.text ?? '';
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw err; // inutile de cascader
      // 429 / 5xx / overloaded → on tente le modèle suivant
    }
  }
  return 'Assistant temporairement indisponible, réessaie dans un instant.';
}
```

> **Ne retente jamais** un `AuthenticationError` (401) ni un `BadRequestError` (400) : ils échoueront toujours. Cascade uniquement sur les erreurs **transitoires** (429, 5xx, overloaded 529).

### 2.7 Cache applicatif — au-delà du prompt caching

Le prompt caching (§2.3) réduit le coût **input** d'un appel. Le **cache applicatif** évite l'appel **tout entier** quand la même question revient.

- **Cache par clé exacte** — normalise la question (minuscules, espaces) et sers la réponse mémorisée. Simple, zéro faux positif, mais rate les reformulations.
- **Cache sémantique** — compare le **sens** via embeddings (module 11) : « Comment installer Node ? » et « installer node js » tombent sur la même entrée. Plus puissant, mais un seuil trop bas sert une mauvaise réponse. À réserver aux questions à réponse stable (FAQ, doc), jamais aux réponses personnalisées à une famille.

```ts
const exact = new Map<string, string>();
function normalize(q: string): string { return q.trim().toLowerCase().replace(/\s+/g, ' '); }

async function cachedAsk(question: string): Promise<string> {
  const key = normalize(question);
  const hit = exact.get(key);
  if (hit) return hit;                 // 0 token, 0 $, réponse instantanée
  const answer = await askAssistant(question);
  exact.set(key, answer);
  return answer;
}
```

### 2.8 Budget, quotas et monitoring des coûts

Tu ne pilotes que ce que tu mesures. À **chaque** appel, `res.usage` te donne les tokens réellement consommés (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`) : convertis-les en dollars et **accumule**.

```ts
const PRICING: Record<string, { in: number; out: number }> = {
  'claude-opus-4-8':   { in: 5,  out: 25 },
  'claude-sonnet-4-6': { in: 3,  out: 15 },
  'claude-haiku-4-5':  { in: 1,  out: 5 },
};

let spentTodayUsd = 0;
const DAILY_BUDGET_USD = 10;

function recordCost(model: string, usage: Anthropic.Usage): number {
  const p = PRICING[model];
  const cost = (usage.input_tokens / 1e6) * p.in + (usage.output_tokens / 1e6) * p.out;
  spentTodayUsd += cost;
  return cost;
}

// Garde-fou de budget : refuser avant de dépenser
function assertBudget(): void {
  if (spentTodayUsd >= DAILY_BUDGET_USD) {
    throw new Error(`Budget quotidien atteint ($${DAILY_BUDGET_USD}). Requêtes suspendues.`);
  }
}
```

**Quota vs budget :** le **quota** est une limite technique (requêtes/tokens par minute imposée par l'API — le 429 du §2.6). Le **budget** est une limite *économique* que tu poses toi-même (dollars/jour, par utilisateur ou global). Un garde-fou de budget évite la mauvaise surprise de fin de mois ; une alerte à 80 % te prévient avant le mur.

> **Où s'arrête ce module :** ici on **mesure et plafonne** le coût. Le **dashboard**, les traces distribuées, la latence p95 et l'éval en ligne relèvent de l'**observabilité générale → module 16**. Le branchement de ces métriques dans un pipeline de déploiement → **cours 15 (CI/CD)**.

### 2.9 Sécurité des clés et secrets

Une clé API Claude, c'est un moyen de paiement. Elle **ne doit jamais** apparaître dans le code, un commit, un log ou le front.

- **Variable d'environnement uniquement.** Fichier `.env` git-ignoré ; le SDK lit `ANTHROPIC_API_KEY` seul.

```bash
# .env — NE JAMAIS committer (ajouter au .gitignore)
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

- **Appels côté serveur seulement.** Jamais depuis le navigateur : une clé dans le bundle front est publique. Le front parle à *ton* back-office, le back-office parle à Claude.
- **Rotation.** Si une clé fuite (poussée par erreur, loggée), révoque-la et régénère immédiatement — ne te contente pas de la retirer du code.
- **Une clé par environnement** (dev/staging/prod) avec des budgets distincts, pour cloisonner l'impact d'une fuite.

> Le **stockage** industriel des secrets (secrets manager, injection en CI/CD) relève du **cours 15**. Ici : la règle non négociable est *jamais dans le code, jamais dans le front, rotation à la fuite*.

---

## 3. Worked examples

### Exemple 1 — Assistant TribuZen optimisé (résolution du cas concret)

On reconstruit `/api/assistant` : routing par modèle + prompt caching du catalogue + garde-fou de budget + monitoring du coût. C'est la réponse directe aux trois problèmes du §1.

```ts
// api/assistant.ts — APRÈS : routé, caché, budgété
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY (jamais en dur)
const CATALOG = loadCatalog();  // ~6000 tokens, > 4096 → cacheable sur Opus

const PRICING: Record<string, { in: number; out: number }> = {
  'claude-haiku-4-5':  { in: 1, out: 5 },
  'claude-sonnet-4-6': { in: 3, out: 15 },
  'claude-opus-4-8':   { in: 5, out: 25 },
};

let spentTodayUsd = 0;
const DAILY_BUDGET_USD = 10;

// 1) Triage bon marché : Haiku classe l'intention
async function classifyIntent(question: string): Promise<'smalltalk' | 'chat' | 'plan'> {
  const res = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 16, // réponse d'un mot → sortie minuscule
    system: 'Réponds par UN mot : smalltalk, chat ou plan.',
    messages: [{ role: 'user', content: question }],
  });
  recordCost('claude-haiku-4-5', res.usage);
  const label = res.content.find((b) => b.type === 'text')?.text.trim().toLowerCase();
  return (label === 'smalltalk' || label === 'plan') ? label : 'chat';
}

function recordCost(model: string, usage: Anthropic.Usage): number {
  const p = PRICING[model];
  // les tokens lus du cache sont facturés ~0,1× → on les compte à part
  const cachedCost = (usage.cache_read_input_tokens ?? 0) / 1e6 * p.in * 0.1;
  const cost = (usage.input_tokens / 1e6) * p.in
             + (usage.output_tokens / 1e6) * p.out
             + cachedCost;
  spentTodayUsd += cost;
  return cost;
}

export async function askAssistant(question: string): Promise<string> {
  // Garde-fou de budget AVANT toute dépense
  if (spentTodayUsd >= DAILY_BUDGET_USD) {
    return 'Assistant en pause (budget du jour atteint). Réessaie demain.';
  }

  // 2) Routing : petit modèle pour le trivial, gros seulement si nécessaire
  const intent = await classifyIntent(question);
  const model =
    intent === 'smalltalk' ? 'claude-haiku-4-5'
    : intent === 'plan'     ? 'claude-opus-4-8'
    :                         'claude-sonnet-4-6';

  try {
    const res = await client.messages.create({
      model,
      max_tokens: 1024, // réaliste : la sortie coûte 5× l'entrée
      system: [
        {
          type: 'text',
          text: `Assistant famille TribuZen. Réponds en français, concis.\n\nCatalogue:\n${CATALOG}`,
          cache_control: { type: 'ephemeral' }, // 3) catalogue caché → ~0,1× en lecture
        },
      ],
      messages: [{ role: 'user', content: question }],
    });

    const cost = recordCost(model, res.usage);
    console.log(`[assistant] ${model} $${cost.toFixed(5)} cache_read=${res.usage.cache_read_input_tokens}`);
    return res.content.find((b) => b.type === 'text')?.text ?? '';
  } catch (err) {
    // 4) Fiabilité : sur erreur transitoire, on dégrade proprement
    if (err instanceof Anthropic.RateLimitError) {
      return 'Beaucoup de demandes en ce moment, réessaie dans quelques secondes.';
    }
    throw err;
  }
}
```

**Ce que ça change, mesuré :**
1. Un « bonjour » part sur Haiku (triage + réponse) au lieu d'Opus → ~5× moins cher.
2. Le catalogue est servi du cache dès la 2ᵉ requête : `cache_read_input_tokens` > 0, coût input divisé par ~10 sur la partie stable.
3. Le budget quotidien coupe net avant de dépasser $10, et chaque appel logue son coût réel.

### Exemple 2 — Digest nocturne en batch à -50 %

Les 5 000 digests famille du §1 n'ont pas besoin d'être temps réel. On les passe en batch, sur Haiku, la nuit.

```ts
// jobs/nightly-digest.ts — travail de fond, moitié prix
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

export async function runNightlyDigests(familles: { id: string; events: string }[]) {
  const batch = await client.messages.batches.create({
    requests: familles.map((f) => ({
      custom_id: `digest-${f.id}`,
      params: {
        model: 'claude-haiku-4-5',           // simple + volume → Haiku
        max_tokens: 300,                      // digest court
        messages: [{ role: 'user', content: `Résume en 3 lignes: ${f.events}` }],
      },
    })),
  });

  // Poll (la plupart des batches < 1h ; max 24h)
  let b = await client.messages.batches.retrieve(batch.id);
  while (b.processing_status !== 'ended') {
    await new Promise((r) => setTimeout(r, 60_000));
    b = await client.messages.batches.retrieve(batch.id);
  }

  for await (const r of await client.messages.batches.results(batch.id)) {
    if (r.result.type === 'succeeded') {
      const text = r.result.message.content.find((bl) => bl.type === 'text')?.text ?? '';
      await saveDigest(r.custom_id.replace('digest-', ''), text);
    } else if (r.result.type === 'errored') {
      console.error(`[digest] échec ${r.custom_id}`);
    }
  }
}
```

Bilan cumulé : Haiku au lieu d'Opus (~5×) **et** batch (-50 %) → le digest coûte ~un dixième de la version naïve, pour un travail qui n'a aucune contrainte de latence.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Tout envoyer au modèle le plus cher

Opus 4.8 par défaut « pour être sûr » est le premier poste de la facture. Une classification ou un smalltalk se traite sur Haiku 4.5 (5× moins cher). Le bon réflexe : **le plus petit modèle qui réussit la tâche**, avec un triage bon marché si l'intention varie.

### PIÈGE #2 — Cache jamais lu (invalidateur silencieux)

```ts
// ❌ un timestamp dans le préfixe → le cache ne se lit JAMAIS
system: [{ type: 'text', text: `Il est ${new Date().toISOString()}.\n${CATALOG}`, cache_control: { type: 'ephemeral' } }]

// ✅ préfixe figé ; le volatil passe dans le message user, après le point de cache
system: [{ type: 'text', text: CATALOG, cache_control: { type: 'ephemeral' } }]
```

Si `cache_read_input_tokens` reste à 0 sur des requêtes au préfixe « identique », un octet change avant le point de cache (date, UUID, `JSON.stringify` non trié). Le caching est un **match de préfixe exact**.

### PIÈGE #3 — Préfixe trop court → cache silencieusement inactif

Sur Opus 4.8, le préfixe minimum cacheable est **~4096 tokens** (2048 sur Sonnet 4.6). Mettre `cache_control` sur un system prompt de 1500 tokens ne renvoie **aucune erreur** — mais `cache_creation_input_tokens` reste à 0 et tu paies plein tarif. Vérifie l'usage, ne suppose pas.

### PIÈGE #4 — Utiliser le batch pour du temps réel

La Message Batches API est asynchrone (souvent < 1h, jusqu'à 24h). C'est parfait pour un digest nocturne, **catastrophique** pour répondre à un utilisateur qui attend. Batch = travail de fond uniquement ; le temps réel reste sur `messages.create` / `messages.stream`.

### PIÈGE #5 — Réessayer une erreur non réessayable

```ts
// ❌ retenter un 400/401 boucle sans fin et ne réussira jamais
// ✅ ne cascade/retente QUE sur transitoire (429, 5xx, 529 overloaded)
if (err instanceof Anthropic.AuthenticationError) throw err; // 401 : arrêter
if (err instanceof Anthropic.BadRequestError) throw err;     // 400 : arrêter
```

Le SDK retente déjà 429 et 5xx (backoff, `max_retries=2`). Ta logique de fallback ne doit s'activer que sur ces cas-là.

### PIÈGE #6 — `tiktoken` pour estimer le coût Claude

`tiktoken` est le tokenizer d'OpenAI ; il sous-estime les tokens Claude de 15–20 %. Pour un devis fiable, `client.messages.countTokens(...)`, et pour le coût **réel** a posteriori, lis `res.usage`.

### PIÈGE #7 — Clé API committée ou côté front

Une clé dans un commit (même supprimée ensuite, elle reste dans l'historique git) ou dans le bundle front est **compromise**. Variable d'environnement côté serveur uniquement ; à la moindre fuite, **révoque et régénère**, ne te contente pas de l'effacer.

---

## 5. Ancrage TribuZen

La mise en prod coût/latence, c'est ce qui rend l'assistant TribuZen **viable économiquement**.

**`/api/assistant`** (Exemple 1) — routing par modèle (Haiku pour le trivial, Opus pour le complexe), catalogue en `cache_control: ephemeral`, garde-fou de budget quotidien, coût loggé par requête. C'est la version prod de l'endpoint du module 04.

**`nightly-digest`** (Exemple 2) — les résumés de semaine famille partent en Message Batches sur Haiku : -50 % et pas de contrainte de latence.

**Fiabilité** — cascade de fallback (Opus → Sonnet → Haiku → message dégradé) pour rester debout quand l'API est saturée (429/529).

**Sécurité** — `ANTHROPIC_API_KEY` en variable d'environnement, appels côté serveur seulement, une clé par environnement.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      assistant/
        assistant.service.ts   ← Exemple 1 (routing + caching + budget)
        model-router.ts         ← modelForTask / classifyIntent
        cost-meter.ts           ← recordCost + garde-fou de budget
      jobs/
        nightly-digest.job.ts   ← Exemple 2 (Message Batches -50 %)
```

Renvois : le **dashboard de coûts et la latence p95** → module 16 (observabilité) ; l'**injection des secrets et le pipeline de déploiement** → cours 15 (CI/CD).

---

## 6. Points clés

1. Tu paies des tokens input/output au prix du modèle ; la sortie coûte 5× l'entrée sur Opus/Sonnet/Haiku.
2. **Routing par modèle** = plus gros levier : Haiku (simple/volume), Sonnet (courant), Opus (complexe) ; triage bon marché si l'intention varie.
3. **Prompt caching** : `cache_control: { type: 'ephemeral' }`, lecture ~0,1× / écriture ~1,25× (5m) ou ~2× (1h) ; préfixe min ~4096 tokens sur Opus 4.8 ; vérifie `cache_read_input_tokens`.
4. **Message Batches API** : -50 % sur tous les tokens, asynchrone (≤ 24h), jusqu'à 100 000 requêtes/256 Mo ; pour le non-temps-réel uniquement.
5. **Latence** : streamer (latence perçue), modèle plus petit, sortie plus courte ; streaming obligatoire au-delà de ~16K tokens.
6. **Rate limits** : 429 `rate_limit_error` + `retry-after` ; le SDK retente 429/5xx (`max_retries=2`) ; cascade de fallback sur transitoire, jamais sur 400/401.
7. **Cache applicatif** : clé exacte (simple, sûr) ou sémantique (embeddings, puissant mais risqué) pour éviter l'appel entier.
8. **Budget vs quota** : quota = limite technique de l'API ; budget = limite $ que tu poses toi-même (garde-fou + alerte à 80 %) ; mesure via `res.usage`.
9. **Sécurité** : clé en variable d'environnement, côté serveur seulement, une par environnement, rotation à la fuite ; jamais dans le code ni le front.
10. Frontières : observabilité générale → module 16, CI/CD et secrets manager → cours 15.

---

## 7. Seeds Anki

```
Quel est le plus gros levier pour réduire la facture Claude en prod ?|Le routing par modèle : envoyer chaque tâche au plus petit modèle qui la réussit (Haiku 4.5 pour simple/volume, Sonnet 4.6 pour le courant, Opus 4.8 pour le complexe). Un « bonjour » sur Opus coûte ~5× un « bonjour » sur Haiku.
Combien coûte la lecture et l'écriture du prompt caching, et quel est le préfixe minimum sur Opus 4.8 ?|Lecture ~0,1× le prix input, écriture ~1,25× (TTL 5 min) ou ~2× (TTL 1h). Préfixe minimum cacheable ~4096 tokens sur Opus 4.8 (2048 sur Sonnet 4.6) ; en dessous le cache ne s'écrit pas, sans erreur.
Comment vérifier qu'un prompt cache est réellement utilisé ?|Lire res.usage.cache_read_input_tokens : s'il reste à 0 sur des requêtes au préfixe identique, un invalidateur silencieux (date, UUID, JSON non trié) casse le match de préfixe exact.
Qu'apporte la Message Batches API et quand l'utiliser ?|-50 % sur tous les tokens, en asynchrone (la plupart < 1h, max 24h ; jusqu'à 100 000 requêtes/256 Mo). Réservée au non-temps-réel (digests, pré-calculs, éval offline) — jamais pour répondre à un utilisateur qui attend.
Que renvoie l'API en cas de dépassement de débit et que fait le SDK ?|Un 429 rate_limit_error avec un en-tête retry-after (secondes à attendre). Le SDK Anthropic retente automatiquement 429 et 5xx avec backoff (max_retries=2 par défaut) ; on ne cascade/retente que sur transitoire, jamais un 400 (BadRequest) ni 401 (Auth).
Quelle est la différence entre un quota et un budget ?|Le quota est une limite technique imposée par l'API (requêtes/tokens par minute → 429). Le budget est une limite économique que tu poses toi-même ($/jour) avec garde-fou et alerte à 80 %, calculée en accumulant res.usage converti en dollars.
Comment sécuriser une clé API Claude en production ?|Variable d'environnement (ANTHROPIC_API_KEY) lue côté serveur uniquement, jamais dans le code, un commit ou le bundle front ; une clé par environnement (dev/staging/prod) ; rotation immédiate (révoquer + régénérer) à la moindre fuite — l'effacer du code ne suffit pas, l'historique git la garde.
Quels leviers réduisent la latence perçue sans changer la qualité ?|Streamer la réponse (le texte arrive au fil de l'eau → latence perçue divisée ; obligatoire au-delà de ~16K tokens), choisir un modèle plus petit (Haiku 2–5× plus rapide qu'Opus), et raccourcir la sortie (max_tokens juste + prompt concis).
Pourquoi ne pas utiliser tiktoken pour estimer le coût d'un appel Claude ?|tiktoken est le tokenizer d'OpenAI ; il sous-estime les tokens Claude de 15–20 %. Pour un devis avant appel : client.messages.countTokens ; pour le coût réel après appel : res.usage (input/output/cache_read/cache_creation).
```

---

## Pont vers le lab

> Lab associé : `labs/lab-18-production-et-couts/README.md`. Optimiser le coût et la latence de l'assistant TribuZen — routing par modèle + prompt caching + garde-fou de budget — avec le vrai SDK `@anthropic-ai/sdk`, en mesurant l'économie sur `res.usage`. Grille + coach + variante J+30.
