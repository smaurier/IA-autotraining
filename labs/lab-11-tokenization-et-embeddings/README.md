# Lab 11 — Tokenization et embeddings

> **Outcome :** à la fin, tu sais tokeniser du texte (principe BPE + comptage), calculer de **vrais embeddings** avec un modèle réel, et coder une **recherche sémantique** qui classe les activités TribuZen par le sens.
> **Vrai outil :** `@huggingface/transformers` (transformers.js, modèle `Xenova/all-MiniLM-L6-v2`, 384 dims) tournant dans Node — ou, si tu préfères le local pur, un modèle Ollama `nomic-embed-text` (768 dims). JAMAIS de vecteurs inventés ni de harnais simulé : les embeddings viennent d'un modèle réel.
> **Feedback :** le coach valide en session (pas de test-runner auto-correcteur).

---

## Énoncé

Un parent tape dans la recherche TribuZen : **« une sortie nature calme, pas trop loin »**. Le catalogue ne contient jamais les mots « nature » ni « calme » — la recherche par mots-clés renvoie zéro résultat. Tu vas construire un mini-moteur **sémantique** qui fait remonter les bonnes fiches par le sens.

Le lab a deux volets :

- **Volet A — Tokens** : sans modèle, tu implémentes une fusion BPE et un compteur de tokens/coût, pour ancrer *ce que le LLM voit et facture*.
- **Volet B — Embeddings** : avec un **vrai modèle**, tu embeddes le catalogue et la requête, puis tu classes par similarité cosinus.

**Corpus de travail (activités TribuZen) :**

```ts
const catalogue = [
  { id: 'a1', text: 'Balade tranquille au bord du lac, ombragée, poussette OK' },
  { id: 'a2', text: 'Accrobranche sensations fortes, parcours sportif' },
  { id: 'a3', text: 'Sentier forestier ombragé, rythme doux, adapté petits' },
  { id: 'a4', text: 'Escape game en ville, frissons garantis' },
  { id: 'a5', text: 'Pique-nique au parc arboré, aire de jeux à côté' },
];

const query = 'une sortie nature calme, pas trop loin';
```

**Pas de gap-fill** — tu écris les fonctions complètes à partir du starter.

### Setup

```bash
mkdir lab-embeddings && cd lab-embeddings
npm init -y
npm pkg set type=module
npm install @huggingface/transformers
npm install -D tsx typescript
# Alternative Ollama (volet B) : ollama pull nomic-embed-text
```

### Starter minimal

Crée `search.ts` :

```ts
import { pipeline } from '@huggingface/transformers';

const catalogue = [
  { id: 'a1', text: 'Balade tranquille au bord du lac, ombragée, poussette OK' },
  { id: 'a2', text: 'Accrobranche sensations fortes, parcours sportif' },
  { id: 'a3', text: 'Sentier forestier ombragé, rythme doux, adapté petits' },
  { id: 'a4', text: 'Escape game en ville, frissons garantis' },
  { id: 'a5', text: 'Pique-nique au parc arboré, aire de jeux à côté' },
];
const query = 'une sortie nature calme, pas trop loin';

// VOLET A — à écrire : bpeMergeStep(), estimateTokensFr()
// VOLET B — à écrire : embed(), cosineSimilarity(), semanticSearch()

async function main() {
  // TODO : brancher les deux volets et logger les résultats
}
main();
```

