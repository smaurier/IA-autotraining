---
titre: RAG fondamental — ancrer Claude sur tes propres données
cours: 18-ia
notions: ["RAG (Retrieval-Augmented Generation)", "hallucination et données privées ou fraîches", "pipeline d'indexation (chunk puis embed puis store)", "pipeline de requête (embed puis retrieve puis augment puis generate)", "vector store (pgvector)", "chunking et overlap", "top-k et seuil de similarité", "similarité cosinus (opérateur <=>)", "prompt augmenté et ancrage anti-hallucination", "limites du RAG fondamental"]
outcomes:
  - sait expliquer pourquoi le RAG résout l'hallucination et l'accès aux données privées ou fraîches
  - sait décrire le pipeline d'indexation (chunk, embed, store) et le pipeline de requête (embed, retrieve, augment, generate)
  - sait créer une table pgvector, un index HNSW cosinus et une requête top-k
  - sait construire un prompt augmenté qui force Claude à répondre depuis le contexte récupéré
  - sait nommer les limites du RAG fondamental qui motivent le module 14
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings, 12-llms-locaux-ollama]
next: 14-rag-avance
libs: ["@anthropic-ai/sdk", "pg"]
tribuzen: assistant famille TribuZen — RAG sur le catalogue d'activités (indexation pgvector + requête augmentée Claude)
last-reviewed: 2026-07
---

# RAG fondamental — ancrer Claude sur tes propres données

