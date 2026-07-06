# Lab 15 — Chatbot RAG TribuZen (projet d'intégration)

> **Outcome :** à la fin, tu as un **chatbot RAG complet et fonctionnel** : conversation multi-tours avec mémoire, récupération sur une vraie base **pgvector**, réponse **streamée** (SSE) et **ancrée** sur le catalogue, avec **citations** et **garde-fous**.
> **Vrai outil :** `@anthropic-ai/sdk` + PostgreSQL/**pgvector** via **docker-compose** (fourni) + Node 20 (`tsx`). Zéro harnais simulé, zéro base en mémoire.
> **Feedback :** le coach valide en session à **3 checkpoints** (exécution réelle observée) — pas de test-runner auto-correcteur.

---

## Énoncé — cahier des charges

Tu assembles l'**assistant famille conversationnel de TribuZen** : un chatbot en ligne de commande (le SSE viendra dans l'intégration NestJS) qui discute avec un parent, cherche dans le catalogue d'activités et répond en streaming avec ses sources.

C'est un **projet d'intégration** : tu réutilises l'API Claude (module 04), les embeddings (module 11) et le RAG (modules 13-14). L'enjeu neuf : les faire **tenir ensemble** dans une conversation qui dure.

**Le chatbot doit, exactement :**

1. **Ingérer** un petit catalogue d'activités (fourni, `seed/activities.md`) dans pgvector : chunk → embedding → insert. À lancer une fois.
2. **Boucle de conversation** au terminal : lit une question, répond, garde le fil pour la question suivante.
3. **Mémoire** : l'historique est renvoyé à chaque appel (API stateless) et **borné** (fenêtre glissante, 8 tours max).
4. **Condensation** : avant la recherche, reformuler la question de suivi en question autonome (petit modèle) à partir de l'historique.
5. **Récupération** : embarquer la question condensée, chercher le top-5 dans pgvector (similarité cosinus `<=>`), **filtrer** sous le seuil `0.35`.
6. **Garde-fou** : si aucun chunk ne passe le seuil → répondre « Je n'ai pas cette information dans le catalogue TribuZen. » **sans** appeler le LLM de génération.
7. **Grounding** : contexte récupéré injecté dans le `system`, encadré de délimiteurs, avec contrat de refus + citation `[source: nom]`.
8. **Streaming** : la réponse s'affiche token par token au terminal ; les **sources** sont affichées **avant** la réponse.
9. **Persistance mémoire** : après chaque tour, pousser `(user, assistant)` dans l'historique en base (`messages`).

**Contrainte d'intégrité :** clé API en variable d'environnement, **jamais** committée.

```bash
# .env (git-ignoré) — NE JAMAIS committer de vraie clé
# ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
export ANTHROPIC_API_KEY=...   # ta clé perso, hors du repo
```

**Pas de gap-fill** — tu écris les fichiers à partir de l'infra fournie.

### Infra fournie — `docker-compose.yml`

```yaml
# docker-compose.yml — pgvector + Ollama (embeddings locaux)
services:
  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_DB: tribuzen
      POSTGRES_USER: rag
      POSTGRES_PASSWORD: rag
    ports:
      - '5432:5432'
    volumes:
      - ./init.sql:/docker-entrypoint-initdb.d/init.sql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U rag -d tribuzen']
      interval: 5s
      timeout: 5s
      retries: 5

  ollama:
    image: ollama/ollama
    ports:
      - '11434:11434'
    volumes:
      - ollama_data:/root/.ollama

volumes:
  ollama_data:
```

### Schéma fourni — `init.sql`

```sql
-- init.sql — exécuté au premier démarrage du conteneur postgres
CREATE EXTENSION IF NOT EXISTS vector;

-- nomic-embed-text (Ollama) produit des vecteurs de dimension 768
CREATE TABLE chunks (
  id         SERIAL PRIMARY KEY,
  filename   TEXT NOT NULL,          -- nom de l'activité source (pour [source: X])
  content    TEXT NOT NULL,
  embedding  vector(768)
);
CREATE INDEX chunks_embedding_idx ON chunks
  USING hnsw (embedding vector_cosine_ops);

CREATE TABLE messages (
  id      SERIAL PRIMARY KEY,
  role    TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  ts      TIMESTAMPTZ DEFAULT NOW()
);
```

### Données fournies — `seed/activities.md`

```markdown
# Sentier des cascades
Randonnée nature en extérieur, 3h, adaptée aux enfants dès 6 ans. Non couvert, à éviter par forte pluie.

# Musée des sciences
Activité en intérieur, expositions interactives pour toute la famille. Ouvert par tous les temps.

# Accrobranche de la forêt
Parcours dans les arbres en extérieur, dès 8 ans. Fermé en cas d'orage.

# Atelier poterie couvert
Atelier créatif en intérieur, dès 4 ans, deux heures, idéal les jours de pluie.
```

### Démarrage

```bash
docker compose up -d
docker exec -it $(docker ps -qf name=ollama) ollama pull nomic-embed-text
npm install @anthropic-ai/sdk pg
npx tsx ingest.ts     # étape 1 : peuple la base
npx tsx chat.ts       # boucle de conversation
```

---

## Jalons (livrer dans cet ordre)

1. **Jalon A — Ingestion.** `ingest.ts` lit `seed/activities.md`, découpe par section (`#`), embarque chaque section (Ollama), insère dans `chunks`. Vérifie : `SELECT count(*) FROM chunks;` = 4.
2. **Jalon B — Un tour RAG.** `chat.ts` répond à **une** question (embed → search → grounding → stream). Sans mémoire ni condensation encore.
3. **Jalon C — Conversation.** Boucle terminal + mémoire bornée + condensation + garde-fou de seuil + persistance. Le tour « et s'il pleut ? » doit fonctionner.

---

## Étapes (en friction)

1. **Lève l'infra** — `docker compose up -d`, pull `nomic-embed-text`, vérifie que `psql` répond.
2. **Écris `embed(text)`** — POST `http://localhost:11434/api/embeddings` (`model: 'nomic-embed-text'`), retourne `data.embedding` (768 nombres).
3. **Écris l'ingestion** — split `seed/activities.md` sur `/^# /m`, pour chaque section : `embed` puis `INSERT ... $1::vector` avec `[${vec.join(',')}]`.
4. **Écris `search(vec, k)`** — `ORDER BY embedding <=> $1::vector LIMIT k`, calcule `similarity = 1 - (embedding <=> $1)`, mappe `{ filename, content, similarity }`.
5. **Écris `condense(history, question)`** — si historique vide, retourne la question ; sinon appel Haiku qui reformule (ne pas répondre, reformuler).
6. **Écris `buildSystemPrompt(context)`** — délimiteurs `=== CONTEXTE ===`, contrat de refus, format `[source: nom]`.
7. **Écris l'orchestrateur** — condense → retrieve → filtre seuil → (refus si vide) → affiche sources → `messages.stream` avec `[...trim(history), { role:'user', content: question }]` → écris chaque `text_delta`.
8. **Boucle terminal** — `readline`, garde `history`, persiste chaque tour dans `messages`.
9. **Vérifie les cas limites** — (a) 1ᵉʳ tour nature ; (b) suivi « et s'il pleut ? » → doit récupérer les activités **intérieures** (condensation OK) ; (c) hors-catalogue « quel est le meilleur resto japonais ? » → **refus** sans invention ; (d) 10 tours → l'historique reste borné à 8.

---

## Corrigé complet commenté

### `ingest.ts`

```ts
// ingest.ts — peuple pgvector à partir du catalogue markdown
import { readFileSync } from 'node:fs';
import pg from 'pg';

const pool = new pg.Pool({
  host: 'localhost', port: 5432, user: 'rag', password: 'rag', database: 'tribuzen',
});

// Embedding local via Ollama (module 11) — 768 dimensions
async function embed(text: string): Promise<number[]> {
  const r = await fetch('http://localhost:11434/api/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', prompt: text }),
  });
  if (!r.ok) throw new Error(`Ollama embeddings: ${r.statusText}`);
  return (await r.json()).embedding;
}

async function main() {
  const md = readFileSync('seed/activities.md', 'utf-8');
  // split sur les titres H1 : chaque section = une activité, titre = filename
  const sections = md.split(/^# /m).filter(Boolean);

  for (const section of sections) {
    const [title, ...body] = section.split('\n');
    const filename = title.trim();
    const content = section.trim();
    const vec = await embed(content);
    await pool.query(
      'INSERT INTO chunks (filename, content, embedding) VALUES ($1, $2, $3::vector)',
      [filename, content, `[${vec.join(',')}]`], // pgvector attend '[a,b,c]'
    );
    console.log(`✓ ingéré : ${filename}`);
  }
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
```

### `chat.ts`

```ts
// chat.ts — l'assistant famille conversationnel TribuZen (RAG + mémoire + stream)
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import Anthropic from '@anthropic-ai/sdk';
import pg from 'pg';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY
const pool = new pg.Pool({
  host: 'localhost', port: 5432, user: 'rag', password: 'rag', database: 'tribuzen',
});

type Turn = { role: 'user' | 'assistant'; content: string };
type Chunk = { filename: string; content: string; similarity: number };

const RELEVANCE_MIN = 0.35;   // sous ce seuil, on refuse au lieu d'inventer
const MAX_TURNS = 8;          // fenêtre glissante de mémoire

// --- Briques réutilisées des modules 11-14 -------------------------------
async function embed(text: string): Promise<number[]> {
  const r = await fetch('http://localhost:11434/api/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', prompt: text }),
  });
  return (await r.json()).embedding;
}

async function search(vec: number[], k: number): Promise<Chunk[]> {
  // <=> = distance cosinus pgvector ; similarité = 1 - distance
  const res = await pool.query(
    `SELECT filename, content, 1 - (embedding <=> $1::vector) AS similarity
       FROM chunks
       ORDER BY embedding <=> $1::vector
       LIMIT $2`,
    [`[${vec.join(',')}]`, k],
  );
  return res.rows.map((r) => ({
    filename: r.filename,
    content: r.content,
    similarity: parseFloat(r.similarity),
  }));
}

// --- Contextualisation : question de suivi → question autonome ------------
async function condense(history: Turn[], question: string): Promise<string> {
  if (history.length === 0) return question; // rien à résoudre au 1er tour
  const res = await client.messages.create({
    model: 'claude-haiku-4-5',   // tâche simple → petit modèle, coût minimal
    max_tokens: 256,
    system:
      'Reformule la dernière question en UNE question autonome et complète, ' +
      'en intégrant le contexte de la conversation. Ne réponds pas, reformule seulement.',
    messages: [...history, { role: 'user', content: `Reformule : ${question}` }],
  });
  return res.content.find((b) => b.type === 'text')?.text ?? question;
}

// --- Grounding : contrat de refus + citations dans le system prompt -------
function buildSystemPrompt(context: string): string {
  return [
    'Tu es l\'assistant famille de TribuZen. Réponds en français, concis.',
    'RÈGLES STRICTES :',
    '1. Réponds UNIQUEMENT à partir du CONTEXTE ci-dessous. N\'invente aucune activité.',
    '2. Si le contexte ne répond pas, dis « Je n\'ai pas cette information dans le catalogue TribuZen. »',
    '3. Cite chaque suggestion : [source: nom_activité].',
    '=== CONTEXTE (catalogue récupéré) ===',
    context,
    '=== FIN DU CONTEXTE ===',
  ].join('\n');
}

// mémoire bornée : on garde les derniers tours (fenêtre glissante)
const trim = (h: Turn[]) => (h.length <= MAX_TURNS ? h : h.slice(-MAX_TURNS));

// --- Orchestrateur d'un tour : streame la réponse, retourne le texte complet
async function answer(question: string, history: Turn[]): Promise<string> {
  // (A) condenser puis (B-C) récupérer
  const standalone = await condense(history, question);
  const found = await search(await embed(standalone), 5);
  const chunks = found.filter((c) => c.similarity >= RELEVANCE_MIN);

  // (D) garde-fou : rien de pertinent → refus SANS appeler le LLM de génération
  if (chunks.length === 0) {
    const refus = 'Je n\'ai pas cette information dans le catalogue TribuZen.';
    output.write(refus + '\n');
    return refus;
  }

  // sources AVANT la réponse (l'UI afficherait un panneau ; ici, le terminal)
  output.write('  sources : ' + chunks.map((c) =>
    `${c.filename} (${(c.similarity * 100).toFixed(0)}%)`).join(', ') + '\n  ');

  // (E+F) génération streamée, ancrée ; question BRUTE (l'historique porte le fil)
  const system = buildSystemPrompt(chunks.map((c) => c.content).join('\n\n'));
  const stream = client.messages.stream({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    system,
    messages: [...trim(history), { role: 'user', content: question }],
  });

  let full = '';
  for await (const ev of stream) {
    if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
      output.write(ev.delta.text); // token par token au terminal
      full += ev.delta.text;
    }
  }
  output.write('\n');
  return full;
}

// --- Boucle de conversation ----------------------------------------------
async function main() {
  const rl = readline.createInterface({ input, output });
  const history: Turn[] = [];
  console.log('Assistant famille TribuZen (Ctrl+C pour quitter)\n');

  while (true) {
    const question = (await rl.question('vous > ')).trim();
    if (!question) continue;

    const reply = await answer(question, history); // streame déjà à l'écran

    // (G) mémoire : accumuler côté app (stateless API) + persister en base
    history.push({ role: 'user', content: question });
    history.push({ role: 'assistant', content: reply });
    await pool.query('INSERT INTO messages (role, content) VALUES ($1,$2),($3,$4)',
      ['user', question, 'assistant', reply]);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
```

**Pourquoi ce corrigé est correct :**
- **Mémoire vs API stateless** — `history` s'accumule côté app et repart entier via `...trim(history)`. `trim` le borne à 8 tours : pas de dépassement du context window.
- **Condensation** — on cherche avec `standalone` (résolu), on **génère** avec la question brute + l'historique. Séparer les deux est ce qui fait marcher « et s'il pleut ? ».
- **Garde-fou** — le seuil `RELEVANCE_MIN` coupe **avant** la génération : sur une question hors-catalogue, on ne paie pas Opus et on n'invente rien.
- **Grounding** — délimiteurs `=== CONTEXTE ===` : séparation données/instructions (contient une injection venue d'une fiche), contrat de refus explicite.
- **Streaming** — `messages.stream` + `text_delta` (module 04) ; les sources sont émises avant la réponse, comme le fera le flux SSE en prod.
- **Sécurité clé** — `new Anthropic()` lit `ANTHROPIC_API_KEY` de l'env ; aucune clé dans le code.

---

## Grille d'évaluation (exigeante)

| # | Critère | Rejet si… |
|---|---------|-----------|
| 1 | **Ingestion réelle** | la base est en mémoire / les 4 activités ne sont pas dans `chunks` (`count(*) != 4`) |
| 2 | **API stateless respectée** | l'historique n'est pas renvoyé (le tour 2 « oublie » le tour 1) |
| 3 | **Mémoire bornée** | pas de `trim` → l'historique grossit sans limite |
| 4 | **Condensation** | on embarque la question brute ; « et s'il pleut ? » ne récupère pas les activités intérieures |
| 5 | **Seuil de pertinence** | on génère même sans chunk pertinent (invention sur hors-catalogue) |
| 6 | **Refus câblé** | la question hors-catalogue produit une réponse inventée au lieu du refus |
| 7 | **Grounding délimité** | le contexte est collé sans délimiteurs / mélangé aux instructions |
| 8 | **Streaming** | la réponse s'affiche d'un bloc (pas de `text_delta`) |
| 9 | **Sources avant réponse** | aucune source affichée, ou après la réponse |
| 10 | **Citation dans la réponse** | aucune `[source: nom]` quand une activité est suggérée |
| 11 | **Persistance** | les tours ne sont pas écrits dans `messages` |
| 12 | **Sécurité clé** | une clé API en dur dans le code / committée |

**Seuil de réussite : 12/12.** C'est un projet — un critère raté = un pan de l'intégration qui manque.

---

## Coach — checkpoints en session (≥ 3)

Le coach interrompt et vérifie **en exécution réelle** (pas sur lecture de code) :

- **Checkpoint 1 — après le Jalon A (ingestion).** Le coach demande `SELECT filename FROM chunks;` en live. *Questions :* pourquoi 768 dimensions ? que se passe-t-il si tu changes de modèle d'embedding après ingestion (dois-tu ré-ingérer) ? Où est le titre de l'activité et pourquoi le garder ?
- **Checkpoint 2 — après le Jalon B (un tour).** Le coach pose une question **hors-catalogue** (« un bon resto japonais ? ») et observe. *Attendu :* refus, **sans** appel Opus. Si le bot invente → retour au seuil. *Question :* montre-moi la similarité du meilleur chunk sur cette question — pourquoi est-elle basse ?
- **Checkpoint 3 — après le Jalon C (conversation).** Le coach joue le scénario « sortie nature » puis « et s'il pleut ? ». *Attendu :* le 2ᵉ tour récupère les activités **intérieures**. Le coach demande d'**afficher la question condensée** (log temporaire) pour prouver que la condensation opère, puis fait 10 tours pour vérifier que l'historique reste borné à 8.
- **Checkpoint bonus — budget.** *Question ouverte :* à 50 tours et un catalogue de 10 000 activités, qu'est-ce qui casse en premier — la mémoire, le coût, ou la latence ? Que changes-tu (résumé d'historique, cache du préfixe, top-k plus petit) ?

Le coach **ne valide pas** sur « le code a l'air bon » : il exige les 4 cas limites de l'étape 9 démontrés à l'écran.

---

## Variante J+30 (fading)

**Même chatbot, sans rouvrir ce corrigé ni le module 15, avec 2 contraintes ajoutées :**

1. **Citations API native** — remplace le `[source: X]` prompt-based par la **Citations API** de Claude : passe chaque chunk comme un bloc `document` (`source: { type: 'text', media_type: 'text/plain', data }`, `title: filename`, `citations: { enabled: true }`), et exploite les `citations` (`char_location` → `cited_text`, `document_title`) des blocs `text` de la réponse pour afficher les passages **réellement** cités. En streaming, capte-les via les `citations_delta`.
2. **Mémoire par résumé** — au lieu d'une fenêtre glissante brute, quand l'historique dépasse 8 tours, **résume** les tours les plus anciens en un unique message de contexte (appel Haiku) que tu injectes en tête d'historique. La conversation doit rester cohérente au 20ᵉ tour.

**Critère de réussite :** le chatbot tourne en réel ; les citations pointent des passages exacts du catalogue (vérifiable), et le fil reste cohérent bien au-delà de 8 tours.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce lab devient le service `/api/chat` (le terminal → SSE) :

```
tribuzen/
  src/
    server/
      chat/
        chat.service.ts        ← answer() : condense → retrieve → stream (ce lab)
        chat.controller.ts      ← @Sse() : AsyncGenerator sources|token|done → text/event-stream
        condense.ts             ← contextualisation (Haiku)
        prompts.ts              ← buildSystemPrompt (grounding + refus)
      rag/                       ← embed + search pgvector (réutilisés des modules 11-14)
```

**Différences par rapport au lab :**
- Le terminal (`readline` / `process.stdout`) devient un **flux SSE** : `answer()` devient un `AsyncGenerator` qui `yield` `{ type: 'sources' | 'token' | 'done' }`, mappé par `@Sse()` (mécanique du module 04).
- L'historique vient de la table `messages` filtrée par `conversationId` (pas d'un tableau global) ; le seed markdown devient l'ingestion des vraies fiches d'activités.
- La clé API vient d'un gestionnaire de secrets (env de prod), jamais d'un `.env` committé.
- Le durcissement sécurité (injection, PII, cadre légal) est repris au **module 17** ; l'évaluation (grounding, hallucination, latence) au **module 16**.

**Commit cible :**
```
feat(chat): assistant famille RAG — mémoire, condensation, streaming SSE, citations, garde-fous
```
