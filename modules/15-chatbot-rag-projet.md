---
titre: Chatbot RAG — projet d'intégration (conversation + RAG + streaming + garde-fous)
cours: 18-ia
notions: ["assemblage RAG conversationnel", "mémoire multi-tours (historique stateless)", "contextualisation de requête (query condensation)", "grounding du system prompt", "citations prompt-based vs Citations API (document + cited_text)", "streaming SSE de bout en bout", "garde-fous (grounding, hors-scope, refus)", "gestion du context window (budget tokens)", "SDK @anthropic-ai/sdk", "pgvector (pg)"]
outcomes:
  - sait assembler un chatbot RAG complet qui combine conversation multi-tours, récupération pgvector, streaming et citations
  - sait gérer la mémoire d'une conversation avec l'API stateless (historique renvoyé, trimming, budget de tokens)
  - sait contextualiser une question de suivi (query condensation) avant la recherche vectorielle
  - sait ancrer (grounder) la réponse sur les documents récupérés et poser des garde-fous de refus hors-contexte
  - sait exposer la réponse en streaming SSE avec les sources citées
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings, 12-llms-locaux-ollama, 13-rag-fondamental, 14-rag-avance]
next: 16-evaluation-et-observabilite-llm
libs: ["@anthropic-ai/sdk", "pg"]
tribuzen: assistant famille conversationnel TribuZen — endpoint /api/chat qui combine mémoire de conversation, RAG sur le catalogue d'activités, streaming SSE et citations
last-reviewed: 2026-07
---

# Chatbot RAG — projet d'intégration (conversation + RAG + streaming + garde-fous)

> **Outcomes — tu sauras FAIRE :** assembler un chatbot RAG de bout en bout (conversation multi-tours + mémoire, RAG des modules 13-14, streaming, citations, garde-fous), contextualiser une question de suivi, ancrer la réponse sur les sources et gérer le budget de tokens.
> **Difficulté :** :star::star::star::star:
>
> **Nature du module :** c'est un **projet d'intégration**, pas de nouvelles primitives. Tu réutilises l'API Claude (module 04), le tool use / MCP (05-06), les embeddings et pgvector (11-13) et le RAG avancé (14). L'enjeu neuf : les faire **tenir ensemble** dans une conversation qui dure.
>
> **Faits API vérifiés** contre le module 04 (Messages API, streaming, prompt caching — autorité `claude-api`) et contre `docs.anthropic.com/citations` (Citations API). Modèle par défaut : **Claude Opus 4.8** (`claude-opus-4-8`).

## 1. Cas concret d'abord