> **Outcomes — tu sauras FAIRE :** expliquer pourquoi le RAG existe (hallucination, données privées/fraîches), décrire les deux pipelines (indexation + requête), créer un vector store pgvector avec index cosinus, écrire une requête top-k, et construire un prompt augmenté qui ancre Claude sur le contexte récupéré.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module construit un RAG **minimal mais réel de bout en bout** — chunk, embed, store (pgvector), retrieve, augment, generate (Claude). Le hybrid search, le reranking, le parent-child chunking et l'évaluation RAGAS sont le sujet du **module 14 (rag-avancé)**. La conversation multi-tours et le streaming SSE sont le **module 15**.
>
> **Faits vérifiés** (WebFetch, juillet 2026) : Anthropic **ne fournit pas** de modèle d'embedding et recommande officiellement **Voyage AI** ([docs](https://platform.claude.com/docs/en/docs/build-with-claude/embeddings)). Ici on embed en **local avec Ollama** (`nomic-embed-text`, prérequis du module 12) pour rester gratuit et hors-ligne ; Voyage est signalé comme l'option production. pgvector : opérateur cosinus `<=>`, index HNSW `vector_cosine_ops` ([github](https://github.com/pgvector/pgvector)).

## 1. Cas concret d'abord

Dans TribuZen, un parent tape dans l'assistant :

> « Quelles sorties nature pas chères ce week-end ? »

Ton endpoint `/api/assistant` (module 04) envoie ça direct à Claude. Réponse obtenue :

```text
Je vous suggère "Balade des Cascades de Vaux" (gratuit) et le
"Parc animalier de la Forêt Verte" (5 €/enfant), ouverts ce week-end.
```

**Problème :** ces deux activités **n'existent pas** dans le catalogue TribuZen. Claude a produit une réponse plausible et bien rédigée — mais **inventée**. C'est une hallucination : le modèle n'a jamais vu ta base d'activités, il comble le vide avec du vraisemblable.

Or TribuZen a une vraie table `activities` en base :

| id | name | category | price_eur | indoor |
|----|------|----------|-----------|--------|
| a1 | Sentier des Trois Lacs | nature | 0 | false |
| a2 | Accrobranche du Bois Joli | nature | 18 | false |
| a3 | Musée des Sciences | culture | 8 | true |
| a4 | Cascade du Moulin (rando) | nature | 0 | false |
| a5 | Ferme pédagogique | nature | 4 | false |

La question du parent — « sorties **nature** **pas chères** » — a une **vraie** réponse : a1, a4 (gratuit) et a5 (4 €). Il faut donc, **avant** d'appeler Claude, aller **chercher** dans la base les activités pertinentes, puis les **injecter** dans le prompt. Claude ne « connaît » plus les activités : il les **lit** dans le contexte fourni.

C'est exactement ça, le RAG : **Retrieval** (chercher les bonnes activités) → **Augmented** (les coller dans le prompt) → **Generation** (Claude rédige à partir d'elles, uniquement).

Ce module construit ce pipeline complet. À la fin, la même question renverra les vraies activités a1/a4/a5, avec leurs vrais prix, et rien d'inventé.

---

## 2. Théorie complète, concise

### 2.1 Pourquoi le RAG — trois trous que le modèle ne peut pas combler seul

Un LLM ne connaît que ce qu'il a vu à l'entraînement. Il lui manque, structurellement :

1. **Tes données privées** — le catalogue TribuZen, les préférences des familles, l'historique. Rien de tout ça n'est dans les poids du modèle.
2. **Les données fraîches** — tout ce qui a changé après la date de coupure d'entraînement (nouvelles activités, prix mis à jour).
3. **La vérifiabilité** — sans source, tu ne peux pas savoir si une affirmation est réelle ou hallucinée.

Le RAG répond aux trois en **fournissant les données au moment de la requête**, avec leurs sources, sans réentraîner le modèle.

> **Analogie :** un excellent développeur qui arrive dans ta boîte connaît TypeScript par cœur mais ignore ton produit. Tu ne le renvoies pas à l'école (fine-tuning, lent et coûteux) : tu lui **donnes accès au wiki** et il répond en le lisant. Le RAG, c'est le wiki branché sur le prompt.

**Pourquoi pas tout mettre dans le prompt ?** Pour 5 activités, on pourrait. Pour 10 000, non : la fenêtre de contexte a une limite, chaque token coûte, et noyer Claude sous 10 000 activités dégrade la réponse (bruit). Le RAG **sélectionne** les quelques passages pertinents.

| Approche | Données fraîches | Coût | Complexité |
|----------|------------------|------|------------|
| Tout dans le prompt | oui | élevé (tokens) | faible mais ne passe pas à l'échelle |
| Fine-tuning | non (figé au ré-entraînement) | élevé (entraînement) | élevée |
| **RAG** | **oui (au moment de la requête)** | **maîtrisé** | **moyenne** |

### 2.2 Les deux pipelines

Le RAG se découpe en deux temps **distincts**, qui ne tournent pas au même moment.

**Pipeline d'indexation** (offline, une fois / à chaque mise à jour du catalogue) :

```text
Documents ──chunk──> morceaux ──embed──> vecteurs ──store──> vector store
```

**Pipeline de requête** (online, à chaque question) :

```text
Question ──embed──> vecteur ──retrieve──> top-k chunks ──augment──> prompt ──generate──> Claude
```

Le point commun : le **même modèle d'embedding** transforme documents ET question dans le même espace vectoriel. C'est ce qui permet de comparer « sorties nature pas chères » à des fiches d'activités par proximité de sens.

### 2.3 Chunking — découper avant d'embedder

On n'embed pas un document de 50 pages d'un bloc : le vecteur résultant est une bouillie moyenne, imprécise. On **découpe** en morceaux (chunks) autonomes.

- **Trop petit** (100 tokens) → chunk ciblé mais sans contexte, phrases coupées.
- **Trop grand** (2000 tokens) → beaucoup de bruit dilué, un seul chunk répond à trop de questions.
- **Zone utile** : ~300–800 tokens, avec **10–20 % d'overlap** (chevauchement) pour ne pas couper une info à la frontière.

Pour TribuZen, chaque activité est **déjà** une unité sémantique naturelle : **une activité = un chunk**. On n'a donc pas de découpage agressif à faire — juste sérialiser la fiche en un texte lisible avant de l'embedder :

```ts
function activityToText(a: Activity): string {
  const prix = a.price_eur === 0 ? 'gratuit' : `${a.price_eur} €`;
  const lieu = a.indoor ? 'intérieur' : 'extérieur';
  return `${a.name}. Catégorie : ${a.category}. Prix : ${prix}. ${lieu}.`;
}
```

> **Règle :** chunke sur les frontières **sémantiques** du domaine (une activité, une section, un article), pas sur un nombre de caractères arbitraire, quand le domaine te les offre. Les stratégies génériques (fixed-size, recursive, semantic) sont pour le texte non structuré — vues au module 14.

### 2.4 Embeddings — texte vers vecteur

Un embedding est un vecteur (liste de nombres) qui capture le **sens**. Deux textes proches par le sens ont des vecteurs proches (module 11). On embed avec Ollama en local :

```ts
// Ollama : POST /api/embed — modèle nomic-embed-text (768 dimensions)
async function embed(text: string): Promise<number[]> {
  const res = await fetch('http://localhost:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', input: text }),
  });
  if (!res.ok) throw new Error(`Embed échoué : ${res.status}`);
  const data = (await res.json()) as { embeddings: number[][] };
  return data.embeddings[0]; // /api/embed renvoie un tableau de vecteurs
}
```

> **Invariant absolu :** le **même** modèle d'embedding doit servir à l'indexation ET à la requête. Deux modèles produisent des espaces vectoriels incomparables — la recherche renverrait n'importe quoi. Change de modèle = ré-indexe tout.

> **Production :** Anthropic ne fournit pas d'embeddings et recommande **Voyage AI** (`voyage-4`, 1024 dims, endpoint `https://api.voyageai.com/v1/embeddings`, clé `VOYAGE_API_KEY`). L'interface est la même (texte → vecteur) : seul le `embed()` change. Ici on reste sur Ollama pour un lab gratuit et hors-ligne.

### 2.5 Vector store — pgvector

On stocke les vecteurs dans Postgres via l'extension **pgvector**, aux côtés du texte et des métadonnées. Pas de base spécialisée : TribuZen a déjà Postgres.

```sql
-- Activer l'extension (une fois par base)
CREATE EXTENSION IF NOT EXISTS vector;

-- Table : le texte, ses métadonnées, et son vecteur (768 dims = nomic-embed-text)
CREATE TABLE activity_chunks (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id TEXT NOT NULL,
  content    TEXT NOT NULL,
  embedding  vector(768) NOT NULL
);

-- Index HNSW pour la recherche approx. rapide, distance cosinus
CREATE INDEX ON activity_chunks
  USING hnsw (embedding vector_cosine_ops);
```

pgvector fournit trois opérateurs de distance :

| Opérateur | Distance | Usage |
|-----------|----------|-------|
| `<->` | L2 (euclidienne) | vecteurs non normalisés |
| `<=>` | **cosinus** | **RAG (recommandé)** — compare le sens, pas la magnitude |
| `<#>` | produit interne négatif | vecteurs normalisés, perf |

On utilise `<=>`. Il renvoie une **distance** (0 = identique) ; la **similarité** est `1 - (embedding <=> query)`.

### 2.6 Retrieval — top-k et seuil

La requête embed la question, puis demande à pgvector les **k plus proches** :

```sql
-- $1 = vecteur de la question (ex: '[0.12, -0.03, ...]')
SELECT activity_id, content,
       1 - (embedding <=> $1::vector) AS similarity
FROM activity_chunks
ORDER BY embedding <=> $1::vector   -- distance croissante = plus proche d'abord
LIMIT 5;                            -- top-k
```

> **Piège d'index :** pgvector n'utilise l'index HNSW que si tu **ORDER BY l'opérateur de distance** ET que tu poses un `LIMIT`. Un `WHERE similarity > 0.5` seul ne l'utilise pas.

- **top-k** : nombre de chunks renvoyés. Départ : `k = 5`. Trop haut → bruit ; trop bas → info manquante.
- **seuil (threshold)** : similarité minimale pour garder un chunk (ex. 0,3). Filtre les résultats hors-sujet quand la base n'a rien de pertinent — évite d'injecter du bruit.

### 2.7 Augmentation — le prompt qui ancre Claude

On colle les chunks récupérés dans le prompt, avec une **consigne stricte** : répondre **uniquement** depuis ce contexte, et dire quand l'info manque.

```ts
function buildAugmentedPrompt(question: string, chunks: RetrievedChunk[]): string {
  const contexte = chunks
    .map((c, i) => `[Source ${i + 1}] ${c.content}`)
    .join('\n');
  return [
    '## Contexte (catalogue TribuZen)',
    contexte,
    '',
    '## Question',
    question,
  ].join('\n');
}

const SYSTEM = `Tu es l'assistant famille de TribuZen.
Réponds UNIQUEMENT à partir des activités du contexte ci-dessous.
N'invente aucune activité, aucun prix, aucun lieu.
Si le contexte ne contient rien de pertinent, dis-le clairement.
Cite chaque activité utilisée avec sa [Source N].`;
```

Trois leviers anti-hallucination dans ce prompt :

1. **« UNIQUEMENT à partir du contexte »** — interdit l'invention.
2. **« Si rien de pertinent, dis-le »** — autorise le « je ne sais pas », meilleure sortie qu'une hallucination.
3. **Citer les sources** — rend la réponse vérifiable et traçable.

### 2.8 Génération — Claude lit le contexte

On appelle la Messages API (module 04) avec le `system` strict et le prompt augmenté :

```ts
import Anthropic from '@anthropic-ai/sdk';
const client = new Anthropic(); // lit ANTHROPIC_API_KEY

async function generate(question: string, chunks: RetrievedChunk[]): Promise<string> {
  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    system: SYSTEM,
    messages: [{ role: 'user', content: buildAugmentedPrompt(question, chunks) }],
  });
  return res.content.find((b) => b.type === 'text')?.text ?? '';
}
```

Claude ne « sait » toujours rien du catalogue : il **rédige à partir des 5 fiches** qu'on lui a servies. Change le catalogue en base, ré-indexe, et la réponse suit — sans toucher au modèle.

### 2.9 Limites du RAG fondamental

Ce pipeline marche, mais il a des angles morts (→ module 14) :

- La recherche **purement vectorielle** rate les correspondances de mots exacts (noms propres, codes) → **hybrid search** (vectoriel + BM25).
- Les top-k bruts ne sont pas re-triés par pertinence fine → **reranking** (cross-encoder).
- Un chunk isolé perd le contexte de son document parent → **parent-child chunking**.
- « Ça marche » n'est pas « ça marche bien » : sans mesure (précision, recall, fidélité) tu pilotes à l'aveugle → **évaluation RAGAS**.

---

## 3. Worked examples

### Exemple 1 — Pipeline RAG complet sur les activités TribuZen (résout le §1)

```ts
// rag.ts — indexation + requête, bout en bout
import Anthropic from '@anthropic-ai/sdk';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const anthropic = new Anthropic(); // lit ANTHROPIC_API_KEY

interface Activity {
  id: string; name: string; category: string; price_eur: number; indoor: boolean;
}
interface RetrievedChunk { activity_id: string; content: string; similarity: number; }

// ── Embedding (Ollama, nomic-embed-text, 768 dims) ──────────────────
async function embed(text: string): Promise<number[]> {
  const res = await fetch('http://localhost:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', input: text }),
  });
  if (!res.ok) throw new Error(`Embed échoué : ${res.status}`);
  const data = (await res.json()) as { embeddings: number[][] };
  return data.embeddings[0];
}

function activityToText(a: Activity): string {
  const prix = a.price_eur === 0 ? 'gratuit' : `${a.price_eur} €`;
  const lieu = a.indoor ? 'intérieur' : 'extérieur';
  return `${a.name}. Catégorie : ${a.category}. Prix : ${prix}. ${lieu}.`;
}

// ── INDEXATION : chunk (1 activité = 1 chunk) → embed → store ────────
async function indexActivities(activities: Activity[]): Promise<void> {
  for (const a of activities) {
    const content = activityToText(a);
    const vec = await embed(content);
    // pgvector attend le vecteur au format texte '[a,b,c]'
    await pool.query(
      `INSERT INTO activity_chunks (activity_id, content, embedding)
       VALUES ($1, $2, $3::vector)`,
      [a.id, content, `[${vec.join(',')}]`],
    );
  }
  console.log(`${activities.length} activités indexées`);
}

// ── REQUÊTE : embed → retrieve (top-k) → augment → generate ─────────
async function retrieve(question: string, k = 5, threshold = 0.3): Promise<RetrievedChunk[]> {
  const qvec = await embed(question);
  const { rows } = await pool.query(
    `SELECT activity_id, content,
            1 - (embedding <=> $1::vector) AS similarity
     FROM activity_chunks
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [`[${qvec.join(',')}]`, k],
  );
  return (rows as RetrievedChunk[]).filter((r) => r.similarity >= threshold);
}

