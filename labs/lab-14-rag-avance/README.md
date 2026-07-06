# Lab 14 — RAG avancé : hybride + reranking, mesuré

> **Outcome :** à la fin, tu sais transformer le RAG dense-only du module 13 en RAG **hybride (dense + BM25/RRF) + reranking**, et **prouver le gain** avec recall@k / precision@k / MRR sur un jeu de test annoté.
> **Vrai outil :** Postgres + `pgvector` (via Docker Compose), client `pg` en TypeScript, embeddings (Ollama `nomic-embed-text` ou `@anthropic-ai/sdk`), un reranker (Cohere/Voyage/Jina **ou** un rerank LLM via Claude). Node 20+, `tsx`. Zéro harnais simulé.
> **Feedback :** le coach valide en session (exécution réelle observée, chiffres avant/après affichés) — pas de test-runner auto-correcteur.

---

## Énoncé

Tu pars du RAG **fondamental** du module 13 (chunking + embeddings + pgvector + recherche cosinus) et tu l'améliores. Le corpus : le **catalogue d'activités TribuZen** (fiches avec `content`, et métadonnées `indoor`, `price`, `ageMin`, `city`).

Une requête famille ambiguë sert de fil rouge :

```
"un truc pour occuper les petits samedi sans se ruiner, il va pleuvoir"
```

Cahier des charges **exact** :

1. **Ajouter BM25** à la table `chunks` existante : colonne `tsvector` (`to_tsvector('french', content)`) + index GIN, à côté de l'index HNSW pgvector.
2. **Implémenter la recherche hybride** : `denseSearch` (pgvector, distance cosinus) **et** `bm25Search` (`ts_rank_cd` + `plainto_tsquery`), chacune top-20, avec **metadata filtering** (`indoor = true`, `price <= 10`).
3. **Fusionner par RRF** (`1/(k+rang)`, k=60) — pas de min-max sur les scores bruts.
4. **Ajouter un reranking** : sur les 20 candidats fusionnés, re-trier avec un cross-encoder (service de rerank) **ou** un rerank LLM via Claude, garder le top-5.
5. **Mesurer** : sur un jeu de ≥10 questions annotées (chunks pertinents connus), calculer **recall@5, precision@5, MRR** pour deux pipelines — `dense-only` (module 13) et `hybride+rerank` (module 14) — et **afficher le tableau comparatif**.
6. **(Bonus)** ajouter le **contextual retrieval** d'Anthropic à l'ingestion (préfixe de contexte Claude + prompt caching) et re-mesurer.

**Pré-requis d'environnement :**

```bash
# docker-compose.yml : Postgres avec l'extension pgvector (image pgvector/pgvector)
docker compose up -d
npm install pg @anthropic-ai/sdk
# .env (git-ignoré) — NE JAMAIS committer de vraie clé
# ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
# COHERE_API_KEY=<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>   # si reranker Cohere
# PGHOST / PGUSER / PGPASSWORD / PGDATABASE
```

**Pas de gap-fill** — tu écris les fichiers complets à partir du starter minimal.

### Starter minimal

```sql
-- migrations/add_fts.sql — à appliquer sur la table chunks du module 13
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS ts tsvector
  GENERATED ALWAYS AS (to_tsvector('french', content)) STORED;
CREATE INDEX IF NOT EXISTS chunks_ts_idx ON chunks USING GIN (ts);
-- (l'index HNSW sur embedding vient du module 13)
```

```ts
// rag-avance.ts — starter
import { Pool } from 'pg';
const pool = new Pool(); // lit PG* dans l'environnement

type Ranked = { id: string; rank: number };

// TODO 1 : denseSearch(embedding, k) -> Ranked[]  (pgvector, WHERE metadata + ORDER BY <=>)
// TODO 2 : bm25Search(query, k)      -> Ranked[]  (ts @@ plainto_tsquery + ts_rank_cd)
// TODO 3 : rrf(lists, k=60, topK)    -> { id, score }[]
// TODO 4 : rerank(query, docs, topN) -> { id, score }[]  (Cohere/Voyage OU rerank LLM Claude)
// TODO 5 : hybridRerankedSearch(query) : dense+bm25 -> rrf -> charge contenu -> rerank
// TODO 6 : evalRetrieval(cases, search, k) : recall@k / precision@k / MRR

async function main() {
  const q = 'un truc pour occuper les petits samedi sans se ruiner, il va pleuvoir';
  // comparer dense-only vs hybride+rerank sur le jeu annoté, afficher le tableau
}
main().catch(console.error);
```

