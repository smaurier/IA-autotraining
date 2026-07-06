---
titre: Tokenization et embeddings — du texte aux vecteurs de sens
cours: 18-ia
notions: ["tokenization (tokens vs mots vs caractères)", "BPE (Byte Pair Encoding) / subword", "tokens spéciaux et vocabulaire", "impact tokens sur coûts et fenêtre de contexte", "embeddings (représentation vectorielle du sens)", "dimensions d'un embedding", "similarité cosinus", "modèles d'embedding (nomic-embed-text, all-MiniLM-L6-v2, text-embedding-3, voyage-3)", "recherche sémantique"]
outcomes:
  - sait expliquer pourquoi un LLM lit des tokens (subword) et non des mots, et découper du texte selon le principe BPE
  - sait estimer un nombre de tokens et en déduire un coût et une occupation de fenêtre de contexte
  - sait calculer un embedding avec un modèle réel et mesurer la proximité de sens par similarité cosinus
  - sait implémenter une recherche sémantique (embedder la requête, classer un corpus par cosinus)
  - sait choisir un modèle d'embedding selon ses dimensions, son coût et son hébergement
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning]
next: 12-llms-locaux-ollama
libs: []
tribuzen: moteur de recherche sémantique TribuZen — indexer les activités familles et retrouver "sorties nature calmes" par le sens, pas par mots-clés (socle du RAG à venir)
last-reviewed: 2026-07
---

# Tokenization et embeddings — du texte aux vecteurs de sens

> **Outcomes — tu sauras FAIRE :** découper du texte en tokens (principe BPE), estimer coût et contexte en tokens, calculer des embeddings avec un vrai modèle, mesurer le sens par similarité cosinus, et implémenter une recherche sémantique.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module est le socle du RAG. On voit ici les deux briques bas niveau — **tokens** (comment le texte entre dans un LLM et se facture) et **embeddings** (comment on mesure le *sens*). La base vectorielle (pgvector), le chunking et le pipeline retrieval complet sont le sujet du **module 13 (rag-fondamental)**. Le modèle local qui produit les embeddings hors-ligne est le **module 12 (llms-locaux-ollama)**.
>
> **Faits vérifiés** contre les docs officielles (transformers.js, Ollama, Anthropic/Voyage). Dimensions et noms de modèles cités = valeurs réelles au 2026-07, pas des exemples inventés.

## 1. Cas concret d'abord

Dans TribuZen, un parent tape dans la barre de recherche d'activités :

> « une sortie nature calme, pas trop loin »

Le catalogue contient des fiches rédigées par d'autres parents :

```text
a1  "Balade tranquille au bord du lac, ombragée, poussette OK"
a2  "Accrobranche sensations fortes, parcours sportif"
a3  "Sentier forestier ombragé, rythme doux, adapté petits"
a4  "Escape game en ville, frissons garantis"
a5  "Pique-nique au parc arboré, aire de jeux à côté"
```

Une recherche **par mots-clés** (`includes("nature calme")`) ne renvoie **rien** : aucune fiche ne contient littéralement ces mots. Pourtant `a1`, `a3`, `a5` sont exactement ce que le parent veut. Le problème : le sens (« nature », « calme ») n'est pas dans les mots, il est *entre* les mots.

Il te manque deux outils :

1. **Comprendre ce que le LLM voit** du texte — pas des mots, des **tokens**. Ça détermine ce que tu paies (module 04 : $/million de tokens) et ce qui tient dans la fenêtre de contexte.
2. **Mesurer le sens** — transformer chaque fiche et la requête en **embedding** (un vecteur), puis classer par **similarité cosinus**. Les fiches « nature calme » remontent même sans mot commun.

À la fin du module, tu sauras coder ce classement — c'est la première pierre du moteur de recherche TribuZen et du RAG des modules suivants.

---

## 2. Théorie complète, concise

### 2.1 Un LLM ne lit pas des mots, il lit des tokens