const SYSTEM = `Tu es l'assistant famille de TribuZen.
Réponds UNIQUEMENT à partir des activités du contexte ci-dessous.
N'invente aucune activité, aucun prix, aucun lieu.
Si le contexte ne contient rien de pertinent, dis-le clairement.
Cite chaque activité utilisée avec sa [Source N].`;

async function ask(question: string): Promise<string> {
  const chunks = await retrieve(question);
  if (chunks.length === 0) {
    return "Aucune activité du catalogue ne correspond à cette demande.";
  }
  const contexte = chunks.map((c, i) => `[Source ${i + 1}] ${c.content}`).join('\n');
  const res = await anthropic.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: `## Contexte (catalogue TribuZen)\n${contexte}\n\n## Question\n${question}`,
    }],
  });
  return res.content.find((b) => b.type === 'text')?.text ?? '';
}

// ── Démo ────────────────────────────────────────────────────────────
async function main() {
  const catalogue: Activity[] = [
    { id: 'a1', name: 'Sentier des Trois Lacs', category: 'nature', price_eur: 0, indoor: false },
    { id: 'a2', name: 'Accrobranche du Bois Joli', category: 'nature', price_eur: 18, indoor: false },
    { id: 'a3', name: 'Musée des Sciences', category: 'culture', price_eur: 8, indoor: true },
    { id: 'a4', name: 'Cascade du Moulin', category: 'nature', price_eur: 0, indoor: false },
    { id: 'a5', name: 'Ferme pédagogique', category: 'nature', price_eur: 4, indoor: false },
  ];
  await indexActivities(catalogue);
  console.log(await ask('Quelles sorties nature pas chères ce week-end ?'));
  await pool.end();
}
main().catch(console.error);
```

**Ce que fait ce code, pas à pas :**
1. `indexActivities` — chaque activité devient un texte, est embeddée (768 dims), et stockée avec son vecteur dans pgvector.
2. `retrieve` — la question est embeddée dans le **même** espace, pgvector renvoie les 5 plus proches par distance cosinus `<=>`, filtrées au seuil 0,3.
3. `ask` — les chunks sont injectés dans le prompt sous `## Contexte`, avec un `system` qui **interdit l'invention** ; Claude rédige depuis ces fiches. Pour « nature pas chères », il retourne a1/a4 (gratuit) et a5 (4 €) — les **vraies** activités, pas les hallucinations du §1.