Lance avec `npx tsx search.ts` (le premier run télécharge le modèle ~90 Mo, puis c'est en cache).

---

## Étapes (en friction)

**Volet A — Tokens (sans modèle)**

1. **`bpeMergeStep(tokens, pair, merged)`** — parcours le tableau de tokens ; chaque fois que `tokens[i] === pair[0]` **et** `tokens[i+1] === pair[1]`, remplace les deux par `merged` (et saute 2 crans). Teste sur `['a','a',' ','a','a',' ','a','b']` avec `pair = ['a','a']` → `['aa',' ','aa',' ','a','b']`.
2. **`estimateTokensFr(text)`** — approxime `Math.ceil(text.length / 3)` (≈ 3 caractères/token en français). Affiche, pour chaque fiche, tokens estimés + coût input à $5/M (prix Opus 4.8, module 04).

**Volet B — Embeddings (vrai modèle)**

3. **`embed(text)`** — charge une fois le pipeline `feature-extraction` sur `Xenova/all-MiniLM-L6-v2`, appelle-le avec `{ pooling: 'mean', normalize: true }`, retourne `Array.from(out.data)` (vecteur de 384 nombres). Vérifie `vector.length === 384`.
4. **`cosineSimilarity(a, b)`** — produit scalaire / (norme a × norme b) ; lève une erreur si dimensions différentes.
5. **`semanticSearch(query, topK)`** — embedde chaque fiche (index), embedde la requête avec **le même** `embed`, classe par cosinus décroissant, garde `topK`.
6. **Observe le classement** : `a3` et `a1` doivent remonter en tête, `a2` (accrobranche) et `a4` (escape game) en bas — alors qu'aucune fiche ne contient « nature » ni « calme ».
7. **Contre-test lexical** : ajoute un `catalogue.filter(f => f.text.includes('nature calme'))` et constate qu'il renvoie `[]`. C'est la valeur ajoutée du sémantique.

---

## Corrigé complet commenté

```ts
// search.ts — corrigé
import { pipeline } from '@huggingface/transformers';

const catalogue = [
  { id: 'a1', text: 'Balade tranquille au bord du lac, ombragée, poussette OK' },
  { id: 'a2', text: 'Accrobranche sensations fortes, parcours sportif' },
  { id: 'a3', text: 'Sentier forestier ombragé, rythme doux, adapté petits' },
  { id: 'a4', text: 'Escape game en ville, frissons garantis' },
  { id: 'a5', text: 'Pique-nique au parc arboré, aire de jeux à côté' },
];
const query = 'une sortie nature calme, pas trop loin';

// ---------- VOLET A : tokens ----------

// Une étape de fusion BPE : fusionne chaque occurrence adjacente de pair en merged.
function bpeMergeStep(tokens: string[], pair: [string, string], merged: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    // paire trouvée à la position i → on pousse le token fusionné et on saute 2 crans
    if (i < tokens.length - 1 && tokens[i] === pair[0] && tokens[i + 1] === pair[1]) {
      out.push(merged);
      i += 2;
    } else {
      out.push(tokens[i]);
      i += 1;
    }
  }
  return out;
}

// Estimation grossière : ~3 caractères par token en français.
// Pour un chiffre FACTURABLE, utiliser le tokenizer du modèle (countTokens Claude / tiktoken OpenAI).
function estimateTokensFr(text: string): number {
  return Math.ceil(text.length / 3);
}

// ---------- VOLET B : embeddings ----------

// Le pipeline est coûteux à charger → une seule instance, mémoïsée.
let extractorPromise: ReturnType<typeof pipeline> | null = null;
function getExtractor() {
  extractorPromise ??= pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
  return extractorPromise;
}

// Un texte → vecteur 384 dims, normalisé L2 (→ cosinus = produit scalaire).
async function embed(text: string): Promise<number[]> {
  const extractor = await getExtractor();
  const out = await extractor(text, { pooling: 'mean', normalize: true });
  return Array.from(out.data as Float32Array);
}

// Similarité cosinus. Vecteurs normalisés → dénominateur ≈ 1, mais on le calcule pour être robuste.
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Dimensions différentes : ${a.length} vs ${b.length}`);
  }
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

