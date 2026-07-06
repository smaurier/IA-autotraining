# Lab 08 — Réseau de neurones from scratch en TypeScript

> **Outcome :** à la fin, tu sais coder un réseau de neurones à une couche cachée (neurone → couche dense → forward → loss → backpropagation → boucle d'entraînement) en TypeScript pur, et l'entraîner jusqu'à convergence sur un jeu jouet non linéaire.
> **Vrai outil :** TypeScript + `tsx` (exécution directe, aucun framework ML — pas de TensorFlow/PyTorch/brain.js). Tu écris **tout** le code toi-même.
> **Feedback :** le coach valide en session (loss qui converge, prédictions correctes, backprop vérifiée) — pas de test-runner auto-correcteur.

---

## Énoncé

Tu construis un mini-classifieur pour TribuZen : **« cette suggestion de sortie plaira-t-elle à la famille ? »**. Chaque sortie a deux features normalisées `[coutNormalise, distanceNormalisee]` (dans `[0, 1]`). La famille aime les **extrêmes concordants** (proche + pas cher, ou loin + cher) mais pas les **mélanges** — c'est un motif **XOR**, non linéairement séparable. Un neurone seul plafonne à 50 % : il te faut une couche cachée.

Tu codes, **from scratch et sans framework**, un réseau `[2, 4, 1]` (2 entrées → 4 neurones cachés → 1 sortie) et tu l'entraînes par gradient descent jusqu'à ce qu'il classe correctement les 4 cas.

**Jeu de données (à copier tel quel) :**

```ts
type Vector = number[];

const data: Array<{ input: Vector; target: Vector }> = [
  { input: [0, 0], target: [1] }, // proche + pas cher → plaît
  { input: [0, 1], target: [0] }, // proche mais cher → non
  { input: [1, 0], target: [0] }, // loin mais pas cher → non
  { input: [1, 1], target: [1] }, // loin + cher (escapade) → plaît
];
```

**Contraintes :**
- Zéro dépendance ML. Uniquement `Math.*` et du TypeScript.
- Pas de gap-fill : tu écris les fonctions complètes à partir du starter ci-dessous.
- Couche cachée en `relu`, couche de sortie en `sigmoid`.
- Loss = MSE. Optimiseur = gradient descent simple.

### Starter minimal

Crée `exercise.ts` dans un dossier avec `tsx` disponible (`npm i -D tsx typescript`), puis lance `npx tsx exercise.ts`.

```ts
// exercise.ts — starter (à compléter)
type Vector = number[];
type Matrix = number[][];

// --- 1. Utilitaires : à toi de coder dot, sigmoid, sigmoidPrime, relu, reluPrime ---

// --- 2. Couche dense ---
interface DenseLayer {
  weights: Matrix;
  biases: Vector;
  activation: 'sigmoid' | 'relu';
  lastInputs?: Vector;
  lastZ?: Vector;
}

// createLayer(inSize, outSize, activation) : init aléatoire (casse la symétrie), biais à 0
// layerForward(layer, inputs) : z = W·x + b, mémorise x et z, retourne f(z)
// layerBackward(layer, dOut) : renvoie { dWeights, dBiases, dInputs }

// --- 3. Réseau + boucle d'entraînement ---
const data: Array<{ input: Vector; target: Vector }> = [
  { input: [0, 0], target: [1] },
  { input: [0, 1], target: [0] },
  { input: [1, 0], target: [0] },
  { input: [1, 1], target: [1] },
];

// Construis un réseau [2, 4, 1], entraîne-le, affiche loss toutes les 1000 epochs,
// puis les 4 prédictions finales.
```

---

## Étapes (en friction)

1. **Utilitaires** — code `dot(a, b)` (produit scalaire), `sigmoid`, `sigmoidPrime` (= `s*(1-s)`), `relu`, `reluPrime` (= `z>0 ? 1 : 0`).
2. **`createLayer`** — matrice `weights[outSize][inSize]` init aléatoire (ex. `(Math.random()*2-1) * Math.sqrt(2/(inSize+outSize))`), biais à 0. Pourquoi pas des zéros partout ? (réponds-toi à voix haute).
3. **`layerForward`** — calcule `z[i] = dot(weights[i], inputs) + biases[i]`, **mémorise** `lastInputs` et `lastZ`, retourne `z.map(f)`. Sans la mémorisation, le backward sera faux.
4. **`layerBackward`** — dans l'ordre : `dZ = dOut ⊙ f'(z)`, puis `dWeights[i][j] = dZ[i] * x[j]`, `dBiases = dZ`, `dInputs[j] = Σ_i W[i][j] * dZ[i]`.
5. **Forward réseau** — enchaîne les couches (`reduce`).
6. **Gradient de la loss** — `dOut = y.map((o, i) => (2 / y.length) * (o - target[i]))`.
7. **Boucle d'entraînement** — pour chaque epoch, pour chaque exemple : forward → `dOut` → backward couche par couche **de la dernière à la première** → `w -= lr * dW`, `b -= lr * dB`, puis `dOut = dInputs`. `lr ≈ 0.1`, ~5000 epochs.
8. **Vérifie la convergence** — la loss doit descendre nettement sous `0.05`, et les 4 prédictions coller aux cibles (±0.1). Si elle stagne à ~0.25 : relance (init malchanceuse) ou agrandis la couche cachée.
9. **Bonus gradient checking** — pour un poids, compare ton gradient analytique à `(loss(w+ε) - loss(w-ε)) / (2ε)` avec `ε=1e-5`. Écart attendu < `1e-4`.

---

## Corrigé complet commenté

```ts
// exercise.ts — corrigé complet
type Vector = number[];
type Matrix = number[][];

// --- 1. Utilitaires ---
const dot = (a: Vector, b: Vector): number =>
  a.reduce((s, v, i) => s + v * b[i], 0);

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));
// dérivée exprimée à partir de la sortie : pas besoin de recalculer exp
const sigmoidPrime = (z: number): number => { const s = sigmoid(z); return s * (1 - s); };
const relu = (z: number): number => Math.max(0, z);
const reluPrime = (z: number): number => (z > 0 ? 1 : 0);