### Exemple 2 — La question sans réponse

```ts
console.log(await ask('Y a-t-il un cours de plongée sous-marine ?'));
```

Aucune activité de plongée dans le catalogue. Deux protections se cumulent :
- Le **seuil** (0,3) écarte les chunks trop peu similaires → `retrieve` peut renvoyer `[]` → réponse « Aucune activité… » sans même appeler Claude (économie de tokens).
- Si des chunks passent quand même le seuil sans être pertinents, le **system prompt** (« si rien de pertinent, dis-le ») pousse Claude au « je ne sais pas » plutôt qu'à inventer.

C'est le cœur du RAG : mieux vaut un « je n'ai pas trouvé » qu'une activité inventée.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Deux modèles d'embedding différents (indexation vs requête)

Embedder le catalogue avec `nomic-embed-text` (768 dims) puis la question avec Voyage `voyage-4` (1024 dims) : les vecteurs vivent dans des espaces **incomparables**, la recherche renvoie du hasard (et pgvector lève même une erreur de dimension). **Un seul modèle**, des deux côtés. Changer de modèle impose de **ré-indexer toute la base**.

### PIÈGE #2 — Croire que le RAG « apprend » au modèle

Le RAG **ne modifie pas** les poids de Claude. Il ne « sait » rien de plus après ; il **lit** le contexte à chaque requête. Corollaire : mets à jour le catalogue en base + ré-indexe, et la réponse suit immédiatement — aucun ré-entraînement. Ne confonds pas RAG (contexte à la requête) et fine-tuning (poids modifiés).

