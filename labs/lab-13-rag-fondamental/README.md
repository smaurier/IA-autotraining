# Lab 13 — RAG fondamental sur les activités TribuZen

> **Outcome :** à la fin, tu sais coder un RAG **end-to-end réel** — indexer un catalogue d'activités dans pgvector, retrouver les plus pertinentes par similarité cosinus, et faire répondre Claude **uniquement** depuis ces activités, sans hallucination.
> **Vrai outil :** Postgres 16 + extension **pgvector** (via docker-compose), **Ollama** (`nomic-embed-text`) pour les embeddings, SDK **`@anthropic-ai/sdk`** pour la génération, driver **`pg`** pour les requêtes. Aucun harnais simulé — vraie base, vrais vecteurs, vraie API Claude.
> **Feedback :** le coach valide en session (pas de test-runner auto-correcteur).

---

## Énoncé

Ton assistant TribuZen hallucine (voir §1 du module 13) : à « quelles sorties nature pas chères ? » il invente des activités qui n'existent pas. Tu vas le corriger avec un RAG minimal.

Tu dois livrer un script `rag.ts` qui :

1. **Indexe** le catalogue d'activités (fourni ci-dessous) dans pgvector : chaque activité → un texte → un embedding (Ollama) → une ligne `activity_chunks`.
2. **Répond** à une question du parent : embed la question → top-k pgvector (cosinus `<=>`) → prompt augmenté → Claude.
3. **Ne hallucine pas** : Claude répond uniquement depuis les activités récupérées, cite ses sources `[Source N]`, et dit clairement quand rien ne correspond.

**Deux questions de validation obligatoires :**
- `« Quelles sorties nature pas chères ce week-end ? »` → doit retourner **a1, a4** (gratuit) et **a5** (4 €), avec leurs vrais prix, rien d'inventé.
- `« Y a-t-il un cours de plongée sous-marine ? »` → doit répondre qu'aucune activité ne correspond (aucune plongée au catalogue).

**Pas de gap-fill** — tu écris `rag.ts` complet à partir du starter et de l'infra ci-dessous.

### Infra fournie — docker-compose (Postgres + pgvector)

Crée `docker-compose.yml` :

```yaml
services:
  db:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: tribuzen
      POSTGRES_PASSWORD: tribuzen
      POSTGRES_DB: tribuzen
    ports:
      - "5432:5432"
    volumes:
      - ./init.sql:/docker-entrypoint-initdb.d/init.sql
```

Crée `init.sql` (joué au premier démarrage du conteneur) :

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE activity_chunks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id TEXT NOT NULL,
  content     TEXT NOT NULL,
  embedding   vector(768) NOT NULL      -- 768 = dimensions de nomic-embed-text
);

CREATE INDEX ON activity_chunks
  USING hnsw (embedding vector_cosine_ops);
```

### Prérequis à lancer

```bash
# 1. Base pgvector
docker compose up -d

# 2. Ollama + modèle d'embedding (module 12)
ollama pull nomic-embed-text

# 3. Dépendances Node + clé Claude
npm install @anthropic-ai/sdk pg
export ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
export DATABASE_URL=postgres://tribuzen:tribuzen@localhost:5432/tribuzen
```

### Starter minimal

Crée `rag.ts` :

```ts
// rag.ts — starter
import Anthropic from '@anthropic-ai/sdk';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const anthropic = new Anthropic(); // lit ANTHROPIC_API_KEY

interface Activity {
  id: string; name: string; category: string; price_eur: number; indoor: boolean;
}

// Catalogue TribuZen — à indexer tel quel
const CATALOGUE: Activity[] = [
  { id: 'a1', name: 'Sentier des Trois Lacs',    category: 'nature',  price_eur: 0,  indoor: false },
  { id: 'a2', name: 'Accrobranche du Bois Joli',  category: 'nature',  price_eur: 18, indoor: false },
  { id: 'a3', name: 'Musée des Sciences',         category: 'culture', price_eur: 8,  indoor: true  },
  { id: 'a4', name: 'Cascade du Moulin',          category: 'nature',  price_eur: 0,  indoor: false },
  { id: 'a5', name: 'Ferme pédagogique',          category: 'nature',  price_eur: 4,  indoor: false },
];

// À CODER :
// 1. embed(text)             -> POST http://localhost:11434/api/embed
// 2. indexActivities(list)   -> chunk (1 activité = 1 texte) + embed + INSERT pgvector
// 3. retrieve(question, k)   -> embed + SELECT ... ORDER BY embedding <=> $1 LIMIT k
// 4. ask(question)           -> retrieve + prompt augmenté + anthropic.messages.create

