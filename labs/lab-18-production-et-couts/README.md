# Lab 18 — Mettre l'assistant TribuZen en production (coûts & latence)

> **Outcome :** à la fin, tu sais réduire le coût et la latence d'un endpoint LLM avec **routing par modèle + prompt caching + garde-fou de budget**, et tu le **prouves** en lisant `res.usage` sur de vrais appels Claude.
> **Vrai outil :** SDK officiel `@anthropic-ai/sdk` + Node/TypeScript. Une vraie clé API en variable d'environnement. Pas de client simulé, pas de faux `usage`.
> **Feedback :** le coach valide en session sur les chiffres réels (`res.usage`, coût avant/après) — pas de test-runner auto-correcteur.

---

## Énoncé

La facture Claude de TribuZen explose (cf. module 18, §1). Tu reprends le service `assistant.service.ts` naïf — tout sur Opus 4.8, catalogue réenvoyé plein tarif à chaque appel — et tu le rends **économiquement viable** sans dégrader l'expérience utilisateur.

Tu dois livrer un endpoint `askAssistant(question)` qui :

1. **Route par modèle** — un triage bon marché (Haiku 4.5) classe l'intention (`smalltalk` / `chat` / `plan`), puis route : Haiku pour le trivial, Sonnet 4.6 pour le courant, Opus 4.8 seulement pour le complexe.
2. **Cache le catalogue** — le préfixe stable (system prompt + catalogue ≥ 4096 tokens) est en `cache_control: { type: 'ephemeral' }` ; tu **vérifies** que `res.usage.cache_read_input_tokens > 0` dès la 2ᵉ requête.
3. **Mesure et plafonne le coût** — chaque appel logue son coût réel (calculé depuis `res.usage`) ; un garde-fou refuse toute requête au-delà d'un budget quotidien.
4. **Échoue proprement** — sur `RateLimitError` (429), message dégradé ; jamais de retry sur 400/401.

**Contrainte de preuve :** tu dois produire un **avant/après chiffré** — coût d'un « bonjour » et d'une question complexe, version naïve vs version optimisée, avec les `usage` réels à l'appui.

### Pré-requis

```bash
npm install @anthropic-ai/sdk
```

```bash
# .env — git-ignoré, NE JAMAIS committer
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

> ⚠️ La clé ci-dessus est un **placeholder**. Mets ta vraie clé dans `.env`, ajoute `.env` au `.gitignore`, et ne la mets **jamais** en dur dans le code ni dans un commit.

### Starter minimal

Crée `src/server/assistant/assistant.service.ts` :

```ts
// assistant.service.ts — starter (à compléter)
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY
const CATALOG = loadCatalog();  // doit faire ≥ 4096 tokens pour être cacheable sur Opus

const PRICING: Record<string, { in: number; out: number }> = {
  'claude-haiku-4-5':  { in: 1, out: 5 },
  'claude-sonnet-4-6': { in: 3, out: 15 },
  'claude-opus-4-8':   { in: 5, out: 25 },
};

// À toi d'écrire :
//  - classifyIntent(question)  → triage Haiku
//  - recordCost(model, usage)  → coût réel + accumulation
//  - askAssistant(question)    → routing + caching + budget + fallback

export async function askAssistant(question: string): Promise<string> {
  throw new Error('à implémenter');
}