// Recherche sémantique : requête + corpus via LE MÊME modèle, tri cosinus décroissant.
async function semanticSearch(q: string, topK = 3) {
  // 1. Indexer le corpus (en prod : calculé une fois puis stocké, pas à chaque requête)
  const index = [];
  for (const item of catalogue) {
    index.push({ ...item, vector: await embed(item.text) });
  }
  // 2. Embedder la requête avec le même embed()
  const qv = await embed(q);
  // 3. Scorer + trier
  return index
    .map((it) => ({ id: it.id, text: it.text, score: cosineSimilarity(qv, it.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, topK);
}

// ---------- Orchestration ----------

async function main() {
  // Volet A : tokens BPE
  const demo = ['a', 'a', ' ', 'a', 'a', ' ', 'a', 'b'];
  console.log('BPE merge (a,a)→aa :', bpeMergeStep(demo, ['a', 'a'], 'aa'));
  // → ['aa', ' ', 'aa', ' ', 'a', 'b']

  console.log('\nBudget tokens (français, $5/M input) :');
  for (const f of catalogue) {
    const t = estimateTokensFr(f.text);
    console.log(`  ${f.id}: ~${t} tokens → $${((t / 1_000_000) * 5).toFixed(6)}`);
  }

  // Contre-test lexical : la recherche par mots-clés échoue
  const lexical = catalogue.filter((f) => f.text.includes('nature calme'));
  console.log(`\nRecherche lexicale "nature calme" → ${lexical.length} résultat(s)`);

  // Volet B : recherche sémantique
  console.log(`\nRecherche sémantique : "${query}"`);
  for (const r of await semanticSearch(query, 3)) {
    console.log(`  [${(r.score * 100).toFixed(1)}%] ${r.text}`);
  }
  // Classement attendu (scores exacts dépendent du modèle) :
  //   a3 (sentier forestier rythme doux) et a1 (balade tranquille lac) en tête,
  //   a2 (accrobranche) / a4 (escape game) en bas.
}

main();
```

**Pourquoi ce corrigé est correct :**
- `embed()` **charge le modèle une seule fois** (mémoïsation) — sans ça, chaque appel rechargerait 90 Mo. Le corpus et la requête passent par la **même** fonction : espaces vectoriels comparables.
- `normalize: true` + `pooling: 'mean'` : un vecteur *par phrase* (pas par token), normalisé pour que le cosinus soit stable.
- Le contre-test lexical prouve la valeur du sémantique : `includes('nature calme')` renvoie `[]`, le cosinus fait quand même remonter `a3`/`a1`.
- `bpeMergeStep` saute bien **2 crans** après une fusion, sinon on re-fusionnerait un token déjà consommé.

---

## Variante J+30 (fading)

**Même problème, contraintes ajoutées, en 30 minutes, sans rouvrir ce corrigé :**

1. Remplace transformers.js par **Ollama** (`nomic-embed-text`, 768 dims) via `fetch('http://localhost:11434/api/embeddings')`. Vérifie que `vector.length === 768` et que le classement reste cohérent.
2. Ajoute un **seuil de pertinence** : n'affiche que les fiches dont le score dépasse `0.3`, et logge un message si aucune ne passe.
3. Ajoute une **fiche piège** au catalogue (`'Marché nocturne animé, foule et musique'`) et vérifie qu'elle **ne** remonte **pas** sur « nature calme ».

**Critère de réussite :** le classement est produit par un vrai modèle (384 ou 768 dims réels), et la fiche piège reste en bas.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, le moteur sémantique vit ici :

```text
tribuzen/
  src/
    server/
      search/
        embedder.ts         ← embed() (une instance de modèle réutilisée)
        semantic-search.ts   ← cosinus + tri topK
        token-budget.ts       ← estimation tokens/coût
```

**Différences avec le lab :**
- Les embeddings du catalogue seront **précalculés et stockés** (pas recalculés à chaque requête) — au module 13, dans **pgvector** avec un index HNSW ; ici on garde tout en mémoire.
- Le modèle d'embedding tournera en **local via Ollama** (`nomic-embed-text`), préparé au module 12, pour ne pas dépendre d'une API externe.
- La recherche alimentera l'outil `search_activities` de l'assistant Claude (module 04) : au lieu d'un filtre `includes`, l'outil renverra les fiches classées par le sens.

**Commit cible :**
```text
feat(search): recherche sémantique des activités — embeddings + cosinus topK
```