// --- 2. Couche dense ---
interface DenseLayer {
  weights: Matrix; biases: Vector; activation: 'sigmoid' | 'relu';
  lastInputs?: Vector; lastZ?: Vector;
}

function createLayer(inSize: number, outSize: number, activation: 'sigmoid' | 'relu'): DenseLayer {
  // Init aléatoire (variante Xavier) : casse la symétrie entre neurones.
  // Des zéros partout → tous les neurones apprennent la même chose (gradient identique).
  const scale = Math.sqrt(2 / (inSize + outSize));
  const weights = Array.from({ length: outSize }, () =>
    Array.from({ length: inSize }, () => (Math.random() * 2 - 1) * scale));
  return { weights, biases: new Array(outSize).fill(0), activation };
}

function layerForward(layer: DenseLayer, inputs: Vector): Vector {
  const f = layer.activation === 'sigmoid' ? sigmoid : relu;
  // z = W·x + b (une entrée du vecteur z par neurone)
  const z = layer.weights.map((row, i) => dot(row, inputs) + layer.biases[i]);
  // MÉMORISATION indispensable au backward : x pour dW, z pour f'(z)
  layer.lastInputs = inputs;
  layer.lastZ = z;
  return z.map(f);
}

function layerBackward(layer: DenseLayer, dOut: Vector) {
  const fPrime = layer.activation === 'sigmoid' ? sigmoidPrime : reluPrime;
  const x = layer.lastInputs!;
  const z = layer.lastZ!;
  // 1. À travers l'activation : passer dOut (grad sur a) à dZ (grad sur z)
  const dZ = dOut.map((d, i) => d * fPrime(z[i]));
  // 2. Gradient des poids = produit externe dZ ⊗ x
  const dWeights = dZ.map((dz) => x.map((xj) => dz * xj));
  // 3. Gradient des biais = dZ
  const dBiases = [...dZ];
  // 4. Gradient à propager vers la couche précédente : Wᵀ · dZ
  const dInputs = x.map((_, j) =>
    dZ.reduce((s, dz, i) => s + layer.weights[i][j] * dz, 0));
  return { dWeights, dBiases, dInputs };
}

// --- 3. Réseau [2, 4, 1] ---
const net: DenseLayer[] = [
  createLayer(2, 4, 'relu'),    // couche cachée
  createLayer(4, 1, 'sigmoid'), // sortie = probabilité "plaît"
];

const data: Array<{ input: Vector; target: Vector }> = [
  { input: [0, 0], target: [1] },
  { input: [0, 1], target: [0] },
  { input: [1, 0], target: [0] },
  { input: [1, 1], target: [1] },
];

const forward = (input: Vector): Vector =>
  net.reduce((cur, layer) => layerForward(layer, cur), input);

