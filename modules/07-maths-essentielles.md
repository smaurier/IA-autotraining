---
titre: Maths essentielles pour comprendre les LLM
cours: 18-ia
notions: ["vecteur (number[])", "produit scalaire (dot product)", "norme L2", "similarité cosinus", "matrice (number[][])", "multiplication matrice-vecteur", "gradient et descente de gradient", "softmax et température", "log-vraisemblance (negative log-likelihood)"]
outcomes:
  - sait représenter une donnée IA comme vecteur et calculer un produit scalaire en TypeScript
  - sait implémenter la similarité cosinus et l'utiliser pour comparer deux embeddings
  - sait expliquer à quoi sert la multiplication matrice-vecteur dans une couche de neurones
  - sait implémenter softmax (avec stabilité numérique) et décrire l'effet de la température
  - sait relier la log-vraisemblance négative à la loss d'entraînement d'un LLM
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration]
next: 08-neural-network-from-scratch
libs: []
tribuzen: back-office TribuZen — service de matching qui classe les sorties par similarité cosinus entre le vecteur de profil d'une famille et le vecteur d'une activité
last-reviewed: 2026-07
---

# Maths essentielles pour comprendre les LLM

> **Outcomes — tu sauras FAIRE :** représenter une donnée en vecteur et calculer un produit scalaire, implémenter la similarité cosinus pour comparer deux embeddings, expliquer la multiplication matrice-vecteur d'une couche, coder un softmax numériquement stable, et relier la log-vraisemblance à la loss d'un LLM.
> **Difficulté :** :star::star:
>
> **Changement de registre.** Après 7 modules « utiliser l'IA » (prompting → API → MCP → agents), on ouvre le capot. Ce module ne contient **que** les maths qui reviennent dans le code des modules 08 (réseau de neurones) et 09 (transformer) : vecteurs, produit scalaire, cosinus, matrices, gradient, softmax, log-vraisemblance. Zéro maths gratuites, zéro démonstration formelle. Chaque brique arrive avec son `number[]` en TypeScript. Niveau lycée suffit.

## 1. Cas concret d'abord

Dans TribuZen, tu écris le service de **matching** du back-office : « quelles sorties proposer à la famille Martin ce week-end ? ». Chaque famille et chaque activité sont déjà transformées (par un modèle d'embedding — module 11) en un **vecteur** de nombres qui résume leurs caractéristiques : goût pour la nature, budget, âge des enfants, tolérance à la pluie…

Un collègue a laissé ce squelette — il « marche » mais classe n'importe comment :

```ts
// matching.ts — AVANT (le tri est faux)
type Vector = number[];

const familleMartin: Vector = [0.9, 0.1, 0.8, 0.2]; // nature, ville, plein-air, budget
const activites = [
  { nom: 'Sentier des cascades', vec: [0.85, 0.15, 0.9, 0.3] },
  { nom: 'Musée des sciences',   vec: [0.2, 0.9, 0.1, 0.4] },
  { nom: 'Accrobranche',         vec: [0.8, 0.2, 0.95, 0.6] },
];

// Le collègue additionne les composantes… ça ne mesure RIEN de pertinent
function score(a: Vector, b: Vector): number {
  return a.reduce((s, v, i) => s + v + b[i], 0);
}

const classees = activites
  .map((act) => ({ ...act, s: score(familleMartin, act.vec) }))
  .sort((a, b) => b.s - a.s);
```

**Trois questions concrètes que ce module résout :**

1. Comment mesurer que deux vecteurs « pointent dans la même direction » (mêmes goûts) plutôt que d'additionner des nombres sans sens ? → **produit scalaire** puis **similarité cosinus** (§2).
2. Pourquoi comparer des **angles** (cosinus) plutôt que des **distances** quand une famille a des valeurs globalement plus grandes qu'une autre ? → §4.
3. Comment transformer ces scores bruts en **probabilités** lisibles (« 62 % cascades, 30 % accrobranche, 8 % musée ») ? → **softmax** (§2.5).

À la fin, le tri classera les Martin sur les cascades et l'accrobranche, pas sur le musée.

---

## 2. Théorie complète, concise

### 2.1 Vecteur — la donnée de base

Un vecteur est **une liste ordonnée de nombres**. En TypeScript, c'est un `number[]`. En IA, **tout est vecteur** : un pixel `[r, g, b]`, un mot devenu embedding de 768 ou 1536 dimensions, un profil famille TribuZen.

```ts
type Vector = number[];

// Addition : composante par composante (même longueur obligatoire)
function vectorAdd(a: Vector, b: Vector): Vector {
  if (a.length !== b.length) {
    throw new Error(`Dimensions incompatibles: ${a.length} vs ${b.length}`);
  }
  return a.map((v, i) => v + b[i]);
}
```

> **Analogie :** additionner deux vecteurs, c'est enchaîner deux déplacements sur une carte : 3 pas à l'est puis 4 pas au nord = le vecteur `[3, 4]`.

L'addition seule ne mesure aucune ressemblance (c'est le bug du §1). La ressemblance vient du produit scalaire.