Lance avec `npx tsx rag-avance.ts` et lis le tableau avant/après au terminal.

---

## Étapes (en friction)

1. **Migre la table** — applique `add_fts.sql` ; vérifie `\d chunks` : colonne `ts` + index GIN présents.
2. **Écris `denseSearch`** — `ORDER BY embedding <=> $1 LIMIT 20`, avec le `WHERE` metadata (`indoor`, `price`). Renvoie les rangs (index dans le résultat).
3. **Écris `bm25Search`** — `WHERE ts @@ plainto_tsquery('french', $1) ORDER BY ts_rank_cd(...) DESC`, même `WHERE` metadata. Renvoie les rangs.
4. **Écris `rrf`** — somme `1/(k+rang+1)` par id sur les deux listes, trie décroissant, coupe à 20.
5. **Écris `rerank`** — soit un appel au service de rerank (POST query + documents), soit un rerank LLM : demander à Claude de noter chaque candidat de 0 à 10 vs la question, parser le JSON, trier. Garde top-5.
6. **Assemble `hybridRerankedSearch`** — embed la requête, lance dense+bm25 en parallèle, RRF, recharge le `content` des 20 fusionnés, rerank → top-5.
7. **Construis le jeu de test** — ≥10 questions familles, chacune avec la liste des `id` de chunks réellement pertinents (annotés à la main).
8. **Écris `evalRetrieval`** — moyenne recall@5 / precision@5 / MRR sur le jeu, pour une fonction de recherche donnée.
9. **Compare** — exécute `evalRetrieval` sur `dense-only` (module 13) **et** `hybride+rerank`, affiche le tableau. Vérifie que recall et MRR montent.
10. **Cas limites** — requête à terme exact (« entrée libre », « PG-1042 ») : sans BM25 elle rate, avec elle remonte. Requête sans besoin de filtre : le pipeline reste correct. **(Bonus)** branche le contextual retrieval et re-mesure.

---

## Corrigé complet commenté