async function main() {
  // await indexActivities(CATALOGUE);
  // console.log(await ask('Quelles sorties nature pas chères ce week-end ?'));
  // console.log(await ask('Y a-t-il un cours de plongée sous-marine ?'));
  await pool.end();
}
main().catch(console.error);
```

Lance avec `npx tsx rag.ts`.

---

## Étapes (en friction)

1. **`embed(text)`** — POST sur `http://localhost:11434/api/embed` avec `{ model: 'nomic-embed-text', input: text }`. La réponse a la forme `{ embeddings: number[][] }` → retourne `data.embeddings[0]`. Vérifie que `res.ok` avant de parser.
2. **`activityToText(a)`** — sérialise une activité en une phrase lisible (nom, catégorie, prix en clair `gratuit`/`N €`, intérieur/extérieur). C'est ton chunk.
3. **`indexActivities(list)`** — pour chaque activité : texte → `embed` → `INSERT INTO activity_chunks (activity_id, content, embedding) VALUES ($1, $2, $3::vector)`. Le vecteur se passe au format texte `` `[${vec.join(',')}]` ``.
4. **`retrieve(question, k=5, threshold=0.3)`** — embed la question, puis `SELECT activity_id, content, 1 - (embedding <=> $1::vector) AS similarity ... ORDER BY embedding <=> $1::vector LIMIT $2`. Filtre ensuite les lignes sous le seuil.
5. **`ask(question)`** — appelle `retrieve` ; si `[]`, renvoie « aucune activité ne correspond » **sans appeler Claude**. Sinon construis le prompt augmenté (`## Contexte` avec `[Source N]`, puis `## Question`) et appelle `anthropic.messages.create` avec le `system` strict.
6. **Vérifie les deux questions obligatoires** — nature pas chères → a1/a4/a5 avec vrais prix ; plongée → aucun résultat.
7. **Teste l'anti-hallucination** — coupe le retrieval (force `chunks = []`) et vérifie que rien n'est inventé. Rebranche.

---

## Corrigé complet commenté

```ts
// rag.ts — corrigé complet
import Anthropic from '@anthropic-ai/sdk';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const anthropic = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement

interface Activity {
  id: string; name: string; category: string; price_eur: number; indoor: boolean;
}
interface RetrievedChunk { activity_id: string; content: string; similarity: number; }

const CATALOGUE: Activity[] = [
  { id: 'a1', name: 'Sentier des Trois Lacs',    category: 'nature',  price_eur: 0,  indoor: false },
  { id: 'a2', name: 'Accrobranche du Bois Joli',  category: 'nature',  price_eur: 18, indoor: false },
  { id: 'a3', name: 'Musée des Sciences',         category: 'culture', price_eur: 8,  indoor: true  },
  { id: 'a4', name: 'Cascade du Moulin',          category: 'nature',  price_eur: 0,  indoor: false },
  { id: 'a5', name: 'Ferme pédagogique',          category: 'nature',  price_eur: 4,  indoor: false },
];

// ── 1. Embedding : Ollama, nomic-embed-text (768 dims) ──────────────
// MÊME fonction pour l'indexation ET la requête → même espace vectoriel.
async function embed(text: string): Promise<number[]> {
  const res = await fetch('http://localhost:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', input: text }),
  });
  if (!res.ok) throw new Error(`Embed échoué : ${res.status}`);
  // /api/embed renvoie un tableau de vecteurs (un par input) → on prend le premier
  const data = (await res.json()) as { embeddings: number[][] };
  return data.embeddings[0];
}

// ── 2. Chunk : 1 activité = 1 unité sémantique = 1 chunk ────────────
function activityToText(a: Activity): string {
  const prix = a.price_eur === 0 ? 'gratuit' : `${a.price_eur} €`;
  const lieu = a.indoor ? 'intérieur' : 'extérieur';
  return `${a.name}. Catégorie : ${a.category}. Prix : ${prix}. ${lieu}.`;
}

// ── 3. INDEXATION : chunk → embed → store ───────────────────────────
async function indexActivities(list: Activity[]): Promise<void> {
  for (const a of list) {
    const content = activityToText(a);
    const vec = await embed(content);
    await pool.query(
      `INSERT INTO activity_chunks (activity_id, content, embedding)
       VALUES ($1, $2, $3::vector)`,
      // pgvector attend le vecteur au format texte '[a,b,c]'
      [a.id, content, `[${vec.join(',')}]`],
    );
  }
  console.log(`${list.length} activités indexées`);
}

// ── 4. RETRIEVE : embed question → top-k pgvector (cosinus) ──────────
async function retrieve(question: string, k = 5, threshold = 0.3): Promise<RetrievedChunk[]> {
  const qvec = await embed(question);
  const { rows } = await pool.query(
    // <=> = distance cosinus. similarité = 1 - distance.
    // ORDER BY <=> ... LIMIT → utilise l'index HNSW (sinon scan séquentiel)
    `SELECT activity_id, content,
            1 - (embedding <=> $1::vector) AS similarity
     FROM activity_chunks
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [`[${qvec.join(',')}]`, k],
  );
  // seuil filtré côté app : écarte les chunks hors-sujet (anti-bruit)
  return (rows as RetrievedChunk[]).filter((r) => r.similarity >= threshold);
}

