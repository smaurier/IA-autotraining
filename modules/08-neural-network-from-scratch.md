---
titre: Réseau de neurones from scratch en TypeScript
cours: 18-ia
notions: ["neurone / perceptron", "couche dense (weights, bias)", "forward pass", "fonctions d'activation (sigmoid, ReLU)", "fonction de loss (MSE, binary cross-entropy)", "backpropagation (chain rule)", "gradient descent (learning rate)", "boucle d'entraînement (epochs)", "limite du perceptron (XOR non linéairement séparable)"]
outcomes:
  - sait implémenter un neurone puis une couche dense en TypeScript sans framework
  - sait coder le forward pass d'un MLP avec sigmoid ou ReLU
  - sait calculer une loss (MSE) et son gradient par rapport à la sortie
  - sait dériver et coder la backpropagation d'une couche via la chain rule
  - sait écrire une boucle d'entraînement (epochs + gradient descent) et entraîner un mini-réseau sur un jeu jouet
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles]
next: 09-transformer-et-attention
libs: []
tribuzen: labo interne TribuZen — mini-classifieur "cette suggestion de sortie plaira-t-elle à la famille ?" codé from scratch pour comprendre ce qui tourne sous l'API
last-reviewed: 2026-07
---

# Réseau de neurones from scratch en TypeScript

> **Outcomes — tu sauras FAIRE :** coder un neurone puis une couche dense en TypeScript pur, propager un forward pass avec sigmoid/ReLU, calculer une loss et son gradient, dériver et implémenter la backpropagation, et entraîner un mini-réseau sur un jeu jouet.
> **Difficulté :** :star::star::star::star:
>
> **Portée :** ce module est le plus mathématique du cours. On construit **tout à la main**, sans TensorFlow ni PyTorch ni `brain.js` — l'objectif est de *comprendre*, pas de produire du code de prod. Les maths (dérivées, produit scalaire, gradient) sont supposées acquises du **module 07**. L'architecture Transformer qui empile ces briques est le sujet du **module 09**.
>
> **Faits stables :** les formules ici (dérivée de sigmoid, gradient MSE, chain rule) sont des mathématiques standard, invariantes depuis les années 1980. Aucune API externe n'est en jeu.

## 1. Cas concret d'abord

Dans TribuZen, tu veux un petit modèle qui répond à une question binaire : **« cette suggestion de sortie plaira-t-elle à la famille ? »**. Chaque sortie est décrite par deux features normalisées entre 0 et 1 : `coutNormalise` (0 = gratuit, 1 = cher) et `distanceNormalisee` (0 = à côté, 1 = loin). La famille a historiquement aimé les sorties **proches ET pas chères**, ou **loin ET chères** (une vraie escapade), mais pas les combinaisons mixtes.

Un collègue a bricolé un « scoring » linéaire — et il ne marche jamais bien :

```ts
// score-sortie.ts — AVANT (un seul neurone linéaire, ne peut PAS apprendre ce motif)
function plaira(cout: number, distance: number): number {
  const w1 = 0.5, w2 = 0.5, b = -0.5;
  return w1 * cout + w2 * distance + b > 0 ? 1 : 0;
}
```

Ce motif « aime les extrêmes concordants, pas les mélanges » est exactement un **XOR** déguisé : aucune droite ne sépare les cas « plaît » des cas « ne plaît pas ». Un seul neurone (une seule frontière droite) échouera **toujours**.

**Ce que ce module construit pour résoudre ça :**

1. Un **neurone**, puis une **couche dense** paramétrable (sigmoid / ReLU).
2. Le **forward pass** d'un réseau à une couche cachée (un MLP).
3. La **loss** (MSE) et son **gradient**, puis la **backpropagation** (chain rule) pour savoir *dans quel sens* corriger chaque poids.
4. Une **boucle d'entraînement** (gradient descent sur des epochs) qui fait converger le réseau.

À la fin, un réseau `[2, 4, 1]` entraîné apprendra ce motif non linéaire — là où le neurone unique plafonne à 50 % de justesse.

