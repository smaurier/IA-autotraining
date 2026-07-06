---
titre: RAG avancé — recherche hybride, reranking et contextual retrieval
cours: 18-ia
notions: ["recherche hybride (dense + BM25)", "Reciprocal Rank Fusion (RRF)", "reranking (cross-encoder)", "bi-encoder vs cross-encoder", "contextual retrieval (Anthropic)", "query rewriting / expansion", "chunking sémantique", "metadata filtering", "évaluation du retrieval (recall@k / precision@k / MRR)", "multi-hop retrieval"]
outcomes:
  - sait combiner recherche dense (pgvector) et lexicale (BM25) puis fusionner les rangs avec Reciprocal Rank Fusion
  - sait ajouter une étape de reranking cross-encoder pour trier les candidats par pertinence réelle
  - sait appliquer le contextual retrieval d'Anthropic (préfixe de contexte généré par Claude) pour réduire le taux d'échec du retrieval
  - sait réécrire et étendre une requête ambiguë (query rewriting / expansion) avant de chercher
  - sait mesurer la qualité du retrieval avec recall@k, precision@k et MRR sur un jeu de test annoté
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings, 12-llms-locaux-ollama, 13-rag-fondamental]
next: 15-chatbot-rag-projet
libs: ["@anthropic-ai/sdk", "pg"]
tribuzen: moteur de recherche de l'assistant famille TribuZen — retrieval hybride + reranking sur le catalogue d'activités (couche RAG avancée, au-dessus du RAG fondamental du module 13)
last-reviewed: 2026-07
---

# RAG avancé — recherche hybride, reranking et contextual retrieval

> **Outcomes — tu sauras FAIRE :** combiner recherche dense + BM25 avec RRF, ajouter un reranking cross-encoder, appliquer le contextual retrieval d'Anthropic, réécrire une requête ambiguë, et mesurer le gain avec recall@k / precision@k / MRR.
> **Difficulté :** :star::star::star::star:
>
> **Portée :** ce module part du RAG fondamental (module 13 : chunking, embeddings, pgvector, similarité cosinus) et le rend **fiable en production**. On garde la même stack (`pg` + pgvector, Claude via `@anthropic-ai/sdk`). GraphRAG et multi-modal sont mentionnés mais restent hors périmètre — le cœur ici est retrieval hybride + reranking + contextual retrieval.
>
> **Faits vérifiés :** les chiffres du contextual retrieval viennent de la publication Anthropic *Introducing Contextual Retrieval* (docs.anthropic.com / anthropic.com/news). Le pattern retrieve-then-rerank (bi-encoder → cross-encoder) est vérifié contre les sources listées en §7.

## 1. Cas concret d'abord

Le RAG fondamental de TribuZen (module 13) répond bien aux questions nettes : « activités nature autour de Lyon ». Mais l'assistant famille reçoit surtout des requêtes **ambiguës et familiales** :

```
Question parent : "un truc pour occuper les petits samedi sans se ruiner, il va pleuvoir"
```

Le RAG simple (recherche vectorielle seule, top-5) renvoie ceci :

```
RAG module 13 (dense-only, top-5)
├── [0.81] "Atelier poterie en intérieur, dès 4 ans, 8€/enfant"        ✅
├── [0.79] "Les bienfaits du plein air pour le développement..."       ❌ (pluie ignorée)
├── [0.78] "Randonnée cascades, prévoir de bonnes chaussures"          ❌ (extérieur)
├── [0.77] "Parc accrobranche — sensations en pleine nature"           ❌ (extérieur)
└── [0.74] "Ludothèque municipale, entrée libre le samedi"            ✅
```

Trois faits gâchent la réponse :

1. **« sans se ruiner »** est sémantique, mais **« gratuit / entrée libre / 8€ »** sont des tokens exacts que la recherche dense dilue. → besoin de **BM25** (lexical).
2. **« il va pleuvoir »** doit filtrer sur `indoor = true` — une **métadonnée**, pas du texte. → besoin de **metadata filtering**.
3. **« un truc pour occuper les petits »** est vague : « petits » = enfants ? bas âge ? → besoin de **query rewriting** avant de chercher, puis d'un **reranking** qui relit chaque candidat *avec* la question pour éliminer le bruit.