### 2.2 Produit scalaire (dot product)

Le produit scalaire est **l'opération la plus importante en IA**. On multiplie les composantes deux à deux, puis on somme. Le résultat est **un seul nombre** : grand quand les deux vecteurs pointent dans la même direction, ~0 quand ils sont perpendiculaires (sans rapport), négatif quand ils s'opposent.

```ts
function dotProduct(a: Vector, b: Vector): number {
  if (a.length !== b.length) {
    throw new Error(`Dimensions incompatibles: ${a.length} vs ${b.length}`);
  }
  return a.reduce((sum, v, i) => sum + v * b[i], 0);
}

// [1, 0, 1] · [1, 1, 0] = 1*1 + 0*1 + 1*0 = 1
```

Formule :

```
a · b = a₁·b₁ + a₂·b₂ + … + aₙ·bₙ
```

C'est le cœur du mécanisme d'**attention** des transformers (module 09) : un token « regarde » les autres via des produits scalaires entre vecteurs *query* et *key*.

### 2.3 Norme L2 — la longueur d'un vecteur

La norme mesure la **longueur** du vecteur : c'est Pythagore généralisé (racine de la somme des carrés).

```ts
function norm(v: Vector): number {
  return Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
}

// norm([3, 4]) = √(9 + 16) = √25 = 5
```

On a la relation clé : `a · b = ‖a‖ · ‖b‖ · cos(θ)`, où `θ` est l'angle entre les deux vecteurs. C'est de là que sort la similarité cosinus.

### 2.4 Similarité cosinus — comparer des directions

En isolant `cos(θ)` dans la relation ci-dessus, on obtient la **similarité cosinus** : le produit scalaire **normalisé** par les deux longueurs. Elle mesure l'**angle** entre deux vecteurs, indépendamment de leur taille. C'est **la métrique standard** pour comparer des embeddings (et le bon score pour le matching TribuZen).

```ts
function cosineSimilarity(a: Vector, b: Vector): number {
  const nA = norm(a);
  const nB = norm(b);
  if (nA === 0 || nB === 0) return 0; // vecteur nul : pas de direction définie
  return dotProduct(a, b) / (nA * nB);
}
```

Formule :

```
cos(a, b) = (a · b) / (‖a‖ · ‖b‖)

  =  1  → même direction (très similaires)
  =  0  → perpendiculaires (aucun rapport)
  = -1  → sens opposés
```

Différence avec la **distance euclidienne** (`√Σ(aᵢ-bᵢ)²`, la longueur du segment entre deux points) : la distance croît si un vecteur est simplement « plus grand », même goûts identiques. Le cosinus ignore la magnitude et ne regarde que la direction — d'où son usage pour les embeddings, dont seule l'orientation porte le sens.

### 2.5 Softmax — des scores bruts aux probabilités

Softmax transforme un vecteur de scores bruts (les *logits*) en **probabilités qui somment à 1**. C'est la dernière couche de tout LLM : elle donne la probabilité de chaque token suivant. On l'utilise aussi pour présenter les scores de matching TribuZen en pourcentages.