Un token est un **fragment de texte** : souvent un sous-mot, parfois un mot entier, un caractère, ou même un octet. Le modèle a un **vocabulaire** fixe (une table `token → id`) appris à l'entraînement ; tout texte est découpé en morceaux de ce vocabulaire, puis converti en **ids entiers**, seule chose que le réseau manipule.

```text
"anticonstitutionnellement" → ["anti", "constitu", "tion", "nel", "lement"]  (rare → 5 tokens)
"le"                        → ["le"]                                         (fréquent → 1 token)
```

Ordre de grandeur utile (approximatif, dépend du modèle et de la langue) :

- **≈ 4 caractères par token** en anglais, **≈ 3 en français** (le français se tokenise moins bien → plus de tokens à texte égal).
- **1 token ≈ 0,75 mot** en anglais ; une page de texte ≈ 500–700 tokens.

Trois découpages possibles, un seul gagnant :

| Approche | Problème | Verdict |
|----------|----------|---------|
| **Mots entiers** | vocabulaire géant (>500K), mot inconnu (OOV) = ingérable | ✗ |
| **Caractères** | séquences très longues, le modèle repart du sens à zéro | ✗ |
| **Sous-mots (BPE)** | vocabulaire compact (~32K–256K), gère *tout* mot | ✓ standard |

### 2.2 BPE — Byte Pair Encoding

BPE est l'algorithme de tokenization le plus répandu (GPT, Llama, Mistral, Claude). L'entraînement du tokenizer est simple et **fréquentiel** :

1. Partir d'un vocabulaire de **caractères** (ou d'octets) individuels.
2. Compter, sur un gros corpus, la **paire de tokens adjacents la plus fréquente**.
3. **Fusionner** cette paire en un nouveau token, ajouté au vocabulaire.
4. Répéter jusqu'à la taille de vocabulaire visée.

Les mots fréquents finissent en **un seul token**, les mots rares restent découpés. Exemple, corpus `"aa aa ab"` :

```text
Départ   : [a, a, ' ', a, a, ' ', a, b]
(a,a) x2 → fusion "aa" : [aa, ' ', aa, ' ', a, b]
```

> **Byte-level BPE** : les modèles modernes partent des **256 octets** possibles, pas des caractères Unicode. Avantage : *aucun* texte n'est jamais « inconnu » (tout octet existe), même un emoji ou une langue non vue. C'est pourquoi il n'y a quasi jamais de vrai `<unk>` en pratique.

### 2.3 Tokens spéciaux

Le vocabulaire contient aussi des tokens de contrôle, jamais tapés par l'utilisateur :

| Token | Rôle |
|-------|------|
| `<bos>` / `<eos>` | début / fin de séquence |
| `<pad>` | remplissage pour aligner des séquences de longueurs différentes |
| `<unk>` | fallback pour un fragment non reconnu (rare en byte-level) |
| balises de chat (rôles) | délimitent `system` / `user` / `assistant` dans une conversation |

### 2.4 Pourquoi ça compte : coûts et fenêtre de contexte

Deux conséquences très concrètes, déjà croisées au module 04 :

- **Coût.** Les API facturent **au token**, pas au mot. Un prompt en français coûte ~30 % de tokens de plus qu'en anglais à contenu égal. Réduire un system prompt de 200 tokens sur 100 000 appels/jour, c'est un budget réel.
- **Fenêtre de contexte.** Un modèle accepte un nombre **fini** de tokens (entrée + sortie). Dépasser = troncature ou erreur. En RAG (modules 13-14), on ne peut pas tout injecter : on **sélectionne** les passages pertinents — et c'est précisément ce que les embeddings permettent.

> **Compter juste.** N'estime pas les tokens « à l'œil » ni avec le tokenizer d'un autre fournisseur. Chaque modèle a le sien : `tiktoken` pour OpenAI, `client.messages.countTokens` pour Claude (vu au module 04). Un tokenizer étranger se trompe de 15–20 %.