---

## 2. Théorie complète, concise

### 2.1 Le neurone (perceptron)

Un neurone prend un vecteur d'entrées `x`, le combine avec un vecteur de **poids** `w` et un **biais** `b`, puis passe le résultat dans une **fonction d'activation** `f` :

```
z = w · x + b        (somme pondérée, un scalaire)
a = f(z)             (activation)
```

Le produit scalaire `w · x` mesure « à quel point l'entrée ressemble à ce que le neurone cherche ». Le biais `b` décale le seuil de déclenchement. Sans activation, un neurone n'est qu'une fonction **affine** — c'est l'activation non linéaire qui donne sa puissance au réseau.

```ts
type Vector = number[];

function dot(a: Vector, b: Vector): number {
  return a.reduce((sum, v, i) => sum + v * b[i], 0);
}

function neuronForward(weights: Vector, bias: number, inputs: Vector): number {
  const z = dot(weights, inputs) + bias;
  return sigmoid(z); // activation, définie en 2.2
}
```

### 2.2 Fonctions d'activation

Deux activations suffisent pour ce module.

**Sigmoid** — écrase tout réel dans `]0, 1[`. Utile en **sortie** d'un classifieur binaire (probabilité).

```
sigmoid(z) = 1 / (1 + e^(-z))
sigmoid'(z) = sigmoid(z) * (1 - sigmoid(z))    ← dérivée très pratique
```

**ReLU** (Rectified Linear Unit) — `max(0, z)`. Standard en **couches cachées** : pas de saturation pour les grands `z`, donc pas de « vanishing gradient », et dérivée triviale.

```
relu(z) = max(0, z)
relu'(z) = 1 si z > 0, sinon 0
```

```ts
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}
function sigmoidPrime(z: number): number {
  const s = sigmoid(z);
  return s * (1 - s);
}
function relu(z: number): number {
  return Math.max(0, z);
}
function reluPrime(z: number): number {
  return z > 0 ? 1 : 0;
}
```

> **Analogie :** l'activation est le « gradateur » du neurone. Sans elle, empiler dix couches linéaires revient à une seule (la composée de fonctions affines est affine). La non-linéarité est ce qui permet au réseau de *plier* l'espace des données.

### 2.3 La couche dense

Une couche dense = plusieurs neurones qui partagent les mêmes entrées. On stocke les poids dans une **matrice** `weights[outputSize][inputSize]` et les biais dans un vecteur.

```ts
type Matrix = number[][];

interface DenseLayer {
  weights: Matrix;              // [outputSize][inputSize]
  biases: Vector;               // [outputSize]
  activation: 'sigmoid' | 'relu';
  // état mémorisé au forward, nécessaire au backward :
  lastInputs?: Vector;          // x
  lastZ?: Vector;               // z = W·x + b (avant activation)
}

function createLayer(
  inputSize: number,
  outputSize: number,
  activation: 'sigmoid' | 'relu',
): DenseLayer {
  // Init aléatoire petite (variante Xavier) — casse la symétrie entre neurones.
  const scale = Math.sqrt(2 / (inputSize + outputSize));
  const weights = Array.from({ length: outputSize }, () =>
    Array.from({ length: inputSize }, () => (Math.random() * 2 - 1) * scale),
  );
  return { weights, biases: new Array(outputSize).fill(0), activation };
}
```

> **Pourquoi une init aléatoire ?** Si tous les poids valent 0, tous les neurones d'une couche calculent la même chose et reçoivent le même gradient : ils restent identiques pour toujours. L'aléatoire **casse la symétrie**.

### 2.4 Forward pass

Le forward propage l'entrée couche après couche. On **mémorise** `x` et `z` à chaque couche — le backward en aura besoin.