### PIÈGE #3 — Distance vs similarité inversées

`<=>` renvoie une **distance** cosinus : **0 = identique**, plus c'est **petit**, plus c'est proche. La **similarité** est `1 - distance`. D'où `ORDER BY embedding <=> $1` (croissant = meilleurs d'abord) mais `similarity DESC` si tu tries sur la similarité. Inverser le sens du tri renvoie les chunks les **moins** pertinents.

### PIÈGE #4 — Le prompt augmenté sans garde-fou

Injecter le contexte sans consigne stricte laisse Claude **compléter** avec ses connaissances générales — il ré-hallucine des activités par-dessus les vraies. Le `system` doit imposer « UNIQUEMENT depuis le contexte » **et** autoriser explicitement le « je ne sais pas ». Sans les deux, le RAG fuit.

### PIÈGE #5 — Index HNSW ignoré

```sql
-- ❌ N'utilise PAS l'index : pas d'ORDER BY distance, pas de LIMIT
SELECT * FROM activity_chunks WHERE 1 - (embedding <=> $1) > 0.5;

-- ✅ Utilise l'index HNSW
SELECT * FROM activity_chunks ORDER BY embedding <=> $1::vector LIMIT 5;
```

pgvector ne passe par HNSW que sur un `ORDER BY <opérateur de distance> ... LIMIT k`. Sinon, scan séquentiel — lent sur gros volumes. Le seuil se filtre **après** (en SQL via une sous-requête, ou côté app).

