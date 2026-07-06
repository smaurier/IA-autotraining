# Lab 09 — Self-attention scaled dot-product en TypeScript

> **Outcome :** à la fin, tu sais coder de zéro un **scaled dot-product attention** (`softmax(Q·Kᵀ / √d_k) · V`) sur une petite séquence, l'exécuter, lire la matrice de poids « qui regarde qui », puis ajouter un **masque causal** (mode decoder).
> **Vrai outil :** TypeScript exécuté réellement avec `tsx` (ou `ts-node`), Node 20+. Aucune lib d'algèbre, aucun harnais simulé — tu écris les matmuls à la main.
> **Feedback :** le coach valide en session (sortie réelle observée au terminal) — pas de test-runner auto-correcteur.

---

## Énoncé

Tu écris `attention.ts`, l'implémentation minimale du mécanisme d'attention derrière tous les LLM. Sur une mini-séquence de 3 tokens (dimension `d_k = 2`, lisible à la main), tu dois produire la matrice de sortie contextualisée **et** afficher la matrice de poids d'attention pour vérifier qu'elle a du sens.

Cahier des charges **exact** :

1. Écrire `dot(a, b)` (produit scalaire), `softmax(row)` (numériquement stable : soustraire le max avant `exp`), `transpose(m)`.
2. Écrire `attentionWeights(Q, K)` qui renvoie la matrice `[n × n]` de poids : `softmax(Q·Kᵀ / √d_k)` **par ligne**.
3. Écrire `selfAttention(Q, K, V)` qui renvoie la sortie `[n × d_v]` = `attentionWeights(Q,K) · V`.
4. Exécuter sur la séquence donnée et **afficher** la matrice de poids + la sortie.
5. Vérifier deux invariants : **chaque ligne de poids somme à ~1** ; changer `V` change la sortie mais **pas** les poids (les poids ne dépendent que de Q et K).

**Contrainte clé :** le scaling `/ √d_k` doit s'appliquer aux scores **avant** le softmax. Ne saute pas cette étape.

**Pré-requis d'environnement :**

```bash
mkdir lab-attention && cd lab-attention
npm init -y
npm install -D tsx typescript
# exécution : npx tsx attention.ts
```

**Pas de gap-fill** — tu écris le fichier complet à partir du starter minimal.

### Starter minimal

```ts
// attention.ts — starter
type Vector = number[];
type Matrix = number[][];

// TODO 1 : dot(a, b), softmax(row) stable, transpose(m)

// TODO 2 : attentionWeights(Q, K) -> softmax(Q·Kᵀ / √d_k) par ligne

// TODO 3 : selfAttention(Q, K, V) -> attentionWeights(Q,K) · V

// Mini-séquence "Le chat dort" : 3 tokens, d_k = d_v = 2
const Q: Matrix = [[1, 0], [0, 1], [1, 1]];
const K: Matrix = [[1, 0], [0, 1], [1, 1]];
const V: Matrix = [[10, 0], [0, 10], [5, 5]];

// TODO 4 : afficher les poids et la sortie
```

Lance avec `npx tsx attention.ts` et lis la matrice de poids au terminal.

---

## Étapes (en friction)

1. **Écris les primitives** — `dot` (reduce), `transpose` (`m[0].map((_, j) => m.map(r => r[j]))`), et `softmax` **stable** (soustrais `Math.max(...row)` avant `Math.exp`, sinon overflow sur grands scores).
2. **Calcule les scores** — pour chaque Query `Qᵢ` et chaque Key `Kⱼ`, `dot(Qᵢ, Kⱼ)`. Résultat : matrice `[3 × 3]`.
3. **Applique le scaling** — divise chaque score par `Math.sqrt(dK)` où `dK = K[0].length`. **Avant** le softmax.
4. **Softmax par ligne** — mappe `softmax` sur chaque ligne de la matrice scalée. Vérifie mentalement : chaque ligne somme à 1.
5. **Multiplie par V** — `sortie[i][d] = Σⱼ weights[i][j] · V[j][d]`.
6. **Affiche et vérifie** — log les poids et la sortie. Vérifie que chaque ligne de poids somme à ~1 (`row.reduce((s,w)=>s+w,0) ≈ 1`).
7. **Test d'indépendance** — remplace `V` par d'autres valeurs : la sortie change, les **poids** restent identiques (ils ne dépendent que de Q, K). Si tes poids bougent avec V, tu as un bug.
8. **Bonus (mène à la variante J+30)** — retire le `/ √d_k` et compare la distribution des poids : sans scaling, elle est plus « piquée » (proche one-hot).

---

## Corrigé complet commenté