**Ce module transforme le retrieval de TribuZen en 4 couches empilables :**

1. **Recherche hybride** : dense (pgvector) + BM25, fusionnés par **RRF**.
2. **Reranking cross-encoder** : re-trier les ~20 candidats et garder les 5 vraiment pertinents.
3. **Contextual retrieval** (Anthropic) : enrichir chaque chunk d'un préfixe de contexte à l'indexation — baisse mesurée du taux d'échec.
4. **Query rewriting + metadata filtering** : nettoyer la requête et couper le hors-scope.

À la fin, on **mesure** le gain (recall@k, precision@k, MRR) au lieu de le supposer.

---

## 2. Théorie complète, concise

### 2.1 Pourquoi la recherche dense seule échoue

La recherche dense (embeddings + cosinus, module 13) capture le **sens** mais rate les **correspondances exactes** : un code produit, un prix, un nom propre, un acronyme. À l'inverse, la recherche **lexicale** trouve les termes exacts mais ignore les synonymes.

| Recherche | Force | Faiblesse |
|-----------|-------|-----------|
| Dense (embedding) | sens, synonymes, paraphrases | rate les mots-clés/nombres exacts |
| Lexicale (BM25) | correspondance exacte de termes | aveugle aux synonymes |
| **Hybride** | **couvre les deux** | **plus de pièces mobiles** |

### 2.2 BM25 : le score lexical

BM25 (Best Matching 25) est l'algorithme classique de la recherche plein-texte (Elasticsearch, Postgres `ts_rank`). Il score un document selon la **fréquence des termes de la requête** (TF), pondérée par leur **rareté globale** (IDF), avec deux garde-fous : saturation de la TF (`k1`, ~1,2–2,0) et normalisation par la longueur du document (`b`, ~0,75). Un terme rare qui apparaît souvent dans un document court score haut ; un mot fréquent partout compte peu.

En pratique, on ne réimplémente pas BM25 à la main en prod : **Postgres le fournit** via le full-text search (`tsvector` / `ts_rank_cd`). On l'active à côté de pgvector, sur la **même table**.

```sql
-- Colonne full-text à côté de l'embedding (même table que le module 13)
ALTER TABLE chunks ADD COLUMN ts tsvector
  GENERATED ALWAYS AS (to_tsvector('french', content)) STORED;
CREATE INDEX chunks_ts_idx  ON chunks USING GIN (ts);
CREATE INDEX chunks_vec_idx ON chunks USING hnsw (embedding vector_cosine_ops);
```

### 2.3 Fusionner les deux : Reciprocal Rank Fusion (RRF)

Problème : les scores dense (cosinus ∈ [-1, 1]) et BM25 (non borné) **ne sont pas comparables**. Les normaliser en min-max est fragile (sensible aux outliers). La solution robuste est **RRF** : on ignore les scores et on ne garde que le **rang** de chaque document dans chaque liste.

```
RRF(doc) = Σ  1 / (k + rang_liste(doc))          k ≈ 60 (constante d'amortissement)
         listes
```

Un document bien classé dans **plusieurs** listes remonte ; `k` évite qu'un rang 1 écrase tout. RRF ne demande aucune calibration entre systèmes — c'est le défaut recommandé.

```ts
type Ranked = { id: string; rank: number }; // rank 0-based, trié

function rrf(lists: Ranked[][], k = 60, topK = 20): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    for (const { id, rank } of list) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    }
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
```

### 2.4 Reranking : bi-encoder puis cross-encoder

La recherche hybride reste un **bi-encoder** : question et documents sont encodés **séparément**, puis comparés. C'est rapide (indexable) mais grossier. Le **reranking** ajoute une 2ᵉ passe avec un **cross-encoder** : question et candidat passent **ensemble** dans le modèle, qui lit la paire et sort un score de pertinence direct. Plus précis, mais impossible à pré-indexer (il faut un forward pass par paire) — donc on ne l'applique qu'aux ~20 candidats déjà retrouvés.

```
Étape 1 — bi-encoder (rapide, large)   Question ─encode→ q      } cosinus / BM25
                                       Doc      ─encode→ d      } → top ~20 candidats

Étape 2 — cross-encoder (lent, précis) [Question ⊕ Doc] ─encode→ score de pertinence
                                       → re-trier, garder top 5
```