```ts
function layerForward(layer: DenseLayer, inputs: Vector): Vector {
  const f = layer.activation === 'sigmoid' ? sigmoid : relu;
  const z = layer.weights.map((row, i) => dot(row, inputs) + layer.biases[i]);
  layer.lastInputs = inputs; // mémorisation pour le backward
  layer.lastZ = z;
  return z.map(f);
}

function networkForward(layers: DenseLayer[], inputs: Vector): Vector {
  return layers.reduce((current, layer) => layerForward(layer, current), inputs);
}
```

### 2.5 Loss — mesurer l'erreur

La **loss** quantifie l'écart entre la prédiction `y` et la cible `t`. Deux classiques :

**MSE** (Mean Squared Error) — simple, on l'utilise dans ce module.

```
MSE(y, t) = (1/n) * Σ (yᵢ - tᵢ)²
```

**Binary cross-entropy** — plus adaptée à la classification binaire (probabilités), mentionnée pour la culture.

```
BCE(y, t) = -( t * log(y) + (1 - t) * log(1 - y) )
```

```ts
function mse(predicted: Vector, target: Vector): number {
  const n = predicted.length;
  return predicted.reduce((s, p, i) => s + (p - target[i]) ** 2, 0) / n;
}
```

Ce qui compte pour l'apprentissage n'est pas la valeur de la loss, mais **son gradient** : la direction qui la fait baisser.

### 2.6 Backpropagation — la chain rule

On veut `∂L/∂w` pour **chaque** poids : de combien la loss change si on bouge ce poids. Le réseau est une composition de fonctions ; la **chain rule** (règle de la chaîne, module 07) dit que la dérivée d'une composition est le **produit** des dérivées le long du chemin.

```
Chemin d'un poids w vers la loss :   w → z → a → ... → L

∂L/∂w = ∂L/∂a · ∂a/∂z · ∂z/∂w
        └──────┬──────┘   └─┬─┘
        "gradient qui       "dérivée locale
         arrive de la        de la couche"
         couche suivante"
```