// ── 5. Prompt augmenté + génération Claude ──────────────────────────
const SYSTEM = `Tu es l'assistant famille de TribuZen.
Réponds UNIQUEMENT à partir des activités du contexte ci-dessous.
N'invente aucune activité, aucun prix, aucun lieu.
Si le contexte ne contient rien de pertinent, dis-le clairement.
Cite chaque activité utilisée avec sa [Source N].`;

async function ask(question: string): Promise<string> {
  const chunks = await retrieve(question);

  // Rien de pertinent → on ne dérange même pas Claude (économie de tokens)
  if (chunks.length === 0) {
    return 'Aucune activité du catalogue ne correspond à cette demande.';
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
  // La réponse est un tableau de blocs → filtrer sur type 'text' (module 04)
  return res.content.find((b) => b.type === 'text')?.text ?? '';
}

// ── Démo ────────────────────────────────────────────────────────────
async function main() {
  await indexActivities(CATALOGUE);
  console.log('\nQ1 —', await ask('Quelles sorties nature pas chères ce week-end ?'));
  console.log('\nQ2 —', await ask('Y a-t-il un cours de plongée sous-marine ?'));
  await pool.end();
}
main().catch(console.error);
```

**Pourquoi ce corrigé est correct :**
- **Un seul `embed()`** sert à l'indexation et à la requête → documents et question vivent dans le même espace vectoriel, la comparaison cosinus a un sens.
- La requête est en `ORDER BY embedding <=> $1 LIMIT k` : c'est la forme qui **utilise l'index HNSW** ; le seuil est appliqué après, côté app.
- Q1 renvoie les activités **nature** proches de « pas chères » : a1 (gratuit), a4 (gratuit), a5 (4 €). Claude les cite `[Source N]` sans inventer de prix.
- Q2 : aucune plongée au catalogue → soit `retrieve` renvoie `[]` (seuil), soit le `system` strict force le « aucune activité ne correspond ». Dans les deux cas, **zéro hallucination**.
- Le `system` cumule les trois garde-fous : « UNIQUEMENT depuis le contexte », « dis-le si rien », « cite les sources ».

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées.** Reproduis le pipeline **de mémoire, en 40 minutes**, sans rouvrir ce corrigé ni le module 13, avec :

1. **Un filtre de métadonnée** : ajoute des colonnes `category TEXT` et `price_eur INT` à `activity_chunks`, et une variante `retrieve(question, { maxPrice })` qui combine la recherche vectorielle **et** un `WHERE price_eur <= $maxPrice` en SQL. (Pré-filtre structuré + similarité — l'esquisse du hybrid search du module 14.)
2. **Un vrai catalogue** : indexe 15+ activités (invente-les) au lieu de 5.
3. **Une trace de retrieval** : logge pour chaque question les activités récupérées avec leur `similarity`, pour vérifier que le top-k est cohérent.

**Critère de réussite :** « sorties nature à moins de 5 € » ne renvoie que des activités `nature` **et** `price_eur <= 5`, et Claude ne cite qu'elles.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce pipeline se pose dans l'assistant existant (module 04) :

```
tribuzen/
  src/
    server/
      assistant/
        rag/
          embed.ts             ← embed() : Ollama en dev, Voyage AI en prod
          index.service.ts     ← indexation : chunk → embed → upsert pgvector
          retrieve.service.ts  ← retrieve() top-k pgvector (<=> cosinus)
          prompt.ts            ← buildAugmentedPrompt + SYSTEM strict
        assistant.service.ts   ← retrieve() PUIS generate() (Claude, streamé)
  prisma/
    migrations/xxxx_pgvector/  ← CREATE EXTENSION vector + activity_chunks + index HNSW
```

**Différences par rapport au lab :**
- L'indexation ne sera pas un `main()` mais un **job** déclenché sur mutation du catalogue (hook Prisma / cron), pour garder pgvector à jour.
- `embed()` basculera sur **Voyage AI** (`voyage-4`, `VOYAGE_API_KEY`) en production — Anthropic ne fournit pas d'embeddings. Adapter la dimension de la colonne (`vector(1024)`) et **ré-indexer**.
- La génération réutilisera l'endpoint `/api/assistant` **streamé** du module 04 (le tool `search_activities` devient l'étape retrieval).

**Commit cible :**
```
feat(assistant): RAG sur le catalogue — pgvector + embeddings + prompt augmenté anti-hallucination
```