```ts
function softmax(logits: Vector): Vector {
  // Stabilité numérique : soustraire le max évite l'overflow de Math.exp
  const maxLogit = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - maxLogit));
  const sum = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / sum);
}

// softmax([2.0, 1.0, 0.1]) ≈ [0.659, 0.242, 0.099]  (somme = 1)
```

Formule :

```
softmax(x)ᵢ = exp(xᵢ) / Σⱼ exp(xⱼ)
```

> **Piège de stabilité :** sans le `- maxLogit`, `Math.exp` d'un grand logit déborde en `Infinity` et le résultat devient `NaN`. Soustraire le max ne change pas le résultat mathématique (le facteur se simplifie au numérateur et au dénominateur) mais garde les exponentielles bornées.

**Température `T`** : on divise les logits par `T` avant softmax. `T` bas (→ 0) rend la distribution **piquée** (quasi déterministe, on prend presque toujours le max) ; `T` haut (> 1) l'**aplatit** (plus aléatoire, plus « créatif »). C'est le paramètre `temperature` du prompting (module 01).

```ts
function softmaxWithTemperature(logits: Vector, T: number): Vector {
  return softmax(logits.map((l) => l / T));
}
```

### 2.6 Matrice et multiplication matrice-vecteur

Une matrice est un **tableau rectangulaire de nombres** (`number[][]`). En IA, les **poids** d'un réseau sont des matrices : « 7 milliards de paramètres » = 7 milliards de nombres rangés dans des matrices.

L'opération fondamentale d'une **couche** de réseau : multiplier la matrice de poids par le vecteur d'entrée. Chaque ligne de la matrice est un neurone ; sa sortie est le produit scalaire de cette ligne avec l'entrée.

```ts
type Matrix = number[][];

function matVecMul(m: Matrix, v: Vector): Vector {
  if (m[0].length !== v.length) {
    throw new Error(`Incompatibles: matrice ${m.length}x${m[0].length} × vecteur ${v.length}`);
  }
  return m.map((row) => dotProduct(row, v)); // 1 produit scalaire par neurone
}

// Couche 3 entrées → 2 sorties
const W: Matrix = [
  [0.5, -0.3, 0.8], // neurone 1
  [0.1, 0.7, -0.2], // neurone 2
];
matVecMul(W, [1.0, 0.5, 0.3]);
// neurone 1 : 0.5*1 + (-0.3)*0.5 + 0.8*0.3 = 0.59
// neurone 2 : 0.1*1 +  0.7*0.5 + (-0.2)*0.3 = 0.39  → [0.59, 0.39]
```

**Règle de compatibilité :** `(m×n) · (n×p) = (m×p)` — les dimensions internes doivent être égales. Retiens juste que la multiplication matricielle enchaîne des produits scalaires ; le module 08 la recode.

### 2.7 Gradient et descente de gradient

La **dérivée** d'une fonction, c'est sa **pente** : de combien la sortie bouge quand on pousse l'entrée d'un cheveu. Le **gradient** est le vecteur de toutes les dérivées partielles (une par paramètre) ; il pointe dans la direction de plus forte **montée**.

> **Analogie :** tu es sur une colline dans le brouillard. Tu ne vois rien mais tu sens la pente. Le gradient, c'est la direction de la pente la plus raide. Pour **descendre** (minimiser l'erreur), tu marches dans le sens **opposé** au gradient.

C'est **l'algorithme d'apprentissage** : ajuster chaque poids d'un petit pas (`learningRate`) dans le sens opposé au gradient de la loss.

```ts
// Gradient numérique (approximation par différences finies)
function numericalGradient(f: (p: Vector) => number, params: Vector, h = 1e-6): Vector {
  return params.map((_, i) => {
    const plus = [...params];  plus[i]  += h;
    const minus = [...params]; minus[i] -= h;
    return (f(plus) - f(minus)) / (2 * h);
  });
}

// Descente : trouver le minimum de (x-2)² + (y-3)² → (2, 3)
function gradientDescent(loss: (p: Vector) => number, start: Vector, lr: number, steps: number): Vector {
  let params = [...start];
  for (let i = 0; i < steps; i++) {
    const g = numericalGradient(loss, params);
    params = params.map((p, j) => p - lr * g[j]); // pas dans le sens opposé au gradient
  }
  return params;
}
```