// --- 4. Boucle d'entraînement ---
const lr = 0.1;
for (let epoch = 0; epoch <= 5000; epoch++) {
  let loss = 0;
  for (const { input, target } of data) {
    const y = forward(input);
    loss += (y[0] - target[0]) ** 2;                 // MSE (n=1 ici)
    // Gradient de la loss par rapport à la sortie
    let dOut: Vector = y.map((o, i) => (2 / y.length) * (o - target[i]));
    // Backward : de la DERNIÈRE couche à la première
    for (let i = net.length - 1; i >= 0; i--) {
      const g = layerBackward(net[i], dOut);
      // Gradient descent (signe MOINS : on descend la pente)
      for (let r = 0; r < net[i].weights.length; r++) {
        for (let c = 0; c < net[i].weights[r].length; c++) {
          net[i].weights[r][c] -= lr * g.dWeights[r][c];
        }
        net[i].biases[r] -= lr * g.dBiases[r];
      }
      dOut = g.dInputs; // le gradient remonte d'une couche
    }
  }
  if (epoch % 1000 === 0) {
    console.log(`epoch ${epoch}: loss = ${(loss / data.length).toFixed(5)}`);
  }
}

// --- 5. Résultats ---
console.log('\nPrédictions finales :');
for (const { input, target } of data) {
  const y = forward(input);
  const ok = Math.round(y[0]) === target[0] ? '✓' : '✗';
  console.log(`  ${input} → ${y[0].toFixed(3)} (cible ${target[0]}) ${ok}`);
}
```

**Pourquoi ce corrigé est correct :**
- **Ordre du backward strict** : d'abord passer par la dérivée de l'activation (`dZ`), *ensuite* seulement calculer `dWeights` et `dInputs`. Inverser donne des gradients faux (piège #3 du module).
- **Signe `-=`** dans la mise à jour : gradient *descent*. Un `+=` fait diverger la loss.
- **`dOut = g.dInputs`** boucle la rétro-propagation : la sortie `dInputs` d'une couche est l'entrée `dOut` de la précédente.
- **ReLU en caché + sigmoid en sortie** : la non-linéarité cachée permet de « plier » l'espace (indispensable pour XOR) ; la sigmoid de sortie borne la prédiction dans `]0,1[` (probabilité).

> **Attendu à l'exécution** : la loss part de ~0.25 et descend sous ~0.01 ; les 4 prédictions convergent vers ~0.97 / ~0.03 / ~0.03 / ~0.97. Selon l'init aléatoire, certains runs stagnent — relancer suffit généralement.

---

## Variante J+30 (fading)

**Même réseau, contraintes ajoutées — de mémoire, sans rouvrir ce corrigé ni le module, en 40 minutes :**

1. Remplace la loss MSE par la **binary cross-entropy** : `BCE = -(t·log(y) + (1-t)·log(1-y))`, avec son gradient de sortie `∂BCE/∂y = (y - t) / (y·(1-y))` (clampe `y` dans `[1e-7, 1-1e-7]` pour éviter `log(0)`).
2. Ajoute un **gradient checking** sur un poids de la couche de sortie (dérivée numérique centrée `ε=1e-5`) et vérifie que l'écart avec ton gradient analytique est < `1e-4`.
3. Rends l'architecture **paramétrable** : une fonction `createNetwork(sizes: number[])` qui construit les couches (toutes ReLU sauf la dernière sigmoid) à partir de `[2, 8, 4, 1]` par exemple.

**Critère de réussite :** le réseau converge toujours sur le motif « plaira ? », le gradient checking passe, et changer `sizes` ne casse rien.

---

## Application TribuZen

Ce lab vit dans un dossier d'expérimentation de `smaurier/tribuzen`, **hors du build de prod** (TribuZen n'embarque pas de réseau codé à la main) :

```
tribuzen/
  labs/
    ml-from-scratch/
      mini-net.ts          ← le réseau [2,4,1] + boucle d'entraînement
      gradient-check.ts     ← la vérification numérique (variante J+30)
```

**De ce jouet au vrai produit :**
- Les deux features `[coutNormalise, distanceNormalisee]` préfigurent le vrai **scoring de suggestions de sorties** — qui, en prod, passera par un embedding (module 11) + une règle métier ou un appel LLM (module 04), pas par ce réseau.
- L'intérêt réel : après ce lab, tu lis « forward pass », « gradient », « loss », « fine-tuning » sans être perdu — prérequis direct des modules 09 (Transformer) et 10 (entraînement & fine-tuning).

**Commit cible :**
```
chore(labs): mini réseau de neurones from scratch (forward, backprop, gradient descent) sur jeu jouet
```