C'est le pattern **retrieve-then-rerank** : le bi-encoder optimise le **recall** (ne rater aucun bon doc), le cross-encoder optimise la **precision** (bien trier ce qu'on a). En pratique on passe par un service de reranking (Cohere Rerank, Voyage, Jina) ou un cross-encoder local ; l'interface est toujours « (query, documents[]) → scores ».

```ts
// Interface de reranking — implémentée par un service (Cohere/Voyage/Jina) ou un modèle local
type Reranker = (
  query: string,
  docs: { id: string; content: string }[],
  topN: number,
) => Promise<{ id: string; score: number }[]>;

async function retrieveThenRerank(
  query: string,
  hybrid: (q: string, k: number) => Promise<{ id: string; content: string }[]>,
  rerank: Reranker,
  initialK = 20,
  finalK = 5,
) {
  const candidates = await hybrid(query, initialK); // large filet (recall)
  return rerank(query, candidates, finalK);         // tri fin (precision)
}
```

### 2.5 Contextual retrieval (Anthropic)

Un chunk isolé perd son contexte : « Il coûte 8 € et dure 2 h » ne dit pas de **quelle activité** on parle. À l'indexation, le contextual retrieval demande à Claude de **préfixer chaque chunk** d'un court contexte (50–100 tokens) qui le situe dans le document, **avant** de calculer l'embedding **et** l'index BM25.

Le prompt d'Anthropic : donner *« un contexte court et succinct pour situer ce chunk dans l'ensemble du document, aux fins d'améliorer la recherche »*. On le combine avec le prompt caching (module 04) pour ne payer le document entier qu'une fois par lot de chunks.

**Chiffres publiés par Anthropic** (taux d'échec du retrieval, plus bas = mieux, base 5,7 %) :

| Configuration | Taux d'échec | Réduction |
|---------------|-------------|-----------|
| Embeddings contextuels seuls | 3,7 % | −35 % |
| Embeddings contextuels + BM25 contextuel | 2,9 % | −49 % |
| + Reranking | 1,9 % | −67 % |

Anthropic estime le pré-traitement à ~**1,02 $ par million de tokens de document** grâce au prompt caching. La leçon : hybride + contextuel + reranking se **cumulent**.

```ts
// À l'indexation : générer le préfixe de contexte AVANT d'embedder/indexer
async function contextualize(fullDoc: string, chunk: string): Promise<string> {
  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 200,
    system: [
      { type: 'text', text: fullDoc, cache_control: { type: 'ephemeral' } }, // payé 1×/lot
    ],
    messages: [{
      role: 'user',
      content:
        `Voici un chunk du document ci-dessus :\n<chunk>${chunk}</chunk>\n` +
        `Donne un contexte court et succinct pour situer ce chunk dans l'ensemble ` +
        `du document, afin d'améliorer sa recherche. Réponds uniquement par ce contexte.`,
    }],
  });
  const ctx = res.content.find((b) => b.type === 'text')?.text ?? '';
  return `${ctx}\n\n${chunk}`; // ce texte enrichi est ce qu'on embed ET indexe en BM25
}
```

### 2.6 Query rewriting / expansion

Une requête utilisateur brute est souvent un mauvais point de départ. Deux techniques, appliquées **avant** le retrieval :

- **Rewriting** : réécrire la requête familière en requête de recherche nette (« un truc pour occuper les petits samedi sans se ruiner » → « activités enfants gratuites samedi »).
- **Expansion / multi-query** : générer N reformulations à angles différents, chercher chacune, fusionner (RRF). Couvre un vocabulaire plus large.

Variante connexe, **HyDE** (Hypothetical Document Embeddings) : demander au LLM d'écrire une *réponse hypothétique*, puis chercher avec l'embedding de cette réponse — utile pour les questions courtes/vagues, car un pseudo-document ressemble plus aux vrais documents qu'une question.

Coût : chaque technique ajoute ≥1 appel LLM par requête (latence + tokens). On les active **quand la mesure le justifie**, pas par défaut.

### 2.7 Chunking sémantique et metadata filtering

- **Chunking sémantique** : au lieu de couper tous les 500 tokens (chunking fixe du module 13), on coupe **aux ruptures de sens** — quand la similarité entre phrases consécutives chute sous un seuil. Les chunks respectent les frontières d'idées → moins de contexte tronqué.
- **Metadata filtering** : filtrer **avant ou pendant** la recherche sur des métadonnées structurées (`indoor`, `price`, `ageMin`, `city`). Dans Postgres, c'est un simple `WHERE` combiné au `ORDER BY embedding <=> $1` — le filtre coupe le hors-scope (ex. `indoor = true` s'il pleut) sans dépendre du texte.

```sql
SELECT id, content
FROM chunks
WHERE (metadata->>'indoor')::boolean = true          -- metadata filtering
  AND (metadata->>'price')::numeric  <= 10