**Learning rate** : trop grand → on saute par-dessus le minimum et ça diverge ; trop petit → ça converge mais très lentement. Le bon réglage est un compromis. En vrai, les LLM calculent le gradient par **backpropagation** (analytique, pas numérique) — c'est le sujet du module 08.

### 2.8 Log-vraisemblance et loss d'un LLM

Un LLM prédit, à chaque position, une distribution de probabilités sur le vocabulaire (via softmax). La **vraisemblance** du bon token, c'est la probabilité que le modèle lui a attribuée. On veut la **maximiser**.

En pratique on travaille avec le **log** de cette probabilité :
- le log transforme les produits (proba de toute une phrase = produit des probas) en **sommes**, plus stables numériquement ;
- `log` d'une proba (entre 0 et 1) est **négatif** ; on minimise donc la **log-vraisemblance négative** (NLL), équivalente à maximiser la vraisemblance.

Pour un seul token, la NLL vaut `-log(p_correct)` : c'est exactement la **cross-entropy** utilisée comme loss d'entraînement des LLM.

```ts
// Negative log-likelihood pour le token correct
function nll(probs: Vector, targetIndex: number): number {
  const eps = 1e-15; // éviter log(0) = -Infinity
  return -Math.log(Math.max(probs[targetIndex], eps));
}

const good = softmax([5, 0, 0]); // très confiant sur le token 0
nll(good, 0); // ≈ 0.007  → petite loss (bien)

const bad = softmax([0, 0, 5]);  // confiant… mais sur le mauvais
nll(bad, 0);  // ≈ 5.0    → grosse loss (mauvaise prédiction confiante)
```

> **Intuition :** une prévision météo qui annonce « 90 % de pluie » et qu'il pleut est peu pénalisée ; « 10 % » et il pleut → pénalité énorme. La NLL **punit fort les prédictions confiantes et fausses**. Entraîner un LLM = ajuster les poids par descente de gradient pour baisser la NLL moyenne sur le corpus.

---

## 3. Worked examples

### Exemple 1 — Corriger le matching TribuZen avec la similarité cosinus

On remplace le `score` bidon du §1 par la similarité cosinus, puis on présente les résultats en pourcentages via softmax.

```ts
// matching.ts — APRÈS
type Vector = number[];

function dotProduct(a: Vector, b: Vector): number {
  return a.reduce((s, v, i) => s + v * b[i], 0);
}
function norm(v: Vector): number {
  return Math.sqrt(v.reduce((s, x) => s + x * x, 0));
}
function cosineSimilarity(a: Vector, b: Vector): number {
  const nA = norm(a), nB = norm(b);
  return nA && nB ? dotProduct(a, b) / (nA * nB) : 0;
}
function softmax(logits: Vector): Vector {
  const max = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - max));
  const sum = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / sum);
}

const familleMartin: Vector = [0.9, 0.1, 0.8, 0.2];
const activites = [
  { nom: 'Sentier des cascades', vec: [0.85, 0.15, 0.9, 0.3] },
  { nom: 'Musée des sciences',   vec: [0.2, 0.9, 0.1, 0.4] },
  { nom: 'Accrobranche',         vec: [0.8, 0.2, 0.95, 0.6] },
];

const scores = activites.map((a) => cosineSimilarity(familleMartin, a.vec));
// ≈ [0.987, 0.352, 0.900]  → cascades et accrobranche en tête, musée loin

const probs = softmax(scores.map((s) => s * 8)); // ×8 = "température" basse, tri net
const classees = activites
  .map((a, i) => ({ nom: a.nom, pct: Math.round(probs[i] * 100) }))
  .sort((x, y) => y.pct - x.pct);
// → cascades ~57 %, accrobranche ~40 %, musée ~3 %
```