```ts
// rag-avance.ts — corrigé
import { Pool } from 'pg';
import Anthropic from '@anthropic-ai/sdk';

const pool = new Pool();          // lit PGHOST/PGUSER/PGPASSWORD/PGDATABASE
const client = new Anthropic();   // lit ANTHROPIC_API_KEY (pour l'embed et/ou le rerank LLM)

type Ranked = { id: string; rank: number };

// ---- embeddings : ici via Ollama nomic-embed-text (comme au module 13) ----
async function embed(text: string): Promise<number[]> {
  const res = await fetch('http://localhost:11434/api/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', prompt: text }),
  });
  return (await res.json()).embedding as number[];
}

// ---- 1. recherche dense (pgvector) : bi-encoder cote embedding ----
async function denseSearch(embedding: number[], k: number): Promise<Ranked[]> {
  const { rows } = await pool.query(
    `SELECT id FROM chunks
     WHERE (metadata->>'indoor')::boolean = true   -- metadata filtering : il pleut
       AND (metadata->>'price')::numeric <= 10      -- sans se ruiner
     ORDER BY embedding <=> $1                        -- distance cosinus pgvector
     LIMIT $2`,
    [JSON.stringify(embedding), k],
  );
  // le rang = position dans la liste triee (0-based)
  return rows.map((r, rank) => ({ id: r.id, rank }));
}

// ---- 2. recherche lexicale BM25 (Postgres full-text) ----
async function bm25Search(query: string, k: number): Promise<Ranked[]> {
  const { rows } = await pool.query(
    `SELECT id FROM chunks
     WHERE (metadata->>'indoor')::boolean = true
       AND (metadata->>'price')::numeric <= 10
       AND ts @@ plainto_tsquery('french', $1)       -- match lexical
     ORDER BY ts_rank_cd(ts, plainto_tsquery('french', $1)) DESC
     LIMIT $2`,
    [query, k],
  );
  return rows.map((r, rank) => ({ id: r.id, rank }));
}

// ---- 3. Reciprocal Rank Fusion : on fusionne les RANGS, pas les scores ----
function rrf(lists: Ranked[][], k = 60, topK = 20): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    for (const { id, rank } of list) {
      // +1 car rank est 0-based ; k amortit l'avantage du rang 1
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    }
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

// ---- 4. reranking : ici un rerank LLM via Claude (cross-encoder-like) ----
//     En prod on preferera un service dedie (Cohere/Voyage/Jina), meme interface.
async function rerank(
  query: string,
  docs: { id: string; content: string }[],
  topN: number,
): Promise<{ id: string; score: number }[]> {
  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1000,
    system: 'Tu es un juge de pertinence documentaire. Réponds UNIQUEMENT en JSON.',
    messages: [{
      role: 'user',
      content:
        `Question : "${query}"\n\n` +
        docs.map((d, i) => `Doc ${i} : ${d.content.slice(0, 300)}`).join('\n\n') +
        `\n\nNote la pertinence de chaque doc de 0 a 10 vis-a-vis de la question. ` +
        `Reponds par un tableau JSON : [{"i":0,"score":8}, ...]`,
    }],
  });
  const text = res.content.find((b) => b.type === 'text')?.text ?? '[]';
  const scored = JSON.parse(text) as { i: number; score: number }[];
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map((s) => ({ id: docs[s.i].id, score: s.score / 10 }));
}

// ---- 5. pipeline hybride complet : dense + bm25 -> RRF -> rerank ----
async function hybridRerankedSearch(query: string): Promise<{ id: string }[]> {
  const qVec = await embed(query);
  const [dense, lexical] = await Promise.all([
    denseSearch(qVec, 20),
    bm25Search(query, 20),
  ]);
  const fused = rrf([dense, lexical], 60, 20);       // recall large

  const { rows } = await pool.query(
    `SELECT id, content FROM chunks WHERE id = ANY($1)`,
    [fused.map((f) => f.id)],
  );
  const byId = new Map<string, string>(rows.map((r) => [r.id, r.content]));
  const candidates = fused
    .map((f) => ({ id: f.id, content: byId.get(f.id) ?? '' }))
    .filter((c) => c.content);

  return rerank(query, candidates, 5);               // precision fine
}

// baseline module 13 : dense seul, sans metadata filter ni bm25 ni rerank
async function denseOnlySearch(query: string): Promise<{ id: string }[]> {
  const qVec = await embed(query);
  const { rows } = await pool.query(
    `SELECT id FROM chunks ORDER BY embedding <=> $1 LIMIT 5`,
    [JSON.stringify(qVec)],
  );
  return rows.map((r) => ({ id: r.id }));
}

// ---- 6. metriques de retrieval ----
function recallAtK(ids: string[], rel: Set<string>, k: number): number {
  if (rel.size === 0) return 1;
  return ids.slice(0, k).filter((id) => rel.has(id)).length / rel.size;
}
function precisionAtK(ids: string[], rel: Set<string>, k: number): number {
  return ids.slice(0, k).filter((id) => rel.has(id)).length / k;
}
function reciprocalRank(ids: string[], rel: Set<string>): number {
  const i = ids.findIndex((id) => rel.has(id));
  return i === -1 ? 0 : 1 / (i + 1);
}

type TestCase = { query: string; relevant: string[] };

async function evalRetrieval(
  cases: TestCase[],
  search: (q: string) => Promise<{ id: string }[]>,
  k = 5,
) {
  let recall = 0, precision = 0, mrr = 0;
  for (const tc of cases) {
    const ids = (await search(tc.query)).map((r) => r.id);
    const rel = new Set(tc.relevant);
    recall += recallAtK(ids, rel, k);
    precision += precisionAtK(ids, rel, k);
    mrr += reciprocalRank(ids, rel);
  }
  const n = cases.length;
  return { recallAtK: recall / n, precisionAtK: precision / n, mrr: mrr / n };
}

// ---- comparaison A/B ----
async function main() {
  // jeu de test annote a la main sur TON corpus (les id doivent exister en base)
  const cases: TestCase[] = [
    { query: 'un truc pour occuper les petits samedi sans se ruiner, il va pleuvoir',
      relevant: ['c-poterie', 'c-ludotheque'] },
    { query: 'sortie nature gratuite en famille', relevant: ['c-parc', 'c-cascades'] },
    { query: 'activite interieure entree libre', relevant: ['c-ludotheque', 'c-mediatheque'] },
    // ... >= 10 cas au total
  ];

  const before = await evalRetrieval(cases, denseOnlySearch);
  const after  = await evalRetrieval(cases, hybridRerankedSearch);

  console.table({
    'dense-only (M13)':     before,
    'hybride+rerank (M14)': after,
  });
  await pool.end();
}
main().catch(console.error);
```