### 2.5 Embeddings — représenter le sens par un vecteur

Un **embedding** est un **vecteur de nombres** (dimension fixe) qui encode le *sens* d'un texte. Deux textes de sens proche → deux vecteurs proches dans l'espace, **même sans mot commun**.

```text
"balade tranquille au bord du lac" → [0.02, -0.11, 0.87, ..., 0.05]   (d dimensions)
"sentier forestier au rythme doux" → [0.04, -0.09, 0.82, ..., 0.07]   (proche !)
"accrobranche sensations fortes"   → [-0.5, 0.31, -0.2, ..., 0.6]     (éloigné)
```

- La **dimension** `d` est fixée par le modèle (ex. 384, 768, 1024, 1536, 3072). Plus de dimensions = plus de nuances captées, mais plus de stockage et de calcul.
- Un **sentence embedding** encode toute une phrase/un paragraphe en **un seul** vecteur (à distinguer des word embeddings historiques type Word2Vec, un vecteur par mot). Pour la recherche, on veut du sentence embedding.
- On produit les embeddings avec un **modèle d'embedding dédié** (pas le LLM génératif). Il faut **le même modèle** pour indexer et pour interroger — deux modèles produisent des espaces incomparables.

### 2.6 Mesurer la proximité : similarité cosinus

Pour comparer deux vecteurs, on mesure l'**angle** entre eux via la **similarité cosinus** (maths du module 07 : produit scalaire, norme) :

$$\text{cos}(A,B) = \frac{A \cdot B}{\lVert A \rVert \times \lVert B \rVert}$$

Elle varie de **-1** (sens opposés) à **1** (identiques) ; **0** = sans rapport. On préfère le cosinus à la distance euclidienne car il mesure la **direction** (le sens) et ignore la magnitude — un texte court et un texte long de même sens restent proches.

```ts
// Similarité cosinus entre deux vecteurs de même dimension
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Dimensions différentes : ${a.length} vs ${b.length}`);
  }
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
```

> **Vecteurs normalisés (L2).** Beaucoup de modèles renvoient des embeddings déjà **normalisés** (norme = 1). Dans ce cas le dénominateur vaut 1 et **cosinus = produit scalaire** — plus rapide. Les modèles transformers.js le font avec l'option `normalize: true`.

### 2.7 Produire de vrais embeddings

Deux voies concrètes, sans base vectorielle (ça, c'est le module 13) :

**a) En local dans Node/navigateur — transformers.js** (ONNX, aucun serveur) :

```ts
import { pipeline } from '@huggingface/transformers';

// all-MiniLM-L6-v2 : 384 dimensions, léger, standard pour débuter
const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');

const out = await extractor('Balade tranquille au bord du lac', {
  pooling: 'mean',   // moyenne des tokens → un vecteur par phrase
  normalize: true,   // L2 → cosinus = produit scalaire
});
const vector = Array.from(out.data); // Float32Array(384) → number[]
```

**b) Via un modèle local Ollama** (préparé au module 12) :

```ts
async function embed(text: string): Promise<number[]> {
  const res = await fetch('http://localhost:11434/api/embeddings', {
    method: 'POST',
    body: JSON.stringify({ model: 'nomic-embed-text', prompt: text }),
  });
  return (await res.json()).embedding; // 768 dimensions
}
```

### 2.8 Choisir un modèle d'embedding

Critères : **dimensions** (qualité vs stockage), **hébergement** (local/gratuit vs API), **coût**, **langue**. Valeurs réelles (2026-07) :

| Modèle | Dimensions | Hébergement | Coût | Note |
|--------|-----------|-------------|------|------|
| `all-MiniLM-L6-v2` | 384 | local (transformers.js) | gratuit | léger, idéal apprentissage/proto |
| `nomic-embed-text` | 768 | local (Ollama) | gratuit | contexte 8192, dims réductibles (Matryoshka) |
| `text-embedding-3-small` | 1536 | API OpenAI | payant | bon rapport qualité/prix |
| `text-embedding-3-large` | 3072 | API OpenAI | payant | haut de gamme |
| `voyage-3` | 1024 | API Voyage AI | payant | fournisseur recommandé par Anthropic (Claude n'a pas d'API d'embedding propre) |

> **Anthropic n'expose pas de modèle d'embedding.** Pour un stack Claude, la doc Anthropic renvoie vers **Voyage AI**. C'est un point d'architecture réel, pas un détail.

---

## 3. Worked examples

### Exemple 1 — Recherche sémantique sur les activités TribuZen (résolution du cas concret)

On classe le catalogue par pertinence face à « sortie nature calme », **sans base vectorielle** — juste embeddings + cosinus en mémoire. Suffisant pour quelques centaines de fiches ; l'index ANN viendra au module 13.

```ts
import { pipeline } from '@huggingface/transformers';