ORDER BY embedding <=> $1                             -- distance cosinus pgvector
LIMIT 20;
```

### 2.8 Évaluer le retrieval (avant d'évaluer la réponse)

Impossible d'améliorer ce qu'on ne mesure pas. On évalue **le retrieval seul** (pas encore la réponse générée), sur un jeu de test où chaque question a ses chunks pertinents annotés (`relevant`) :

- **recall@k** : parmi les chunks pertinents, quelle fraction est dans le top-k ? (a-t-on **retrouvé** le bon ?)
- **precision@k** : parmi le top-k, quelle fraction est pertinente ? (combien de **bruit** ?)
- **MRR** (Mean Reciprocal Rank) : `1 / rang du 1ᵉʳ chunk pertinent`, moyenné — récompense le fait de mettre le bon résultat **en haut** (ce que vise le reranking).

```ts
function recallAtK(retrieved: string[], relevant: Set<string>, k: number): number {
  if (relevant.size === 0) return 1;
  const hits = retrieved.slice(0, k).filter((id) => relevant.has(id)).length;
  return hits / relevant.size;
}
function precisionAtK(retrieved: string[], relevant: Set<string>, k: number): number {
  const hits = retrieved.slice(0, k).filter((id) => relevant.has(id)).length;
  return hits / k;
}
function reciprocalRank(retrieved: string[], relevant: Set<string>): number {
  const i = retrieved.findIndex((id) => relevant.has(id));
  return i === -1 ? 0 : 1 / (i + 1);
}
```

### 2.9 Multi-hop retrieval

Certaines questions exigent **plusieurs sauts** : « Quelle activité recommandée par l'animateur qui gère l'atelier poterie ? » suppose de trouver d'abord *l'atelier poterie → son animateur*, puis *les activités qu'il recommande*. Une seule recherche ne suffit pas. Le pattern : **retrieve → générer une sous-question → re-retrieve**, en boucle (2–3 hops), jusqu'à avoir de quoi répondre. C'est là que le RAG rejoint les **agents** (module 06) : le LLM pilote plusieurs tours de retrieval au lieu d'un seul.

---

## 3. Worked examples

### Exemple 1 — Recherche hybride + reranking (résolution du cas concret)

On assemble : metadata filter → recherche dense (pgvector) + BM25 (Postgres FTS) → RRF → reranking. Une seule fonction, la stack du module 13.

```ts
import { Pool } from 'pg';

const pool = new Pool(); // lit PG* dans l'environnement

// 1. Recherche dense (pgvector) — bi-encoder, côté embedding
async function denseSearch(embedding: number[], k: number): Promise<Ranked[]> {
  const { rows } = await pool.query(
    `SELECT id FROM chunks
     WHERE (metadata->>'indoor')::boolean = true   -- metadata filtering (§2.7)
     ORDER BY embedding <=> $1                       -- distance cosinus
     LIMIT $2`,
    [JSON.stringify(embedding), k],
  );
  return rows.map((r, rank) => ({ id: r.id, rank }));
}

// 2. Recherche lexicale BM25 — via le full-text search Postgres
async function bm25Search(query: string, k: number): Promise<Ranked[]> {
  const { rows } = await pool.query(
    `SELECT id FROM chunks
     WHERE (metadata->>'indoor')::boolean = true
       AND ts @@ plainto_tsquery('french', $1)
     ORDER BY ts_rank_cd(ts, plainto_tsquery('french', $1)) DESC
     LIMIT $2`,
    [query, k],
  );
  return rows.map((r, rank) => ({ id: r.id, rank }));
}