**Pourquoi ce corrigé est correct :**
- **RRF fusionne des rangs**, pas des scores : on évite le piège du min-max entre cosinus (borné) et BM25 (non borné). `k=60` amortit l'avantage du rang 1.
- Le `WHERE` metadata (`indoor`, `price`) coupe le hors-scope **avant** le scoring, dans les deux recherches — pas de post-filtrage qui viderait le top-k.
- Le **retrieval large** (`initialK=20` fusionné) protège le **recall** ; le **rerank** ne touche que la **precision** en re-triant ce set. Reranker un top-5 perdrait des bons chunks.
- Le rerank LLM est un **substitut pédagogique** au cross-encoder : même contrat (query, docs → scores). En prod, on branche Cohere/Voyage/Jina sans changer `hybridRerankedSearch`.
- On **mesure** au lieu d'affirmer : `console.table` montre recall/precision/MRR avant/après. La décision d'activer une technique se prend sur ces chiffres, pas au feeling.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — sans rouvrir ce corrigé ni le module 14, **en 40 minutes** :

1. Ajoute le **contextual retrieval** d'Anthropic à l'ingestion : pour chaque chunk, génère un préfixe de contexte via Claude (document complet en `system` avec `cache_control: { type: 'ephemeral' }`), stocke le texte enrichi, ré-embed **et** ré-indexe BM25. Re-mesure : le recall doit encore monter.
2. Remplace le rerank LLM par un **vrai service de rerank** (Cohere/Voyage/Jina) sans changer la signature de `rerank` ni `hybridRerankedSearch`.
3. Ajoute une **3ᵉ ligne** au tableau (`hybride+rerank+contextual`) et commente : quelle couche a apporté le plus gros gain sur **ton** corpus ?

**Critère de réussite :** les trois pipelines tournent en réel, le tableau comparatif s'affiche, et tu peux justifier (chiffres à l'appui) quelle technique ajouter en priorité.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce lab devient la couche RAG avancée du moteur de recherche de l'assistant :

```
tribuzen/
  src/
    server/
      rag/
        hybrid-search.ts     ← dense (pgvector) + BM25 (FTS) + RRF
        rerank.ts            ← client cross-encoder (Cohere/Voyage) — interface stable
        contextualize.ts     ← prefixe de contexte Claude a l'ingestion (prompt caching)
        retrieval.eval.ts    ← recall@k / precision@k / MRR sur jeu annote
  db/
    migrations/
      add_fts_and_metadata.sql
```

**Différences par rapport au lab :**

- Le corpus vient de la **vraie base d'activités** (ingestion Prisma/SQL), pas de fixtures.
- Le rerank passe par un **service dédié** (Cohere/Voyage/Jina) avec clé en gestionnaire de secrets — le lab utilise un rerank LLM Claude pour rester autonome.
- Le jeu de test annoté devient un **fichier versionné** rejoué en CI (base de l'observabilité du module 16).
- Le pipeline est appelé par le **chatbot RAG** du module 15 (conversation multi-tours + streaming SSE).

**Commit cible :**
```
feat(rag): retrieval hybride (pgvector + BM25/RRF) + reranking, mesure (recall/precision/MRR)
```