### PIÈGE #6 — Chunker trop fin des données déjà structurées

Découper une fiche activité de 3 phrases en chunks de 100 caractères casse le sens (« Prix : » séparé de « 4 € »). Quand le domaine offre une unité sémantique (une activité, un article), **une unité = un chunk**. Le chunking agressif est pour le texte long non structuré.

---

## 5. Ancrage TribuZen

Le RAG est le moteur de l'**assistant famille** de TribuZen : il branche Claude (module 04) sur le **vrai catalogue d'activités** au lieu de le laisser inventer.

**Indexation** — un job (cron ou hook sur mutation du catalogue) sérialise chaque activité, l'embed et l'upsert dans `activity_chunks` (pgvector). TribuZen ayant déjà Postgres, aucune base vectorielle supplémentaire.

**Requête** — l'endpoint `/api/assistant` (déjà streamé + tool use au module 04) gagne une étape `retrieve` **avant** l'appel à Claude : la question du parent est embeddée, les top-k activités récupérées, injectées dans le prompt augmenté. Le tool `search_activities` du module 04 devient la brique retrieval du RAG.

**Anti-hallucination** — le `system` strict + les citations `[Source N]` rendent chaque suggestion vérifiable : le parent voit sur quelles activités réelles repose la réponse.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      assistant/
        rag/
          embed.ts        ← embed() (Ollama en dev, Voyage en prod)
          index.service.ts ← indexation : chunk → embed → upsert pgvector
          retrieve.service.ts ← requête top-k pgvector (<=> cosinus)
          prompt.ts        ← buildAugmentedPrompt + SYSTEM strict
        assistant.service.ts ← retrieve puis generate (Claude)
  prisma/
    migrations/xxxx_pgvector/ ← CREATE EXTENSION vector + table activity_chunks + index HNSW