// 3. Pipeline hybride complet
async function hybridRerankedSearch(
  query: string,
  embed: (t: string) => Promise<number[]>,
  rerank: Reranker,
): Promise<{ id: string; content: string; score: number }[]> {
  const qVec = await embed(query);

  // a. deux listes de rangs, en parallèle
  const [dense, lexical] = await Promise.all([
    denseSearch(qVec, 20),
    bm25Search(query, 20),
  ]);

  // b. fusion RRF (§2.3) — pas de calibration de scores
  const fused = rrf([dense, lexical], 60, 20);

  // c. charger le contenu des candidats fusionnés
  const { rows } = await pool.query(
    `SELECT id, content FROM chunks WHERE id = ANY($1)`,
    [fused.map((f) => f.id)],
  );
  const byId = new Map(rows.map((r) => [r.id, r.content]));
  const candidates = fused
    .map((f) => ({ id: f.id, content: byId.get(f.id) ?? '' }))
    .filter((c) => c.content);

  // d. reranking cross-encoder → top 5 (§2.4)
  const ranked = await rerank(query, candidates, 5);
  return ranked.map((r) => ({
    id: r.id,
    content: byId.get(r.id) ?? '',
    score: r.score,
  }));
}
```

Pas à pas : le `WHERE indoor = true` élimine l'accrobranche et la rando **avant** tout scoring ; BM25 fait remonter « entrée libre / 8€ » que le dense diluait ; RRF fusionne sans calibrer ; le reranker relit chaque candidat *avec* la question et pousse en tête les vrais « intérieur + petit prix + enfants ».

### Exemple 2 — Mesurer le gain hybride vs dense-only

On ne croit pas le pipeline sur parole : on le mesure sur un jeu de test annoté.

```ts
type TestCase = { query: string; relevant: string[] }; // chunks pertinents annotés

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
  return {
    recallAtK: recall / n,
    precisionAtK: precision / n,
    mrr: mrr / n,
  };
}

// Comparaison A/B : dense-only (module 13) vs hybride+rerank (module 14)
const before = await evalRetrieval(cases, (q) => denseOnlySearch(q));
const after  = await evalRetrieval(cases, (q) => hybridRerankedSearch(q, embed, rerank));
console.log('dense-only     ', before); // ex. { recallAtK: 0.62, precisionAtK: 0.48, mrr: 0.55 }
console.log('hybride+rerank ', after);  // recall et MRR attendus en hausse
```

> Les chiffres en commentaire sont **illustratifs** : la vérité, c'est ce que **ta** mesure renvoie sur **ton** corpus. La seule affirmation solide (source Anthropic) est la tendance : hybride + contextuel + reranking réduisent le taux d'échec, et se cumulent.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Normaliser dense et BM25 en min-max pour les additionner

```ts
// ❌ scores non comparables : cosinus ∈ [-1,1], BM25 non borné → un outlier écrase tout
const score = 0.7 * (cos / maxCos) + 0.3 * (bm25 / maxBm25);