Pour **une** couche dense, en notant `dOut = ∂L/∂a` (gradient reçu de la couche d'après), on calcule trois choses :

```
dZ      = dOut ⊙ f'(z)              (⊙ = produit élément par élément)
∂L/∂W   = dZ ⊗ xᵀ                   (produit externe : dW[i][j] = dZ[i] * x[j])
∂L/∂b   = dZ
∂L/∂x   = Wᵀ · dZ                   (gradient à propager vers la couche précédente)
```

Le dernier terme, `∂L/∂x`, devient le `dOut` de la couche précédente : c'est ça, « rétro-propager » — le gradient remonte de la sortie vers l'entrée.

```ts
interface Gradients {
  dWeights: Matrix;
  dBiases: Vector;
  dInputs: Vector; // gradient pour la couche précédente
}

function layerBackward(layer: DenseLayer, dOut: Vector): Gradients {
  const fPrime = layer.activation === 'sigmoid' ? sigmoidPrime : reluPrime;
  const x = layer.lastInputs!;
  const z = layer.lastZ!;

  // 1. À travers l'activation : dZ = dOut ⊙ f'(z)
  const dZ = dOut.map((d, i) => d * fPrime(z[i]));

  // 2. Gradient des poids : produit externe dZ ⊗ x
  const dWeights = dZ.map((dz) => x.map((xj) => dz * xj));

  // 3. Gradient des biais = dZ
  const dBiases = [...dZ];

  // 4. Gradient à propager : dInputs = Wᵀ · dZ
  const dInputs = x.map((_, j) =>
    dZ.reduce((s, dz, i) => s + layer.weights[i][j] * dz, 0),
  );

  return { dWeights, dBiases, dInputs };
}
```

Le point de départ du backward est le **gradient de la loss par rapport à la sortie du réseau**. Pour la MSE :

```
∂MSE/∂yᵢ = (2/n) * (yᵢ - tᵢ)
```

### 2.7 Gradient descent — corriger les poids

Une fois `∂L/∂w` connu, on descend la pente : on soustrait le gradient, dosé par le **learning rate** `lr`.

```
w ← w - lr * ∂L/∂w
b ← b - lr * ∂L/∂b
```

Le learning rate est l'hyperparamètre le plus sensible : trop grand, l'entraînement **diverge** (oscille, explose) ; trop petit, il **rampe**. Ordre de grandeur usuel : `0.01` à `0.5` pour un jouet comme celui-ci.

### 2.8 La boucle d'entraînement (epochs)

Une **epoch** = un passage sur tout le jeu de données. À chaque exemple : forward → loss → backward → mise à jour. On répète sur de nombreuses epochs jusqu'à ce que la loss se stabilise bas.

```
pour chaque epoch :
    pour chaque (x, t) du dataset :
        y      = forward(x)
        dOut   = (2/n) * (y - t)          # gradient de la loss
        pour chaque couche, de la DERNIÈRE à la PREMIÈRE :
            grads = backward(couche, dOut)
            couche.weights -= lr * grads.dWeights
            couche.biases  -= lr * grads.dBiases
            dOut = grads.dInputs           # on remonte
```

### 2.9 Pourquoi une couche cachée ? (la limite du perceptron)

Le cas concret est un XOR : les classes ne sont **pas linéairement séparables** — aucune droite ne les sépare.

```
         distance
            1 │  ●(0,1)          ○(1,1)
              │
              │  ○(0,0)          ●(1,1→0 ? )
            0 │  ○(0,0)          ●(1,0)
              └──────────────────── coût
                 0                1

  ● = "plaît"   ○ = "ne plaît pas"
  Aucune droite unique ne sépare les ● des ○.
```

Un neurone seul ne trace qu'**une** frontière droite → plafond à 50 %. Une **couche cachée** compose plusieurs frontières et « plie » l'espace pour rendre les classes séparables. C'est le théorème d'approximation universelle en action : un MLP avec une couche cachée suffisante peut approximer n'importe quelle fonction continue.

---

## 3. Worked examples

### Exemple 1 — Un réseau `[2, 4, 1]` qui apprend le motif « plaira ? » (résout le cas concret)

On assemble tout : deux couches (cachée ReLU, sortie sigmoid), entraînées par gradient descent sur les 4 cas du motif XOR de TribuZen.

```ts
// mini-net.ts — réseau complet from scratch
type Vector = number[];
type Matrix = number[][];

const dot = (a: Vector, b: Vector) => a.reduce((s, v, i) => s + v * b[i], 0);
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const sigmoidPrime = (z: number) => { const s = sigmoid(z); return s * (1 - s); };
const relu = (z: number) => Math.max(0, z);
const reluPrime = (z: number) => (z > 0 ? 1 : 0);

interface DenseLayer {
  weights: Matrix; biases: Vector; activation: 'sigmoid' | 'relu';
  lastInputs?: Vector; lastZ?: Vector;
}

function createLayer(inSize: number, outSize: number, activation: 'sigmoid' | 'relu'): DenseLayer {
  const scale = Math.sqrt(2 / (inSize + outSize));
  const weights = Array.from({ length: outSize }, () =>
    Array.from({ length: inSize }, () => (Math.random() * 2 - 1) * scale));
  return { weights, biases: new Array(outSize).fill(0), activation };
}

function layerForward(layer: DenseLayer, inputs: Vector): Vector {
  const f = layer.activation === 'sigmoid' ? sigmoid : relu;
  const z = layer.weights.map((row, i) => dot(row, inputs) + layer.biases[i]);
  layer.lastInputs = inputs; layer.lastZ = z;
  return z.map(f);
}

function layerBackward(layer: DenseLayer, dOut: Vector) {
  const fPrime = layer.activation === 'sigmoid' ? sigmoidPrime : reluPrime;
  const x = layer.lastInputs!, z = layer.lastZ!;
  const dZ = dOut.map((d, i) => d * fPrime(z[i]));         // à travers l'activation
  const dWeights = dZ.map((dz) => x.map((xj) => dz * xj)); // produit externe
  const dBiases = [...dZ];
  const dInputs = x.map((_, j) => dZ.reduce((s, dz, i) => s + layer.weights[i][j] * dz, 0));
  return { dWeights, dBiases, dInputs };
}

// --- Réseau [2, 4, 1] : cachée ReLU + sortie sigmoid ---
const net: DenseLayer[] = [
  createLayer(2, 4, 'relu'),
  createLayer(4, 1, 'sigmoid'),
];

// Motif "plaira ?" = XOR : extrêmes concordants → 1, mélanges → 0
const data: Array<{ input: Vector; target: Vector }> = [
  { input: [0, 0], target: [1] }, // proche + pas cher → plaît
  { input: [0, 1], target: [0] }, // proche mais cher → non
  { input: [1, 0], target: [0] }, // loin mais pas cher → non
  { input: [1, 1], target: [1] }, // loin + cher (vraie escapade) → plaît
];

const lr = 0.1;
for (let epoch = 0; epoch <= 5000; epoch++) {
  let loss = 0;
  for (const { input, target } of data) {
    // 1. Forward
    const y = net.reduce((cur, layer) => layerForward(layer, cur), input);
    // 2. Loss (MSE) + son gradient
    loss += (y[0] - target[0]) ** 2;
    let dOut: Vector = y.map((o, i) => (2 / y.length) * (o - target[i]));
    // 3. Backward : de la dernière couche à la première
    for (let i = net.length - 1; i >= 0; i--) {
      const g = layerBackward(net[i], dOut);
      // 4. Gradient descent
      for (let r = 0; r < net[i].weights.length; r++) {
        for (let c = 0; c < net[i].weights[r].length; c++) {
          net[i].weights[r][c] -= lr * g.dWeights[r][c];
        }
        net[i].biases[r] -= lr * g.dBiases[r];
      }
      dOut = g.dInputs; // on remonte le gradient
    }
  }
  if (epoch % 1000 === 0) {
    console.log(`epoch ${epoch}: loss = ${(loss / data.length).toFixed(5)}`);
  }
}

console.log('\nPrédictions finales :');
for (const { input, target } of data) {
  const y = net.reduce((cur, layer) => layerForward(layer, cur), input);
  console.log(`  ${input} → ${y[0].toFixed(3)} (cible ${target[0]})`);
}
```

**Ce que fait ce code, pas à pas :**
1. Le réseau `[2, 4, 1]` a une couche cachée de 4 neurones ReLU — assez pour « plier » l'espace 2D.
2. Chaque exemple fait un forward, on lit la loss MSE et son gradient `dOut = (2/n)(y − t)`.
3. Le backward parcourt les couches **à l'envers** : chaque couche calcule ses gradients et renvoie `dInputs`, qui devient le `dOut` de la couche précédente.
4. Gradient descent applique `w -= lr * dW`. Après ~5000 epochs, les prédictions convergent vers `[0,0]→~0.97`, `[0,1]→~0.03`, `[1,0]→~0.03`, `[1,1]→~0.97`.

> **À noter :** avec une init aléatoire, la convergence varie d'un run à l'autre ; il arrive qu'un réseau reste bloqué (loss ~0.25). Relancer, ou augmenter la couche cachée, débloque — c'est une réalité de l'entraînement, pas un bug.

### Exemple 2 — Vérifier un gradient à la main (dérivée numérique)

Comment être sûr que le backward est juste ? On compare le gradient analytique à une **estimation numérique** : bouger un poids de `±ε` et mesurer la variation de loss.

```ts
// gradient de la loss par rapport à UN poids, estimé numériquement
function numericalGrad(
  forwardLoss: () => number,       // recalcule la loss
  param: { get: () => number; set: (v: number) => void },
  eps = 1e-5,
): number {
  const original = param.get();
  param.set(original + eps);
  const lossPlus = forwardLoss();
  param.set(original - eps);
  const lossMinus = forwardLoss();
  param.set(original); // restaurer
  return (lossPlus - lossMinus) / (2 * eps); // dérivée centrée
}
```

Si le gradient analytique du backward et cette estimation numérique diffèrent de plus de ~`1e-4`, il y a un bug dans la backprop. C'est le **gradient checking** — le premier réflexe de debug d'un réseau codé à la main.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Empiler des couches sans activation non linéaire

```ts
// ❌ deux couches 'none' (linéaires) = équivalent à UNE seule couche linéaire
createLayer(2, 4, 'none'); createLayer(4, 1, 'none');
```

La composée de fonctions affines est affine. Sans activation non linéaire (sigmoid, ReLU…) entre les couches, la profondeur n'ajoute **aucune** puissance — le réseau reste incapable d'apprendre le XOR.

### PIÈGE #2 — Oublier de mémoriser `x` et `z` au forward

Le backward a besoin des entrées `x` et de la pré-activation `z` de **chaque** couche (pour `f'(z)` et le produit externe). Si `layerForward` ne les stocke pas, `layerBackward` calcule des gradients faux ou plante. Le forward et le backward sont couplés par cet état mémorisé.

### PIÈGE #3 — Confondre `∂L/∂z` et `∂L/∂a`

`dOut` arrive comme gradient par rapport à la **sortie activée** `a`. Il faut d'abord le passer à travers la dérivée de l'activation pour obtenir `dZ = dOut ⊙ f'(z)` **avant** de calculer les gradients des poids. Sauter cette étape est l'erreur de backprop la plus fréquente.

### PIÈGE #4 — Signe de la mise à jour

```ts
// ❌ on MONTE la loss → divergence
w += lr * dW;
// ✅ gradient DESCENT : on descend la pente
w -= lr * dW;
```

Le gradient pointe vers la plus forte **montée** de la loss ; on va dans le sens **opposé**. Un `+` au lieu d'un `−` fait exploser la loss en quelques epochs.

### PIÈGE #5 — Learning rate mal réglé

Trop grand → la loss oscille ou part à `NaN` (le pas dépasse le minimum et rebondit). Trop petit → la loss baisse d'un cheveu par epoch. Si la loss stagne à ~0.25 sur le XOR, ce n'est pas toujours le `lr` : ce peut être une init malchanceuse (relancer) ou une couche cachée trop petite.

### PIÈGE #6 — Croire que ce code est utilisable en production

Ce réseau from scratch est un **outil de compréhension**, pas de prod : pas de vectorisation (boucles JS lentes), pas de batching, pas d'optimiseur moderne (Adam), pas de GPU. En vrai on utilise PyTorch/TensorFlow. Le but ici est de *savoir ce qui tourne dessous*.

---

## 5. Ancrage TribuZen

Ce module est un **labo de compréhension** : TribuZen n'embarquera pas un réseau codé à la main en prod. Mais coder ce mini-classifieur « cette suggestion plaira-t-elle à la famille ? » sert un objectif réel : comprendre *ce que fait* un modèle avant de déléguer à l'API Claude (module 04) ou à un embedding (module 11).

**Le mini-classifieur** (Exemple 1) — deux features (`coutNormalise`, `distanceNormalisee`), une cible binaire « plaît / ne plaît pas ». C'est la version jouet du futur système de scoring de suggestions de sorties. En prod, ce scoring passera par un embedding + une règle métier ou un appel LLM ; mais avoir codé le forward/backward permet de lire une doc ML sans être perdu, et de comprendre *pourquoi* un modèle a besoin de features bien normalisées.

**Ce que ça débloque pour la suite :** forward pass, poids, activation, gradient et loss sont exactement le vocabulaire du module 09 (Transformer & attention) et du module 10 (fine-tuning). Sans cette brique, « fine-tuner un modèle » resterait une formule magique.

Fichier cible dans `smaurier/tribuzen` (dossier d'expérimentation, hors build de prod) :
```
tribuzen/
  labs/
    ml-from-scratch/
      mini-net.ts          ← Exemple 1 (réseau [2,4,1] + boucle d'entraînement)
      gradient-check.ts     ← Exemple 2 (vérification numérique du gradient)
```

---

## 6. Points clés

1. Un **neurone** calcule `a = f(w · x + b)` ; sans activation non linéaire, empiler des couches n'apporte rien.
2. Une **couche dense** = matrice de poids `[out][in]` + vecteur de biais ; init aléatoire pour casser la symétrie.
3. Le **forward pass** propage l'entrée couche par couche et **mémorise** `x` et `z` pour le backward.
4. **sigmoid** (`1/(1+e^-z)`, sortie proba) et **ReLU** (`max(0,z)`, couches cachées) ; retenir leurs dérivées `s(1−s)` et `1 si z>0 sinon 0`.
5. La **loss** (MSE = moyenne des carrés d'écart) mesure l'erreur ; ce qui compte est **son gradient** `∂L/∂y = (2/n)(y−t)`.
6. La **backpropagation** applique la chain rule : `dZ = dOut ⊙ f'(z)`, `dW = dZ ⊗ xᵀ`, `dInputs = Wᵀ · dZ` propagé vers la couche précédente.
7. **Gradient descent** : `w ← w − lr · ∂L/∂w` ; le learning rate est l'hyperparamètre le plus sensible.
8. Une **epoch** = un passage complet sur les données ; on répète jusqu'à stabilisation de la loss.
9. Un **perceptron seul** ne sépare que linéairement (échoue sur XOR) ; une **couche cachée** plie l'espace et rend les classes séparables.
10. Le **gradient checking** (dérivée numérique centrée) est le réflexe pour valider une backprop codée à la main.

---

## 7. Seeds Anki

```
Quelle est la formule de sortie d'un neurone ?|a = f(w · x + b), où w·x est le produit scalaire poids/entrées, b le biais et f l'activation. Sans f non linéaire, le neurone n'est qu'affine.
Pourquoi initialiser les poids aléatoirement et pas à zéro ?|À zéro, tous les neurones d'une couche calculent la même chose et reçoivent le même gradient : ils restent identiques pour toujours. L'aléatoire casse la symétrie.
Quelle est la dérivée de la sigmoid, et pourquoi est-elle pratique ?|sigmoid'(z) = sigmoid(z) * (1 - sigmoid(z)). Elle s'exprime à partir de la sortie déjà calculée, sans recalculer d'exponentielle.
Pourquoi faut-il mémoriser x et z pendant le forward pass ?|Le backward en a besoin : z pour f'(z) (gradient de l'activation), x pour le produit externe dW = dZ ⊗ xᵀ. Forward et backward sont couplés par cet état.
Écris les 3 gradients d'une couche dense au backward.|dZ = dOut ⊙ f'(z) ; dW[i][j] = dZ[i] * x[j] (produit externe) ; dInputs = Wᵀ · dZ (propagé à la couche précédente). dBiases = dZ.
Quel est le gradient de la loss MSE par rapport à la sortie ?|∂MSE/∂yᵢ = (2/n)(yᵢ - tᵢ). C'est le point de départ dOut du backward.
Quelle est la règle de mise à jour en gradient descent et le piège de signe ?|w ← w - lr * ∂L/∂w. Le gradient pointe vers la montée de la loss ; on va à l'opposé (moins). Un '+' fait diverger la loss.
Pourquoi un perceptron seul ne peut-il pas apprendre XOR ?|XOR n'est pas linéairement séparable : aucune droite unique ne sépare les classes. Un neurone ne trace qu'une frontière droite. Il faut une couche cachée qui plie l'espace.
Comment vérifier qu'une backprop codée à la main est correcte ?|Gradient checking : comparer le gradient analytique à une dérivée numérique centrée (loss(w+ε) - loss(w-ε)) / (2ε). Un écart > ~1e-4 signale un bug.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-08-neural-network-from-scratch/README.md`. Coder un réseau 1-2 couches en TypeScript pur (neurone → couche → forward → loss → backprop → boucle d'entraînement) et l'entraîner sur le jeu jouet « plaira ? » — vrai code écrit par toi, `tsx` pour l'exécuter, grille + coach + variante J+30. Aucun framework, aucun harnais simulé.