**Pas à pas :**
1. `cosineSimilarity` compare la **direction** des goûts, pas la somme brute → le musée (profil « ville/intérieur ») tombe à ~0.35 alors que cascades/accrobranche restent ~0.9.
2. On multiplie par 8 avant softmax (température basse) pour accentuer l'écart, puis softmax donne des pourcentages qui somment à 100 %.
3. Le tri final classe enfin les Martin correctement.

### Exemple 2 — Vérifier softmax à la main

Objectif : prouver que ton `softmax([2, 1, 0.1])` est correct sans faire tourner le code.

```
1. Soustraire le max (2) :   [0, -1, -1.9]
2. exp de chaque :           [e^0, e^-1, e^-1.9] = [1, 0.3679, 0.1496]
3. Somme :                   1 + 0.3679 + 0.1496 = 1.5175
4. Diviser chaque par la somme :
   1/1.5175      ≈ 0.659
   0.3679/1.5175 ≈ 0.242
   0.1496/1.5175 ≈ 0.099
5. Contrôle : 0.659 + 0.242 + 0.099 = 1.000  ✓
```

Le token 0 récolte 65,9 % : le plus grand logit gagne la plus grosse part, mais les autres gardent une chance non nulle.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Additionner les composantes pour mesurer une ressemblance

Sommer `aᵢ + bᵢ` (le bug du §1) ne mesure rien : deux vecteurs opposés peuvent donner une grande somme. La ressemblance de **direction** se mesure par produit scalaire, et sa version normalisée (indépendante de la taille) est la similarité cosinus.

### PIÈGE #2 — Confondre distance euclidienne et similarité cosinus

La distance euclidienne grandit si un vecteur est « plus grand », même à goûts identiques. Le cosinus ignore la magnitude et ne regarde que l'angle. Pour des embeddings (seule la direction porte le sens) → **cosinus**. Pour des positions physiques → distance.

### PIÈGE #3 — Softmax sans stabilité numérique

```ts
// ❌ Math.exp(1000) = Infinity → tout le vecteur devient NaN
const exps = logits.map((l) => Math.exp(l));

// ✅ soustraire le max borne les exponentielles, résultat identique
const max = Math.max(...logits);
const exps = logits.map((l) => Math.exp(l - max));
```

### PIÈGE #4 — Croire que « le modèle apprend » est magique

Il n'y a pas de magie : c'est de la **descente de gradient**. On calcule la pente de la loss par rapport à chaque poids, et on pousse chaque poids dans le sens qui fait baisser la loss. Répété des milliards de fois.

### PIÈGE #5 — `log(0)` dans la NLL

Si le modèle attribue une probabilité de 0 au bon token, `-Math.log(0) = Infinity` casse l'entraînement. On **clippe** avec un epsilon : `Math.max(p, 1e-15)`. Même précaution que le `Math.max` de softmax, motif différent.

### PIÈGE #6 — Marcher dans le sens du gradient au lieu du sens opposé

Le gradient pointe vers la **montée**. Pour minimiser, il faut `params - lr * gradient` (moins). Un `+` fait **grimper** la loss et diverger — bug classique quand on recode une descente.

---

## 5. Ancrage TribuZen

Ces maths sont la couche « moteur de matching » du back-office TribuZen, avant même d'introduire un vrai modèle.

**Service de matching** (Exemple 1) — chaque profil famille et chaque activité est un vecteur ; on classe les sorties par **similarité cosinus** entre le vecteur famille et le vecteur activité, puis on présente les scores en pourcentages via **softmax** (température réglable pour un tri plus ou moins tranché). C'est la même métrique qui reviendra dans le RAG (modules 13-15) pour retrouver les activités pertinentes à partir d'une question, et dans l'attention du transformer (module 09).