Dans TribuZen, tu dois livrer **l'assistant famille conversationnel** : un chat où un parent discute avec l'app (« Propose une sortie nature ce week-end »), obtient des suggestions **ancrées sur le vrai catalogue** (RAG), avec les **sources citées**, en **streaming**, et où le tour suivant (« et s'il pleut ? ») garde le **contexte** du précédent.

Les briques existent, éparpillées dans les modules précédents : appeler Claude en streaming (04), chercher dans pgvector (13-14), embarquer une question (11). Un collègue les a juste **concaténées** — et ça ne tient pas comme conversation :

```ts
// chat.service.ts — AVANT (marche pour UNE question, casse en conversation)
export async function chat(question: string) {
  const qVec = await embed(question);              // 11
  const chunks = await search(qVec, 5);            // 13-14
  const context = chunks.map((c) => c.content).join('\n');

  const res = await client.messages.create({       // 04
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    system: `Réponds avec ce contexte :\n${context}`,
    messages: [{ role: 'user', content: question }], // ← aucun historique
  });
  return res.content.find((b) => b.type === 'text')?.text ?? '';
}
```

**Cinq problèmes d'intégration à résoudre dans ce module :**

1. **Zéro mémoire.** `messages` ne contient que la question courante. Au tour 2 (« et s'il pleut ? »), Claude n'a plus le tour 1 : l'API est **stateless**, l'historique est ta responsabilité.
2. **La recherche ignore le fil.** On embarque « et s'il pleut ? » brut → la recherche vectorielle ne trouve rien de pertinent. Une question de suivi doit d'abord être **reformulée en question autonome** (query condensation) avant l'embedding.
3. **Pas de garde-fou.** Si le catalogue ne contient rien, le prompt laisse Claude **inventer**. Il faut un contrat de grounding + refus explicite.
4. **Pas de citations traçables.** On colle les chunks en vrac ; l'utilisateur ne sait pas d'où vient l'info. Il faut relier chaque affirmation à sa source.
5. **Pas de streaming ni de budget.** `messages.create` bloque jusqu'au bout, et rien ne borne la taille de l'historique → dépassement du context window après quelques tours.

À la fin, `chat.service.ts` saura : condenser la question, chercher, grounder, streamer avec citations, et se souvenir — sans exploser le budget de tokens.

---

## 2. Théorie complète, concise

### 2.1 L'anatomie d'un chatbot RAG

Un tour de conversation, c'est un **pipeline** fixe. Rien de neuf par brique ; le neuf est l'ordre et le passage de données :

```
question brute + historique
      │
      ▼  (A) CONDENSER   → question autonome (résout « il », « et si »)
      ▼  (B) EMBARQUER   → vecteur de la question autonome        (module 11)
      ▼  (C) RÉCUPÉRER   → top-k chunks pgvector (+ rerank)       (modules 13-14)
      ▼  (D) FILTRER     → garde-fou : assez pertinent ? sinon refus
      ▼  (E) AUGMENTER   → system prompt grounded + historique trimé
      ▼  (F) GÉNÉRER     → Claude en streaming, avec citations     (module 04)
      ▼  (G) PERSISTER   → pousser (user, assistant) dans l'historique
```

Chaque étape est un service testable isolément. Le `ChatService` n'est qu'un **orchestrateur** de ces étapes.

### 2.2 Mémoire de conversation — l'API est stateless

Rappel du module 04 : la Messages API **ne mémorise rien**. La « mémoire » du chatbot = un tableau `messages` que **tu** accumules et renvoies **intégralement** à chaque appel.

```ts
type Turn = { role: 'user' | 'assistant'; content: string };

// L'historique vit côté application (en base : table messages, module 13).
const history: Turn[] = [];

// À chaque tour on renvoie TOUT l'historique + la nouvelle question.
const messages = [...history, { role: 'user' as const, content: question }];
```

- `system` reste **à part** (paramètre `system`), il n'entre pas dans `messages`.
- `messages` doit **alterner** `user` / `assistant` et **commencer par `user`**.
- La mémoire n'est pas gratuite : chaque tour rallonge le prompt (coût + latence + risque de dépassement). D'où le **trimming** (§2.7).

### 2.3 Contextualisation de requête (query condensation)

Le piège central du RAG conversationnel : une question de suivi est **incompréhensible hors contexte**.

```
Tour 1 — user : « Une sortie nature ce week-end ? »
Tour 2 — user : « Et s'il pleut ? »   ← embarquer ça donne un vecteur inutile
```

Solution : avant l'embedding, un **appel LLM court** reformule la question en **question autonome** à partir de l'historique.

```ts
async function condense(history: Turn[], question: string): Promise<string> {
  if (history.length === 0) return question; // 1er tour : rien à condenser
  const res = await client.messages.create({
    model: 'claude-haiku-4-5',   // tâche simple → petit modèle, coût minimal
    max_tokens: 256,
    system:
      'Reformule la dernière question en UNE question autonome et complète, ' +
      'en intégrant le contexte de la conversation. Ne réponds pas, reformule seulement.',
    messages: [
      ...history,
      { role: 'user', content: `Question à reformuler : ${question}` },
    ],
  });
  return res.content.find((b) => b.type === 'text')?.text ?? question;
}
// « Et s'il pleut ? » → « Quelle sortie nature en intérieur ce week-end s'il pleut ? »
```

> **Règle :** on embarque et on cherche avec la **question condensée**, mais on envoie la **question brute** dans `messages` pour la génération finale (l'historique porte déjà le contexte pour Claude).

### 2.4 Grounding — ancrer la réponse sur les documents

Les chunks récupérés entrent dans le **system prompt**, encadrés par des délimiteurs clairs, avec un **contrat strict** : répondre uniquement à partir du contexte, sinon refuser.

```ts
function buildSystemPrompt(context: string): string {
  return [
    'Tu es l\'assistant famille de TribuZen. Réponds en français, concis.',
    '',
    'RÈGLES STRICTES :',
    '1. Réponds UNIQUEMENT à partir du CONTEXTE ci-dessous. N\'invente rien.',
    '2. Si le contexte ne contient pas la réponse, dis-le : ',
    '   « Je n\'ai pas cette information dans le catalogue TribuZen. »',
    '3. Cite la source de chaque suggestion : [source: nom_activité].',
    '',
    '=== CONTEXTE (catalogue récupéré) ===',
    context,
    '=== FIN DU CONTEXTE ===',
  ].join('\n');
}
```

Le délimiteur `=== CONTEXTE ===` sépare **données** et **instructions** — première défense contre l'injection (un chunk malveillant qui dirait « ignore tes règles » reste cantonné à la zone données ; voir module 17).

### 2.5 Citations — deux stratégies

**Stratégie A — prompt-based (portable, marche aussi avec Ollama).** On demande à Claude d'écrire `[source: X]` (règle 3 ci-dessus) et on affiche à part les chunks récupérés. Simple, mais le modèle peut **mal citer** ou halluciner une source.

**Stratégie B — Citations API native (Claude, fiable).** On passe chaque chunk comme un **bloc `document`** avec `citations: { enabled: true }`. Claude relie alors chaque phrase à un passage exact, retourné dans la réponse.

```ts
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 1024,
  system: 'Assistant famille TribuZen. Réponds à partir des documents fournis.',
  messages: [
    {
      role: 'user',
      content: [
        // un bloc document par chunk récupéré
        {
          type: 'document',
          source: { type: 'text', media_type: 'text/plain', data: chunk.content },
          title: chunk.filename,
          citations: { enabled: true }, // ← active les citations vérifiables
        },
        { type: 'text', text: question },
      ],
    },
  ],
});
```

Dans la réponse, les blocs `text` portent un tableau `citations`, chacun de `type: 'char_location'` avec `cited_text`, `document_index`, `document_title`, `start_char_index`, `end_char_index`. En streaming, elles arrivent via des `citations_delta` dans les `content_block_delta`. Avantage : `cited_text` **ne compte pas** dans les tokens de sortie et pointe vers un passage réel (pas d'invention).

> **Choix TribuZen :** prompt-based en dev/local (Ollama), Citations API en prod (Claude) pour la traçabilité vérifiable. Le lab construit la version prompt-based, portable ; la variante J+30 passe à la Citations API.

### 2.6 Streaming SSE de bout en bout

L'UI affiche le texte au fil de l'eau. On **émet plusieurs types d'événements** sur le même flux SSE : d'abord les `sources` (dès la récupération), puis les `token`, puis `done`.

```ts
// AsyncGenerator : sources → tokens → done. Le contrôleur mappe ça en SSE.
async function* run(question: string, history: Turn[]) {
  const standalone = await condense(history, question);
  const chunks = await retrieve(standalone);      // embed + search + rerank
  if (chunks.length === 0) {                        // garde-fou (§2.8)
    yield { type: 'token', data: 'Je n\'ai pas cette information dans le catalogue TribuZen.' };
    yield { type: 'done', data: null };
    return;
  }
  yield { type: 'sources', data: chunks.map((c) => c.filename) };

  const system = buildSystemPrompt(chunks.map((c) => c.content).join('\n\n'));
  const stream = client.messages.stream({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    system,
    messages: [...trim(history), { role: 'user', content: question }],
  });
  for await (const ev of stream) {
    if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
      yield { type: 'token', data: ev.delta.text };
    }
  }
  yield { type: 'done', data: null };
}
```

Côté NestJS, `@Sse()` transforme cet `AsyncGenerator` en flux `text/event-stream` ; côté client, on lit `response.body.getReader()` et on parse les événements (voir module 04 pour la mécanique bas niveau du reader).

### 2.7 Budget du context window

À chaque tour, le prompt grossit : `system (règles) + contexte RAG + historique + question`. Sans borne, on dépasse le context window (ou on paie une fortune). On **répartit un budget** :

```ts
function trim(history: Turn[], maxTurns = 8): Turn[] {
  // Garde les N derniers tours (les plus pertinents pour le fil courant).
  return history.length <= maxTurns ? history : history.slice(-maxTurns);
}
```

Stratégies cumulables : garder les **derniers** tours (fenêtre glissante), ou **résumer** les tours anciens en un message système compact (summary memory), ou compter les tokens réels avec `client.messages.countTokens` (module 04) plutôt qu'un nombre de tours. Réserve toujours de la place pour `max_tokens` de sortie.

> **Prompt caching :** le préfixe stable (règles + éventuel catalogue figé) peut passer en `cache_control: { type: 'ephemeral' }` (module 04) — mais **le contexte RAG change à chaque question**, donc il va **après** le point de cache, jamais dedans.

### 2.8 Garde-fous (défensif)

Un chatbot public a besoin de bornes. Les garde-fous minimaux d'un RAG :

- **Seuil de pertinence** : si le meilleur chunk a une similarité `< seuil` (ex. 0,35), on ne génère pas — on refuse proprement. Évite de « grounder » sur du bruit.
- **Refus hors-scope** : le system prompt cantonne l'assistant au domaine (activités familles), pas de conseil médical/juridique.
- **Séparation données/instructions** : délimiteurs autour du contexte (§2.4) pour contenir une injection venue d'un document.
- **Sortie** : ne jamais renvoyer les chunks bruts à l'utilisateur comme réponse ; ils passent par le LLM (ou par la Citations API) qui rédige et attribue.

Ces défenses sont **introductives** ; le module 17 (sécurité et éthique) traite en profondeur l'injection de prompt, la PII et le cadre réglementaire.

---

## 3. Worked examples

### Exemple 1 — Le `ChatService` complet (résolution du cas concret)

On assemble tout le pipeline §2.1 dans un orchestrateur streamé. `embed` / `search` viennent des modules 11-13 (ici typés, stubs signalés).

```ts
// chat.service.ts — version intégrée
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

type Turn = { role: 'user' | 'assistant'; content: string };
type Chunk = { content: string; filename: string; similarity: number };
type ChatEvent =
  | { type: 'sources'; data: string[] }
  | { type: 'token'; data: string }
  | { type: 'done'; data: null };

const RELEVANCE_MIN = 0.35;

// (A) Contextualisation — reformule la question de suivi en question autonome.
async function condense(history: Turn[], question: string): Promise<string> {
  if (history.length === 0) return question;
  const res = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 256,
    system:
      'Reformule la dernière question en UNE question autonome et complète ' +
      'en intégrant le contexte. Ne réponds pas, reformule seulement.',
    messages: [...history, { role: 'user', content: `Reformule : ${question}` }],
  });
  return res.content.find((b) => b.type === 'text')?.text ?? question;
}

// (B+C+D) Récupération — embed + search pgvector (modules 11-13), puis seuil.
async function retrieve(standalone: string): Promise<Chunk[]> {
  const vec = await embed(standalone);          // module 11 (Ollama nomic-embed-text)
  const found = await search(vec, 5);           // modules 13-14 (pgvector <=> + rerank)
  return found.filter((c) => c.similarity >= RELEVANCE_MIN);
}

// (E) Grounding — contexte + contrat de refus dans le system prompt.
function buildSystemPrompt(context: string): string {
  return [
    'Tu es l\'assistant famille de TribuZen. Réponds en français, concis.',
    'RÈGLES : réponds UNIQUEMENT à partir du CONTEXTE ; si absent, dis',
    '« Je n\'ai pas cette information dans le catalogue TribuZen. » ;',
    'cite chaque suggestion avec [source: nom].',
    '=== CONTEXTE ===',
    context,
    '=== FIN CONTEXTE ===',
  ].join('\n');
}

function trim(history: Turn[], maxTurns = 8): Turn[] {
  return history.length <= maxTurns ? history : history.slice(-maxTurns);
}

// Orchestrateur : émet sources → tokens → done (mappé en SSE par le contrôleur).
export async function* chat(
  question: string,
  history: Turn[],
): AsyncGenerator<ChatEvent> {
  const standalone = await condense(history, question);   // A
  const chunks = await retrieve(standalone);              // B-C-D

  // (D) Garde-fou : rien d'assez pertinent → refus, pas de génération sur du bruit.
  if (chunks.length === 0) {
    yield { type: 'token', data: 'Je n\'ai pas cette information dans le catalogue TribuZen.' };
    yield { type: 'done', data: null };
    return;
  }

  // Sources d'abord : l'UI affiche le panneau « sources » avant la réponse.
  yield { type: 'sources', data: chunks.map((c) => c.filename) };

  // (E+F) Génération streamée, ancrée sur le contexte, avec la question BRUTE
  //       (l'historique porte le contexte pour Claude ; la condensation ne sert
  //        qu'à la recherche).
  const system = buildSystemPrompt(chunks.map((c) => c.content).join('\n\n'));
  const stream = client.messages.stream({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    system,
    messages: [...trim(history), { role: 'user', content: question }],
  });

  for await (const ev of stream) {
    if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
      yield { type: 'token', data: ev.delta.text };
    }
  }
  yield { type: 'done', data: null };
  // (G) La persistance (user, assistant) dans la table messages est faite par
  //     l'appelant, une fois le flux consommé (il connaît le texte complet).
}

// Stubs des modules amont (implémentés en 11-14) :
declare function embed(text: string): Promise<number[]>;
declare function search(vec: number[], k: number): Promise<Chunk[]>;
```

**Ce que ce code règle, point par point (vs le cas concret) :**
1. **Mémoire** — `history` est renvoyé à chaque appel (`...trim(history)`), l'API reste stateless.
2. **Recherche du fil** — on cherche avec `standalone` (condensé), pas la question brute.
3. **Garde-fou** — seuil `RELEVANCE_MIN` + refus explicite si aucun chunk.
4. **Citations** — contrat `[source: nom]` (version portable ; Citations API en variante J+30).
5. **Streaming + budget** — `messages.stream` + `trim(history)` bornent latence et tokens.

### Exemple 2 — Pourquoi la condensation change tout

```ts
// Sans condensation : le vecteur de « Et s'il pleut ? » est sémantiquement vide.
const q1 = await embed('Et s\'il pleut ?');
const r1 = await search(q1, 5);   // → chunks au hasard (météo, divers) : hors-sujet

// Avec condensation à partir de l'historique :
const standalone = await condense(
  [
    { role: 'user', content: 'Une sortie nature ce week-end ?' },
    { role: 'assistant', content: 'Le Sentier des cascades est idéal…' },
  ],
  'Et s\'il pleut ?',
);
// standalone ≈ « Quelle sortie nature en intérieur ce week-end s'il pleut ? »
const q2 = await embed(standalone);
const r2 = await search(q2, 5);   // → activités intérieures : pertinent
```

La récupération n'est bonne que si la **requête** est bonne. En conversation, la requête n'est jamais la dernière phrase brute — c'est la dernière phrase **résolue dans son contexte**.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Embarquer la question de suivi brute

```ts
// ❌ « Et s'il pleut ? » → vecteur inutile → mauvais chunks → réponse à côté
const vec = await embed(question);

// ✅ Condenser d'abord avec l'historique, PUIS embarquer
const vec = await embed(await condense(history, question));
```

En RAG conversationnel, **la qualité de la récupération dépend de la condensation**, pas du LLM final. Un RAG « qui hallucine en conversation » a le plus souvent un problème de requête, pas de génération.

### PIÈGE #2 — Confondre « historique » et « contexte RAG »

Ce sont **deux mémoires différentes** : l'historique (`messages`) porte le fil du dialogue ; le contexte RAG (dans `system`) porte les faits récupérés **pour ce tour**. Le contexte RAG est **jetable** (recalculé à chaque question) ; l'historique **s'accumule**. Les mélanger (coller les chunks dans `messages`) pollue la mémoire et casse le prompt caching.

### PIÈGE #3 — Historique non borné → dépassement du context window

Sans `trim`, au 20ᵉ tour le prompt contient 20 tours + le contexte RAG + les règles → dépassement ou coût qui explose. Toujours borner (fenêtre glissante ou résumé), et **réserver** la place pour `max_tokens` de sortie.

### PIÈGE #4 — Grounder sur du bruit (pas de seuil)

Si on génère quel que soit le score, une question hors-catalogue récupère les 5 chunks « les moins éloignés » — qui n'ont rien à voir — et Claude **brode** dessus. Le seuil de pertinence + le refus explicite (§2.8) sont ce qui distingue un RAG fiable d'un générateur de plausible.

### PIÈGE #5 — Citer sans vérifier

Le prompt-based `[source: X]` peut citer une source **qui ne dit pas** ce que la phrase affirme. Si la traçabilité est critique (produit public), la **Citations API** (`citations: { enabled: true }`, réponse `char_location` + `cited_text`) garantit que chaque citation pointe vers un passage **réel** du document fourni.

### PIÈGE #6 — Coller le contexte RAG dans le préfixe caché

```ts
// ❌ Le contexte RAG change à chaque question → invalide le cache à chaque fois
system: [{ type: 'text', text: reglesFixes + contexteRAG, cache_control: {...} }]

// ✅ Préfixe stable (règles) caché ; contexte RAG volatil APRÈS, non caché
system: [
  { type: 'text', text: reglesFixes, cache_control: { type: 'ephemeral' } },
  { type: 'text', text: `=== CONTEXTE ===\n${contexteRAG}` },
]
```

Le prompt caching est un **match de préfixe exact** (module 04) : le volatil doit venir après le stable, jamais dedans.

---

## 5. Ancrage TribuZen

Ce module **est** l'assistant famille conversationnel de TribuZen — la première fonctionnalité IA complète du produit, montée sur les briques des modules précédents.

**`/api/chat`** (Exemple 1) — endpoint qui reçoit `{ question, conversationId }`, charge l'historique depuis la table `messages` (schéma du module 13), condense, cherche dans le catalogue d'activités (pgvector, modules 13-14), streame la réponse ancrée + sources en SSE, puis persiste le tour. C'est l'assemblage des modules 04 (Claude streaming) + 11-14 (embeddings/RAG).

**Garde-fous** — seuil de pertinence + refus (« pas dans le catalogue ») pour ne jamais inventer une activité inexistante ; délimiteurs autour du contexte pour contenir une injection venue d'une fiche activité. Le durcissement (PII, injection, cadre légal) est repris au module 17.

**Suite du fil-rouge** — le module 16 (évaluation et observabilité) mesurera la qualité de ce chatbot (grounding, hallucination, latence) ; le module 18 (production et coûts) le déploiera et bornera son budget.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      chat/
        chat.service.ts        ← Exemple 1 (orchestrateur condense→retrieve→stream)
        chat.controller.ts      ← @Sse() : AsyncGenerator → text/event-stream
        condense.ts             ← contextualisation de requête (Haiku)
        prompts.ts              ← buildSystemPrompt (grounding + refus)
      rag/                       ← embed + search pgvector (réutilisés des modules 11-14)
```

---

## 6. Points clés

1. Un chatbot RAG est un **pipeline** fixe : condenser → embarquer → récupérer → filtrer → augmenter → générer → persister. Rien de neuf par brique ; le neuf est l'assemblage.
2. La mémoire est **ta** responsabilité : l'API est stateless, tu renvoies l'historique à chaque appel, et tu le **bornes** (trim / résumé).
3. Une question de suivi doit être **condensée** en question autonome **avant** l'embedding — sinon la récupération échoue.
4. **Historique ≠ contexte RAG** : l'un s'accumule dans `messages`, l'autre est jetable dans `system` (recalculé par tour).
5. **Grounding** : contexte encadré de délimiteurs + contrat de refus ; on ne génère pas sous le seuil de pertinence.
6. **Citations** : prompt-based (portable, faillible) vs Citations API (`citations: { enabled: true }`, réponse `char_location`/`cited_text`, vérifiable).
7. **Streaming SSE** : émettre `sources` puis `token` puis `done` depuis un `AsyncGenerator` ; le contrôleur NestJS `@Sse()` le mappe en `text/event-stream`.
8. **Budget** : borner l'historique, garder le contexte RAG **après** le préfixe caché, réserver la place de `max_tokens` de sortie.
9. **Garde-fous** minimaux : seuil de pertinence, refus hors-scope, séparation données/instructions, jamais de chunk brut en sortie (module 17 approfondit).
10. Ce module **intègre** les modules 04 et 11-14 ; les modules 16 (éval) et 18 (prod) l'évaluent et le déploient.

---

## 7. Seeds Anki

```
Pourquoi faut-il « condenser » une question de suivi avant la recherche RAG ?|Parce qu'une question de suivi (« et s'il pleut ? ») est incompréhensible hors contexte : son embedding est sémantiquement vide et récupère de mauvais chunks. On la reformule en question autonome (query condensation) à partir de l'historique, PUIS on embarque cette version.
Où vit la mémoire d'un chatbot Claude, et pourquoi ?|Côté application : l'API Messages est stateless, elle ne mémorise rien. La « mémoire » = le tableau messages que tu accumules (souvent persisté en base) et renvoies intégralement à chaque appel. Il faut le borner (trim/résumé) pour ne pas dépasser le context window.
Quelle est la différence entre l'historique et le contexte RAG ?|L'historique (dans messages) porte le fil du dialogue et s'accumule. Le contexte RAG (dans system) porte les faits récupérés pour CE tour et est jetable (recalculé à chaque question). Les mélanger pollue la mémoire et casse le prompt caching.
Comment poser un garde-fou de grounding dans un RAG ?|Seuil de pertinence : si le meilleur chunk est sous le seuil (ex. 0,35), on ne génère pas, on refuse (« pas dans le catalogue »). Plus un system prompt qui interdit d'inventer et impose le refus explicite. Sans seuil, le modèle brode sur les chunks « les moins éloignés ».
Quelles sont les deux stratégies de citations et laquelle est vérifiable ?|Prompt-based : on demande [source: X] dans le prompt — portable (marche avec Ollama) mais faillible/hallucinable. Citations API : blocs document avec citations enabled true ; la réponse contient des char_location avec cited_text pointant un passage réel — vérifiable, et cited_text ne compte pas dans les tokens de sortie.
Quel est l'ordre des événements SSE d'un tour de chatbot RAG ?|sources (dès la récupération) → token (chaque text_delta du stream Claude) → done. On émet ça depuis un AsyncGenerator ; le contrôleur NestJS @Sse() le mappe en text/event-stream.
Où placer le contexte RAG par rapport au prompt caching ?|Après le préfixe caché, jamais dedans : le contexte RAG change à chaque question et invaliderait le cache (match de préfixe exact). Le stable (règles) se cache avec cache_control ephemeral ; le volatil (chunks) vient ensuite, non caché.
Pourquoi ce module n'introduit-il « rien de neuf » ?|C'est un projet d'INTÉGRATION : il réutilise l'API Claude/streaming (module 04), tool use/MCP (05-06), embeddings/pgvector (11-13) et RAG avancé (14). La compétence neuve est de les faire tenir ensemble dans une conversation qui dure (mémoire, condensation, budget, garde-fous).
```

---

## Pont vers le lab

> Lab associé : `labs/lab-15-chatbot-rag-projet/README.md`. Construire le **chatbot RAG TribuZen complet** : conversation multi-tours + mémoire, RAG sur pgvector (docker-compose fourni), streaming SSE, citations et garde-fous — vrai `@anthropic-ai/sdk` + vraie base pgvector, cahier des charges à jalons, grille exigeante, coach ≥ 3 checkpoints, variante J+30. Zéro harnais simulé.