function loadCatalog(): string {
  // Concatène assez d'activités TribuZen pour dépasser 4096 tokens.
  // Vérifie avec client.messages.countTokens si besoin.
  return '';
}
```

**Pas de gap-fill** — tu écris le service complet à partir de ce squelette.

---

## Étapes (en friction)

1. **Fais grossir le catalogue au-delà du seuil.** Vérifie avec `client.messages.countTokens({ model: 'claude-opus-4-8', system: CATALOG, messages: [...] })` que le préfixe dépasse **4096 tokens** — sinon le cache ne s'écrira pas (silencieusement).
2. **Écris le triage `classifyIntent`** — un appel Haiku 4.5, `max_tokens: 16`, system « réponds par UN mot : smalltalk, chat ou plan ». Compte son coût.
3. **Écris `recordCost`** — convertis `usage.input_tokens` / `output_tokens` en dollars via `PRICING`, compte les `cache_read_input_tokens` à ~0,1× le prix input, accumule dans un total.
4. **Écris `askAssistant`** — garde-fou de budget d'abord ; puis route selon l'intention ; mets le catalogue en `cache_control: ephemeral` ; `max_tokens` réaliste (~1024).
5. **Ajoute le fallback** — `try/catch` : `RateLimitError` → message dégradé ; `AuthenticationError` / `BadRequestError` → `throw` (jamais de retry).
6. **Prouve le caching.** Appelle deux fois la même question. Logue `cache_creation_input_tokens` (1ère fois) puis `cache_read_input_tokens` (2ème fois > 0). Si `cache_read` reste à 0 → cherche l'invalidateur (date/UUID dans le préfixe).
7. **Fais l'avant/après.** Mesure le coût d'un « bonjour » et d'une question de planification, en version naïve (tout Opus, pas de cache) puis optimisée. Note les deux totaux.

---

## Corrigé complet commenté

```ts
// assistant.service.ts — corrigé
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // clé lue depuis ANTHROPIC_API_KEY — jamais en dur
const CATALOG = loadCatalog();

const PRICING: Record<string, { in: number; out: number }> = {
  'claude-haiku-4-5':  { in: 1, out: 5 },
  'claude-sonnet-4-6': { in: 3, out: 15 },
  'claude-opus-4-8':   { in: 5, out: 25 },
};

let spentTodayUsd = 0;
const DAILY_BUDGET_USD = 5;

// recordCost : convertit un usage réel en dollars et accumule.
// Les tokens lus du cache sont facturés ~0,1× le prix input → comptés à part.
function recordCost(model: string, usage: Anthropic.Usage): number {
  const p = PRICING[model];
  const cachedCost = (usage.cache_read_input_tokens ?? 0) / 1e6 * p.in * 0.1;
  const cost =
    (usage.input_tokens / 1e6) * p.in +
    (usage.output_tokens / 1e6) * p.out +
    cachedCost;
  spentTodayUsd += cost;
  return cost;
}

// Triage : Haiku classe l'intention pour quelques millièmes de cent.
// max_tokens=16 car la réponse tient en un mot → sortie minuscule.
async function classifyIntent(question: string): Promise<'smalltalk' | 'chat' | 'plan'> {
  const res = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 16,
    system: 'Classe la demande. Réponds par UN mot : smalltalk, chat ou plan.',
    messages: [{ role: 'user', content: question }],
  });
  recordCost('claude-haiku-4-5', res.usage);
  const label = res.content.find((b) => b.type === 'text')?.text.trim().toLowerCase();
  return label === 'smalltalk' || label === 'plan' ? label : 'chat';
}