```

---

## 6. Points clés

1. Le RAG répond à trois manques du modèle : données **privées**, données **fraîches**, **vérifiabilité** — sans réentraîner.
2. Deux pipelines : **indexation** (chunk → embed → store) offline, **requête** (embed → retrieve → augment → generate) online.
3. **Même modèle d'embedding** pour les documents et la question, sinon les espaces sont incomparables.
4. Chunking : ~300–800 tokens + 10–20 % overlap pour du texte long ; pour des données structurées, **une unité sémantique = un chunk**.
5. Vector store pgvector : `vector(N)`, index HNSW `vector_cosine_ops`, opérateur cosinus `<=>` (distance ; similarité = `1 - distance`).
6. Retrieval : `ORDER BY embedding <=> $1 LIMIT k` (sinon l'index HNSW est ignoré) ; **top-k** (~5) et **seuil** (~0,3) pilotent bruit vs rappel.
7. Prompt augmenté : consigne « UNIQUEMENT depuis le contexte » + autorisation du « je ne sais pas » + citations `[Source N]` = ancrage anti-hallucination.
8. Génération : Claude (Messages API, module 04) rédige à partir des chunks ; il ne « connaît » pas les données, il les lit.
9. Anthropic ne fournit pas d'embeddings → **Voyage AI** en prod, Ollama `nomic-embed-text` en local/dev.
10. Limites → module 14 : hybrid search, reranking, parent-child chunking, évaluation RAGAS.

---

## 7. Seeds Anki

```
Quels trois manques du LLM le RAG comble-t-il ?|Les données privées (jamais vues à l'entraînement), les données fraîches (postérieures à la coupure) et la vérifiabilité (réponse sourcée). Le tout SANS réentraîner : le contexte est fourni au moment de la requête.
Quelles sont les étapes des deux pipelines RAG ?|Indexation (offline) : chunk -> embed -> store. Requête (online) : embed -> retrieve -> augment -> generate. Les deux partagent le MÊME modèle d'embedding.
Pourquoi faut-il le même modèle d'embedding à l'indexation et à la requête ?|Deux modèles produisent des espaces vectoriels incomparables (dimensions et géométrie différentes) : la recherche renverrait du hasard, ou pgvector lèverait une erreur de dimension. Changer de modèle impose de ré-indexer toute la base.
Quel opérateur pgvector pour le RAG et que renvoie-t-il ?|L'opérateur cosinus <=>. Il renvoie une DISTANCE (0 = identique, plus petit = plus proche). La similarité vaut 1 - (embedding <=> query). Index HNSW avec vector_cosine_ops.
Pourquoi une requête pgvector doit-elle être ORDER BY <=> ... LIMIT k ?|C'est la seule forme qui utilise l'index HNSW. Un WHERE similarity > seuil seul déclenche un scan séquentiel (lent). Le seuil se filtre après le top-k.
Comment un prompt augmenté empêche-t-il l'hallucination ?|Trois leviers : consigne "réponds UNIQUEMENT depuis le contexte", autorisation explicite du "je ne sais pas si rien de pertinent", et citation des sources [Source N] pour la traçabilité. Sans garde-fou, Claude complète avec ses connaissances et ré-hallucine.
Le RAG modifie-t-il le modèle ?|Non. Aucun poids n'est touché (contrairement au fine-tuning). Claude LIT le contexte à chaque requête. Mettre à jour la base + ré-indexer suffit pour changer les réponses.
Comment chunker des données déjà structurées comme des fiches d'activité ?|Une unité sémantique = un chunk (une activité = un chunk). Le chunking fin (~300-800 tokens + overlap) est réservé au texte long non structuré ; l'appliquer à une fiche courte casse le sens.
Anthropic fournit-il un modèle d'embedding ?|Non. Anthropic recommande officiellement Voyage AI (ex. voyage-4, 1024 dims). En local/dev on utilise Ollama nomic-embed-text (768 dims). Claude ne sert qu'à la génération.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-13-rag-fondamental/README.md`. Coder un RAG minimal **end-to-end** sur les activités TribuZen : docker-compose (Postgres+pgvector) fourni, embeddings Ollama, génération Claude via `@anthropic-ai/sdk`, requêtes pgvector via `pg`. Grille + coach + variante J+30. Zéro harnais simulé.