**Pourquoi le comprendre maintenant** : au module 11, les vecteurs viendront d'un vrai modèle d'embedding et seront stockés dans pgvector (qui calcule le cosinus pour toi). Savoir ce que fait `<=>` (l'opérateur de distance cosinus de pgvector) évite de traiter la recherche vectorielle comme une boîte noire.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      matching/
        vector-math.ts       ← dotProduct, norm, cosineSimilarity, softmax
        match.service.ts      ← classe les activités pour une famille (Exemple 1)
```

---

## 6. Points clés

1. Un vecteur (`number[]`) est la donnée de base de l'IA ; additionner deux vecteurs ne mesure aucune ressemblance.
2. Le produit scalaire (`Σ aᵢ·bᵢ`) mesure l'alignement de deux vecteurs — grand si même direction, ~0 si perpendiculaires.
3. La norme L2 (`√Σ xᵢ²`) est la longueur d'un vecteur ; `a·b = ‖a‖·‖b‖·cos(θ)`.
4. La similarité cosinus = produit scalaire normalisé ∈ [-1, 1] ; métrique standard des embeddings, insensible à la magnitude.
5. Une matrice range les poids ; une couche de réseau = multiplication matrice-vecteur = un produit scalaire par neurone.
6. Softmax transforme des logits en probabilités (somme = 1) ; toujours soustraire le max pour la stabilité ; la température aplatit ou pique la distribution.
7. Le gradient est le vecteur des dérivées partielles ; la descente de gradient ajuste les poids dans le sens **opposé** au gradient (learning rate = taille du pas).
8. La loss d'un LLM est la log-vraisemblance négative (`-log p_correct`, = cross-entropy) ; elle punit fort les prédictions confiantes et fausses.

## 7. Seeds Anki

```
Pourquoi additionner deux vecteurs ne mesure-t-il pas leur ressemblance ?|L'addition composante par composante ne dit rien de l'alignement : deux vecteurs opposés peuvent donner une grande somme. La ressemblance de direction se mesure par le produit scalaire, normalisé en similarité cosinus.
Comment calcule-t-on un produit scalaire et que mesure-t-il ?|On multiplie les composantes deux à deux et on somme (Σ aᵢ·bᵢ). Le résultat est un seul nombre : grand si les vecteurs pointent dans la même direction, ~0 s'ils sont perpendiculaires, négatif s'ils s'opposent.
Quelle est la formule de la similarité cosinus et pourquoi la préférer à la distance euclidienne pour des embeddings ?|cos(a,b) = (a·b) / (‖a‖·‖b‖), dans [-1, 1]. Elle mesure l'angle (la direction), pas la magnitude ; pour des embeddings seule la direction porte le sens, alors que la distance euclidienne grandit si un vecteur est simplement plus grand.
Que fait softmax et pourquoi soustraire le max avant les exponentielles ?|Softmax transforme des logits en probabilités qui somment à 1 : exp(xᵢ)/Σexp(xⱼ). On soustrait le max pour éviter que Math.exp déborde en Infinity (résultat NaN) ; le résultat mathématique est identique.
Quel est l'effet de la température dans softmax ?|On divise les logits par T avant softmax. T bas (→0) pique la distribution (quasi déterministe, on prend le max) ; T haut (>1) l'aplatit (plus aléatoire/créatif). C'est le paramètre temperature du prompting.
À quoi sert la multiplication matrice-vecteur dans un réseau de neurones ?|Une couche multiplie sa matrice de poids par le vecteur d'entrée : chaque ligne est un neurone, sa sortie est le produit scalaire de cette ligne avec l'entrée. Règle de dimensions : (m×n)·(n×p) = (m×p).
Qu'est-ce que le gradient et dans quel sens la descente de gradient déplace-t-elle les poids ?|Le gradient est le vecteur des dérivées partielles ; il pointe vers la montée la plus raide. Pour minimiser la loss on va dans le sens OPPOSÉ : params = params - learningRate * gradient.
Pourquoi la loss d'un LLM est-elle la log-vraisemblance négative ?|Le modèle prédit une proba pour le bon token ; on veut la maximiser. Le log transforme les produits en sommes stables et est négatif pour une proba <1, donc on minimise -log(p_correct) (= cross-entropy), qui punit fort les prédictions confiantes et fausses.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-07-maths-essentielles/README.md`. Coder `dotProduct`, `cosineSimilarity` et `softmax` en TypeScript pur, les vérifier **à la main** sur des cas donnés, puis classer trois activités pour une famille TribuZen. Grille + coach + variante J+30, zéro harnais auto-correcteur.