export async function askAssistant(question: string): Promise<string> {
  // 1) Garde-fou de budget AVANT toute dépense
  if (spentTodayUsd >= DAILY_BUDGET_USD) {
    return 'Assistant en pause (budget du jour atteint).';
  }

  // 2) Routing : le plus petit modèle qui réussit la tâche
  const intent = await classifyIntent(question);
  const model =
    intent === 'smalltalk' ? 'claude-haiku-4-5' :
    intent === 'plan'      ? 'claude-opus-4-8'  :
                             'claude-sonnet-4-6';

  try {
    const res = await client.messages.create({
      model,
      max_tokens: 1024, // réaliste : la sortie coûte 5× l'entrée
      system: [
        {
          type: 'text',
          // Préfixe FIGÉ : pas de date, pas d'UUID → match de préfixe exact
          text: `Assistant famille TribuZen. Réponds en français, concis.\n\nCatalogue:\n${CATALOG}`,
          cache_control: { type: 'ephemeral' }, // 3) catalogue caché → ~0,1× en lecture
        },
      ],
      messages: [{ role: 'user', content: question }],
    });

    const cost = recordCost(model, res.usage);
    // 6) Preuve du caching : cache_read doit passer > 0 dès la 2ᵉ requête
    console.log(
      `[assistant] ${model} $${cost.toFixed(5)} ` +
      `create=${res.usage.cache_creation_input_tokens ?? 0} ` +
      `read=${res.usage.cache_read_input_tokens ?? 0}`,
    );
    return res.content.find((b) => b.type === 'text')?.text ?? '';
  } catch (err) {
    // 4) Fiabilité : dégrader sur transitoire, ne jamais retenter 400/401
    if (err instanceof Anthropic.RateLimitError) {
      return 'Beaucoup de demandes en ce moment, réessaie dans quelques secondes.';
    }
    if (err instanceof Anthropic.AuthenticationError) throw err; // 401 : clé invalide
    if (err instanceof Anthropic.BadRequestError) throw err;     // 400 : requête invalide
    throw err;
  }
}

function loadCatalog(): string {
  // En vrai : requête Prisma sur le catalogue TribuZen.
  // Ici : assez d'activités pour dépasser 4096 tokens (vérifié via countTokens).
  return Array.from({ length: 300 }, (_, i) =>
    `Activité ${i} — sortie famille, distance ${i % 30} km, intérieur/extérieur, tranche d'âge 3-12 ans.`,
  ).join('\n');
}
```

**Pourquoi ce corrigé est correct :**
- Le **triage Haiku** évite d'envoyer chaque « bonjour » à Opus ; son surcoût (16 tokens de sortie) est négligeable devant l'économie.
- Le **préfixe est figé** (aucune date/UUID avant le `cache_control`) → le match de préfixe tient et `cache_read_input_tokens` passe > 0 dès la 2ᵉ requête.
- `recordCost` lit **le vrai `usage`** (pas une estimation) et compte les tokens cachés à 0,1× — le total budget reflète la réalité de la facture.
- Le `try/catch` **ne retente que l'implicite du SDK** (429/5xx gérés en interne) et **ne cascade jamais** un 400/401, qui échoueraient toujours.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées :**

Reproduis le service **de mémoire, en 30 minutes**, avec ces modifications :

1. Ajoute un **cache applicatif par clé exacte** (Map) devant tout : une question déjà vue est servie **sans aucun appel Claude** (0 token). Normalise la clé (minuscules, espaces).
2. Ajoute une **alerte à 80 % du budget** : logue un avertissement quand `spentTodayUsd` dépasse `0.8 * DAILY_BUDGET_USD`, avant de couper à 100 %.
3. **Sans rouvrir ce corrigé** ni le module 18.

**Critère de réussite :** deux appels identiques → le second ne fait **aucun** appel réseau (vérifiable : `spentTodayUsd` inchangé entre les deux) ; l'alerte 80 % se déclenche avant la coupure.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, le service vit ici :

```
tribuzen/
  src/
    server/
      assistant/
        assistant.service.ts   ← routing + caching + budget
        model-router.ts         ← classifyIntent / modelForTask
        cost-meter.ts           ← recordCost + garde-fou de budget
```

**Différences par rapport au lab :**
- `CATALOG` viendra d'une requête **Prisma** sur la vraie base d'activités, pas d'un tableau généré.
- Le budget et le compteur de coût seront **persistés** (Redis/DB) et remis à zéro par un cron quotidien — dans le lab, un simple `let` en mémoire suffit.
- Le dashboard de coûts, la latence p95 et l'éval en ligne se branchent au **module 16 (observabilité)** ; l'injection de `ANTHROPIC_API_KEY` via secrets manager en CI/CD relève du **cours 15**.

**Commit cible :**
```
feat(assistant): routing par modèle + prompt caching + garde-fou budget (-coût facture Claude)
```