const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');

// Embed un texte → vecteur 384 dims, normalisé (cosinus = produit scalaire)
async function embed(text: string): Promise<number[]> {
  const out = await extractor(text, { pooling: 'mean', normalize: true });
  return Array.from(out.data as Float32Array);
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}

const catalogue = [
  { id: 'a1', text: 'Balade tranquille au bord du lac, ombragée, poussette OK' },
  { id: 'a2', text: 'Accrobranche sensations fortes, parcours sportif' },
  { id: 'a3', text: 'Sentier forestier ombragé, rythme doux, adapté petits' },
  { id: 'a4', text: 'Escape game en ville, frissons garantis' },
  { id: 'a5', text: 'Pique-nique au parc arboré, aire de jeux à côté' },
];

async function semanticSearch(query: string, topK = 3) {
  // 1. Indexer : un embedding par fiche (à faire une seule fois, à stocker en vrai)
  const index = [];
  for (const item of catalogue) {
    index.push({ ...item, vector: await embed(item.text) });
  }
  // 2. Embedder la requête avec LE MÊME modèle
  const q = await embed(query);
  // 3. Scorer par cosinus et trier décroissant
  return index
    .map((item) => ({ id: item.id, text: item.text, score: cosineSimilarity(q, item.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, topK);
}

for (const r of await semanticSearch('une sortie nature calme, pas trop loin')) {
  console.log(`[${(r.score * 100).toFixed(1)}%] ${r.text}`);
}
// Classement attendu (les scores exacts dépendent du modèle) :
// [~62%] Sentier forestier ombragé, rythme doux, adapté petits
// [~58%] Balade tranquille au bord du lac, ombragée, poussette OK
// [~49%] Pique-nique au parc arboré, aire de jeux à côté
// → a2 (accrobranche) et a4 (escape game) tombent en bas : le SENS les écarte,
//   alors qu'aucune fiche ne contient les mots "nature" ni "calme".
```

**Pas à pas :** (1) chaque fiche devient un vecteur — en prod on le stocke, on ne recalcule pas à chaque requête ; (2) la requête passe par le **même** `embed` (sinon espaces incomparables) ; (3) le tri par cosinus fait remonter le sens, pas les mots.

### Exemple 2 — Estimer tokens, coût et occupation de contexte

```ts
// Estimation grossière SANS appel réseau : ~3 caractères/token en français.
// Pour un chiffre exact et facturable, utiliser le tokenizer du modèle
// (client.messages.countTokens pour Claude — module 04 — ou tiktoken pour OpenAI).
function estimateTokensFr(text: string): number {
  return Math.ceil(text.length / 3);
}

const systemPrompt = 'Assistant famille TribuZen. Réponds en français, concis, avec bienveillance.';
const tokens = estimateTokensFr(systemPrompt); // ~28 tokens

// Coût input Opus 4.8 = $5 / million (table module 04)
const coutInputUsd = (tokens / 1_000_000) * 5.0;

// Occupation d'une fenêtre de 200 000 tokens
const pctContexte = (tokens / 200_000) * 100;

console.log(`~${tokens} tokens → $${coutInputUsd.toFixed(6)} en input, ${pctContexte.toFixed(3)}% du contexte`);
```

Le réflexe : un texte plus long = plus de tokens = plus cher **et** plus de contexte consommé. En RAG, ça force à ne retrouver *que* les passages utiles.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — « Un token = un mot »
Faux. Un token est un **sous-mot**. Un mot rare peut faire 5-6 tokens ; un mot fréquent, 1. C'est pour ça qu'on ne peut pas compter les tokens en comptant les mots, et que le français coûte plus cher que l'anglais à contenu égal.

### PIÈGE #2 — Compter les tokens Claude avec `tiktoken`
`tiktoken` est le tokenizer d'**OpenAI**. Chaque famille a le sien ; l'utiliser sur du Claude sous-estime de 15-20 %. Pour Claude → `client.messages.countTokens` (module 04).

### PIÈGE #3 — Confondre embedding et génération
Un **modèle d'embedding** (nomic-embed-text, all-MiniLM) produit un **vecteur** ; il ne « répond » pas. Un LLM génératif (Claude, Llama) produit du **texte**. On n'embedde pas avec un modèle de chat, et on ne discute pas avec un modèle d'embedding.

### PIÈGE #4 — Mélanger deux modèles d'embedding
Indexer le corpus avec un modèle et interroger avec un autre = comparer des vecteurs de **deux espaces différents** → scores aberrants. Même modèle (et même version, mêmes dimensions) des deux côtés, toujours.

### PIÈGE #5 — Distance euclidienne au lieu du cosinus
Pour du sens, on veut la **direction** (cosinus), pas la magnitude (euclidienne). Un texte court et un long de même sens ont des magnitudes différentes mais la même direction — le cosinus les rapproche, l'euclidienne peut les éloigner. (Sur vecteurs normalisés, cosinus = produit scalaire.)

### PIÈGE #6 — Chercher par mots-clés en croyant chercher par sens
`text.includes("nature calme")` ne trouve pas « sentier forestier au rythme doux ». La recherche lexicale rate les synonymes et les paraphrases. C'est *tout* l'intérêt de l'embedding : matcher le sens, pas la surface.

---

## 5. Ancrage TribuZen

Ce module pose le **moteur de recherche sémantique** de TribuZen — la brique qui rend le catalogue interrogeable par le sens.

- **Recherche d'activités par le sens** (Exemple 1) : le parent tape « sortie nature calme », on embedde sa requête et chaque fiche, on classe par cosinus. Les bonnes fiches remontent sans mot-clé partagé. C'est directement branché sur le catalogue déjà exposé à Claude via `search_activities` (tool use, module 04).
- **Base du RAG** (modules 13-15) : ici on garde les embeddings **en mémoire**. Au module 12 on les produira avec un modèle **local Ollama** (`nomic-embed-text`), au module 13 on les stockera dans **pgvector** avec un index ANN, et l'assistant famille citera les activités retrouvées.
- **Budget tokens** (Exemple 2) : le back-office estime tokens et coûts pour piloter la dépense IA — cohérent avec la table de prix du module 04.

Fichiers cibles dans `smaurier/tribuzen` :
```text
tribuzen/
  src/
    server/
      search/
        embedder.ts          ← Exemple 1 (feature-extraction, un vecteur par fiche)
        semantic-search.ts    ← cosinus + tri topK
        token-budget.ts       ← Exemple 2 (estimation tokens/coût)
```

---

## 6. Points clés

1. Un LLM lit des **tokens** (sous-mots), pas des mots : vocabulaire fixe, texte → ids entiers.
2. **BPE** construit ce vocabulaire en fusionnant itérativement les paires de tokens les plus fréquentes ; le byte-level BPE ne connaît jamais d'« inconnu ».
3. Les tokens déterminent le **coût** (facturation au token) et l'**occupation de contexte** ; le français ≈ 3 caractères/token, ~30 % de tokens de plus que l'anglais.
4. Compter les tokens avec **le tokenizer du bon modèle** (`countTokens` Claude, `tiktoken` OpenAI), jamais à l'œil ni avec celui d'un autre.
5. Un **embedding** est un vecteur de dimension fixe qui encode le **sens** ; textes proches de sens → vecteurs proches, même sans mot commun.
6. La **similarité cosinus** (−1 à 1) mesure l'angle/le sens ; sur vecteurs normalisés L2, elle égale le produit scalaire.
7. **Recherche sémantique** = embedder la requête et le corpus avec **le même** modèle, classer par cosinus décroissant.
8. Choix du modèle par **dimensions/coût/hébergement** : `all-MiniLM-L6-v2` (384, local), `nomic-embed-text` (768, local), `text-embedding-3-small/large` (1536/3072, OpenAI), `voyage-3` (1024, recommandé par Anthropic).

## 7. Seeds Anki

```
Pourquoi un LLM utilise-t-il des tokens (sous-mots) plutôt que des mots entiers ?|Les mots entiers donnent un vocabulaire géant (>500K) et échouent sur les mots inconnus (OOV) ; les caractères donnent des séquences trop longues. Le subword (BPE) est le compromis : vocabulaire compact (~32K-256K) qui gère tout mot, fréquent en 1 token, rare en plusieurs.
Comment fonctionne l'entraînement d'un tokenizer BPE ?|On part des caractères (ou octets), on compte la paire de tokens adjacents la plus fréquente sur un corpus, on la fusionne en un nouveau token ajouté au vocabulaire, et on répète jusqu'à la taille de vocabulaire visée. Les mots fréquents finissent en un seul token.
Pourquoi ne faut-il pas compter les tokens Claude avec tiktoken ?|tiktoken est le tokenizer d'OpenAI ; chaque famille de modèles a le sien. L'utiliser sur du Claude sous-estime de 15-20 %. Pour Claude on utilise client.messages.countTokens.
Qu'est-ce qu'un embedding et que garantit-il ?|Un vecteur de nombres de dimension fixe qui encode le sens d'un texte. Deux textes de sens proche donnent deux vecteurs proches dans l'espace, même sans aucun mot en commun.
Qu'est-ce que la similarité cosinus et pourquoi la préférer à l'euclidienne pour le sens ?|Elle mesure l'angle entre deux vecteurs (de -1 opposés à 1 identiques, 0 sans rapport). On la préfère car elle capte la direction (le sens) en ignorant la magnitude : un texte court et un long de même sens restent proches. Sur vecteurs normalisés L2, cosinus = produit scalaire.
Quelles sont les 3 étapes d'une recherche sémantique ?|1) Embedder chaque document du corpus (une fois, stocké) ; 2) embedder la requête avec LE MÊME modèle ; 3) trier les documents par similarité cosinus décroissante et garder le topK.
Pourquoi ne peut-on pas mélanger deux modèles d'embedding entre l'indexation et la requête ?|Chaque modèle produit son propre espace vectoriel (dimensions et géométrie différentes). Indexer avec l'un et interroger avec l'autre revient à comparer des vecteurs incomparables, donnant des scores aberrants. Il faut le même modèle et la même version des deux côtés.
Quelles dimensions produisent all-MiniLM-L6-v2, nomic-embed-text et voyage-3, et lequel Anthropic recommande-t-il ?|all-MiniLM-L6-v2 = 384 (local, transformers.js), nomic-embed-text = 768 (local, Ollama), voyage-3 = 1024. Anthropic n'a pas d'API d'embedding propre et recommande Voyage AI (voyage-3) pour un stack Claude.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-11-tokenization-et-embeddings/README.md`. Tokeniser du texte (principe BPE + comptage) puis calculer des embeddings réels et une recherche sémantique sur des sorties TribuZen — vrai modèle (transformers.js ou Ollama), corrigé commenté intégral, grille + coach + variante J+30.