// ✅ RRF : on fusionne les RANGS, pas les scores — aucune calibration
const fused = rrf([denseRanks, bm25Ranks], 60);
```

La min-max normalization est sensible au max (un seul document aberrant fausse toute l'échelle). RRF est robuste par construction : il ignore la magnitude des scores.

### PIÈGE #2 — Confondre reranking et retrieval

Le reranker ne **cherche** pas dans le corpus : il **re-trie** un petit ensemble déjà retrouvé. Si le bon chunk n'est pas dans les 20 candidats du bi-encoder, aucun reranker ne le fera apparaître. Le reranking améliore la **precision**, pas le **recall** — c'est le retrieval large (hybride, `initialK` élevé) qui garantit le recall.

### PIÈGE #3 — Appliquer le cross-encoder à tout le corpus

Un cross-encoder exige **un forward pass par paire (question, document)**. Le passer sur 100 000 chunks à chaque requête est impraticable (secondes à minutes). D'où les deux étapes : bi-encoder pour réduire à ~20, cross-encoder seulement ensuite.

### PIÈGE #4 — Embeder le chunk brut alors qu'on fait du contextual retrieval

Le contexte généré par Claude doit être **préfixé au chunk avant** de calculer l'embedding **et** l'index BM25 — c'est le texte enrichi qui est indexé des deux côtés. Si tu génères le contexte mais indexes toujours le chunk brut, tu paies les appels LLM pour zéro gain.

### PIÈGE #5 — Query rewriting qui perd les termes exacts

Réécrire « erreur PG-1042 » en « problème de connexion base de données » **détruit** le token exact dont BM25 a besoin. En expansion, **garde toujours la requête originale** dans le lot fusionné ; n'ajoute des reformulations qu'en plus, jamais à la place.

### PIÈGE #6 — Mesurer la réponse au lieu du retrieval

Si la réponse finale est mauvaise, la cause est soit le **retrieval** (mauvais chunks), soit la **génération** (bon contexte, mauvaise rédaction). Mesure d'abord le retrieval seul (recall@k / precision@k / MRR) : tant que le recall est bas, inutile de toucher au prompt de génération — le LLM n'a pas la bonne matière.

### PIÈGE #7 — Empiler toutes les techniques d'emblée

HyDE + multi-query + contextual + reranking = 3–4 appels LLM **par requête** (latence, coût). Commence par **hybride + reranking** (meilleur rapport effort/qualité), mesure, puis ajoute une technique **à la fois** en vérifiant le delta sur ton jeu de test.

---

## 5. Ancrage TribuZen

Ce module est la **couche RAG avancée** du moteur de recherche de l'assistant famille — elle se pose au-dessus du RAG fondamental (module 13) et alimente le chatbot du module 15.

- **Recherche hybride** — le catalogue TribuZen mêle sémantique (« sortie nature calme ») et exact (prix, tranche d'âge, code postal, nom d'un lieu). Dense seul rate les seconds ; on active BM25 (Postgres FTS) sur la **même table** `chunks` que pgvector, fusion RRF.
- **Metadata filtering** — `indoor`, `price`, `ageMin`, `city` sont des colonnes/métadonnées filtrées en `WHERE` : « il pleut » → `indoor = true`, « sans se ruiner » → `price <= 10`, avant tout scoring.
- **Reranking** — sur les 20 candidats fusionnés, un cross-encoder garde les 5 qui répondent vraiment à la demande familiale ambiguë. C'est l'étape qui fait passer l'assistant de « à peu près » à « juste ».
- **Contextual retrieval** — à l'ingestion du catalogue, chaque fiche activité est découpée puis chaque chunk préfixé d'un contexte généré par Claude (nom de l'activité, lieu, public) — le chunk « 8 €, 2 h » devient retrouvable.
- **Évaluation** — un jeu de ~20 questions familles annotées (recall@k / precision@k / MRR) valide chaque changement avant mise en prod ; c'est le socle de l'observabilité du module 16.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      rag/
        hybrid-search.ts     ← dense (pgvector) + BM25 (FTS) + RRF
        rerank.ts            ← client cross-encoder (Cohere/Voyage/local)
        contextualize.ts     ← préfixe de contexte Claude à l'ingestion
        retrieval.eval.ts    ← recall@k / precision@k / MRR sur jeu annoté
  db/
    migrations/
      add_fts_and_metadata.sql  ← colonne tsvector + index GIN/HNSW
```

---

## 6. Points clés