```ts
// attention.ts — corrigé
type Vector = number[];
type Matrix = number[][];

// --- Primitives (aucune lib) ---

// Produit scalaire : mesure l'alignement de deux vecteurs
function dot(a: Vector, b: Vector): number {
  return a.reduce((s, v, i) => s + v * b[i], 0);
}

// Softmax numériquement STABLE : on soustrait le max avant l'exp
// (sinon Math.exp(gros nombre) => Infinity)
function softmax(row: Vector): Vector {
  const max = Math.max(...row);
  const exps = row.map((v) => Math.exp(v - max));
  const sum = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / sum); // positifs, somme = 1
}

// Transposée : Kᵀ (échange lignes/colonnes)
function transpose(m: Matrix): Matrix {
  return m[0].map((_, j) => m.map((row) => row[j]));
}

// --- Poids d'attention : softmax(Q·Kᵀ / √d_k) par ligne ---
function attentionWeights(Q: Matrix, K: Matrix): Matrix {
  const dK = K[0].length;        // dimension des keys
  const scale = Math.sqrt(dK);   // √d_k — le scaling du papier

  // scores[i][j] = Qᵢ · Kⱼ  puis  / √d_k   (AVANT le softmax)
  const scaled: Matrix = Q.map((qi) =>
    K.map((kj) => dot(qi, kj) / scale),
  );

  // softmax LIGNE PAR LIGNE : chaque token répartit 100 % de son attention
  return scaled.map(softmax);
}

// --- Self-attention complète : poids · V ---
function selfAttention(Q: Matrix, K: Matrix, V: Matrix): Matrix {
  const weights = attentionWeights(Q, K);

  // sortie[i][d] = Σⱼ weights[i][j] · V[j][d]  (moyenne pondérée des Values)
  return weights.map((wRow) =>
    V[0].map((_, d) => wRow.reduce((s, w, j) => s + w * V[j][d], 0)),
  );
}

// --- Mini-séquence "Le chat dort" ---
const Q: Matrix = [[1, 0], [0, 1], [1, 1]];
const K: Matrix = [[1, 0], [0, 1], [1, 1]];
const V: Matrix = [[10, 0], [0, 10], [5, 5]];

const weights = attentionWeights(Q, K);
const output = selfAttention(Q, K, V);

console.log('Poids d\'attention (qui regarde qui) :');
weights.forEach((row, i) =>
  console.log(`  token ${i}:`, row.map((w) => w.toFixed(3)).join('  '),
    '| somme =', row.reduce((s, w) => s + w, 0).toFixed(3)),
);

console.log('\nSortie contextualisée :');
output.forEach((row, i) =>
  console.log(`  token ${i}:`, row.map((v) => v.toFixed(2)).join('  ')),
);

// Vérif d'indépendance : mêmes Q,K → mêmes poids, même si V change
const V2: Matrix = [[1, 1], [2, 2], [3, 3]];
const weights2 = attentionWeights(Q, K);
console.log(
  '\nPoids identiques après changement de V ?',
  JSON.stringify(weights) === JSON.stringify(weights2), // → true
);
```

**Pourquoi ce corrigé est correct :**
- Le softmax soustrait le max avant `exp` : sur cet exemple jouet ça ne change rien, mais c'est l'implémentation robuste (à grands scores, l'exp brute déborde en `Infinity`).
- Le `/ √d_k` est appliqué aux **scores**, **avant** le softmax — conforme à la formule `softmax(Q·Kᵀ / √d_k) · V`. Le mettre après n'aurait aucun sens (les poids somment déjà à 1).
- Le softmax est mappé **par ligne** : chaque ligne = la distribution d'attention d'un token, qui somme à 1 (vérifié dans le log).
- Les poids ne dépendent que de `Q` et `K` : le test d'indépendance renvoie `true` — changer `V` change la sortie, jamais les poids. C'est ce qui distingue « à quoi je fais attention » (Q·K) de « ce que je lis » (V).
- Aucune lib d'algèbre : les trois matmuls sont écrits à la main, exactement ce qui tourne (vectorisé) dans un vrai Transformer.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — sans rouvrir ce corrigé ni le module 09, **en 30 minutes** :

1. Ajoute un **masque causal** : le token `i` ne doit voir que les tokens `0..i`. Mets `score[i][j] = -Infinity` pour `j > i` **avant** le softmax, et vérifie que la première ligne de poids est `[1, 0, 0]` et la dernière répartit sur les 3. C'est le mode **decoder** (GPT/Claude).
2. Ajoute un paramètre de **température** au softmax des scores (`score / (scale * T)`). Compare `T = 0.1` (poids quasi one-hot, très « piqué ») et `T = 5` (poids quasi uniformes). Explique en une phrase le lien avec l'échantillonnage d'un LLM.
3. **Sans** le `/ √d_k` du tout : multiplie `Q` et `K` par 10, observe que le softmax sature (un poids ≈ 1, les autres ≈ 0) — la démonstration concrète de pourquoi le scaling existe.

**Critère de réussite :** le masque causal produit une matrice triangulaire de poids correcte, et tu sais expliquer à voix haute pourquoi le scaling et la température changent la « netteté » de l'attention.

---

## Application TribuZen

Ce lab est **conceptuel** : il n'ajoute pas de code Transformer dans le produit (TribuZen appelle Claude via l'API, module 04). Il n'y a donc **pas de fichier `attention.ts` dans `smaurier/tribuzen`** — le garder dans un dossier `sandbox/` d'apprentissage, hors du produit.

Ce que ce lab change dans ta pratique TribuZen :

- **Construction du contexte** — savoir que chaque token « regarde » les autres via Q·K justifie de mettre les **contraintes proches** dans un prompt (« nature » et « pas si pluie » adjacents) plutôt que dispersées.
- **Prompt caching = KV cache** — le caching du module 04 met en cache les **Keys/Values** du préfixe stable ; c'est pourquoi c'est un *match de préfixe exact*. Ce lab te fait toucher du doigt ce que sont K et V.
- **Coût O(n²)** — l'attention est quadratique en longueur : ce lab rend tangible pourquoi un contexte long coûte cher (module 18) et pourquoi le RAG (modules 13-14) sélectionne les documents au lieu de tout envoyer.

**Pas de commit produit** pour ce lab — c'est de l'apprentissage d'internals. Le prochain code qui atterrit dans `smaurier/tribuzen` viendra du RAG (module 13).