1. Dense capture le **sens**, BM25 les **termes exacts** ; la recherche **hybride** couvre les deux — indispensable dès qu'il y a des prix, codes ou noms propres.
2. **RRF** fusionne des listes en combinant les **rangs** (`1/(k+rang)`, k≈60), sans calibrer des scores non comparables. C'est le défaut robuste.
3. Le **retrieval** est un bi-encoder (rapide, large, vise le **recall**) ; le **reranking** un cross-encoder (lent, précis, vise la **precision**) appliqué aux ~20 candidats.
4. Un cross-encoder lit la paire (question, document) **ensemble** → score de pertinence direct, mais impossible à pré-indexer → réservé au re-tri d'un petit set.
5. **Contextual retrieval** (Anthropic) : préfixer chaque chunk d'un contexte généré par Claude avant d'indexer. Chiffres publiés : −35 % (embeddings ctx), −49 % (+ BM25 ctx), −67 % (+ reranking) de taux d'échec.
6. **Query rewriting/expansion** nettoie/élargit la requête avant de chercher ; garde toujours la requête originale et surveille le coût (≥1 appel LLM/requête).
7. **Chunking sémantique** coupe aux ruptures de sens ; **metadata filtering** coupe le hors-scope via un `WHERE` structuré.
8. On mesure le **retrieval seul** : recall@k (a-t-on trouvé ?), precision@k (combien de bruit ?), MRR (le bon est-il en haut ?) — avant d'accuser la génération.
9. **Multi-hop** : plusieurs tours retrieve→sous-question→re-retrieve pour les questions à sauts ; c'est le pont vers les agents (module 06).
10. Ordre de déploiement : **hybride + reranking d'abord**, mesurer, puis une technique à la fois — jamais tout empilé à l'aveugle.

---

## 7. Seeds Anki

```
Pourquoi combiner recherche dense et BM25 dans un RAG ?|Dense (embeddings) capture le sens et les synonymes mais rate les termes/nombres exacts ; BM25 (lexical) fait l'inverse. La recherche hybride couvre les deux, essentielle dès qu'il y a prix, codes d'erreur ou noms propres.
Qu'est-ce que Reciprocal Rank Fusion (RRF) et pourquoi l'utiliser ?|Une fusion de listes qui somme 1/(k+rang) de chaque doc sur toutes les listes (k≈60), en ignorant les scores bruts. Utile car cosinus (∈[-1,1]) et BM25 (non borné) ne sont pas comparables ; RRF fusionne les rangs, robuste sans calibration.
Différence entre bi-encoder et cross-encoder en RAG ?|Bi-encoder encode question et doc séparément (rapide, indexable → retrieval large, vise le recall). Cross-encoder encode la paire (question, doc) ensemble → score de pertinence direct (lent, non indexable → reranking d'un petit set, vise la precision).
Le reranking peut-il améliorer le recall d'un RAG ?|Non. Le reranker re-trie seulement les candidats déjà retrouvés ; si le bon chunk n'est pas dans le top-20 du bi-encoder, il n'apparaîtra jamais. Le reranking améliore la precision ; le recall dépend du retrieval large (hybride, initialK élevé).
Qu'est-ce que le contextual retrieval d'Anthropic ?|À l'indexation, Claude génère un court contexte (50-100 tokens) préfixé à chaque chunk avant de calculer embedding ET index BM25, pour situer le chunk dans son document. Réductions publiées du taux d'échec : -35% (embeddings ctx), -49% (+BM25 ctx), -67% (+reranking).
recall@k vs precision@k vs MRR ?|recall@k = fraction des chunks pertinents présents dans le top-k (a-t-on trouvé ?). precision@k = fraction du top-k qui est pertinente (combien de bruit ?). MRR = moyenne de 1/rang du 1er chunk pertinent (le bon est-il en haut ?).
Pourquoi ne pas appliquer un cross-encoder à tout le corpus ?|Il exige un forward pass par paire (question, doc) : sur 100k chunks à chaque requête, c'est des secondes à minutes. D'où les 2 étapes : bi-encoder pour réduire à ~20 candidats, cross-encoder seulement ensuite.
Piège du query rewriting sur une requête à termes exacts ?|Réécrire "erreur PG-1042" en "problème de connexion" détruit le token exact dont BM25 a besoin. En expansion, garder toujours la requête originale dans le lot fusionné et n'ajouter les reformulations qu'en plus, jamais à la place.
Qu'est-ce que le multi-hop retrieval ?|Un enchaînement retrieve → générer une sous-question → re-retrieve (2-3 hops) pour les questions à plusieurs sauts (A→B puis B→C). Le LLM pilote plusieurs tours de recherche — c'est le pont entre RAG et agents.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-14-rag-avance/README.md`. Améliorer le RAG du module 13 avec recherche hybride (dense + BM25/RRF) + reranking, **mesurer** le gain (recall@k / precision@k / MRR) sur un jeu annoté — vraie stack `pg` + pgvector + `@anthropic-ai/sdk`, corrigé commenté, grille + coach + variante J+30.
