---
titre: Transformer et attention — le mécanisme derrière les LLM
cours: 18-ia
notions: ["self-attention", "Query / Key / Value (Q, K, V)", "scaled dot-product attention", "scaling 1/sqrt(d_k)", "softmax d'attention", "multi-head attention", "positional encoding (sinusoïdal)", "masque causal (decoder)", "bloc encoder vs decoder", "pourquoi Transformer > RNN/LSTM", "lien avec les LLM actuels (GPT, Claude, Llama)"]
outcomes:
  - sait expliquer ce que représentent Q, K et V dans le self-attention
  - sait écrire la formule scaled dot-product attention et dire pourquoi on divise par sqrt(d_k)
  - sait coder un self-attention scaled dot-product en TypeScript sur une petite séquence
  - sait expliquer ce qu'apporte le multi-head et le positional encoding
  - sait distinguer un bloc encoder (bidirectionnel, BERT) d'un bloc decoder (causal, GPT/Claude) et pourquoi le Transformer a remplacé les RNN
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch]
next: 10-entrainement-et-fine-tuning
libs: []
tribuzen: comprendre comment le modèle "lit" une demande de sortie famille — quel token regarde quel autre pour décider quoi répondre
last-reviewed: 2026-07
---

# Transformer et attention — le mécanisme derrière les LLM

> **Outcomes — tu sauras FAIRE :** expliquer Q/K/V, écrire et coder un scaled dot-product attention en TypeScript, justifier le facteur `1/√d_k`, expliquer multi-head et positional encoding, distinguer encoder (BERT) et decoder (GPT/Claude).
> **Difficulté :** :star::star::star::star:
>
> **Portée :** ce module est l'**internals** derrière tout ce que tu as utilisé depuis le module 04 (API Claude). On ouvre le capot du modèle, on ne construit pas un LLM de production. Le fine-tuning et l'entraînement sont le sujet du **module 10**.
>
> **Faits vérifiés** contre le papier fondateur *Attention Is All You Need* (Vaswani et al., 2017, arxiv 1706.03762) et *The Illustrated Transformer* (J. Alammar). Formules et constantes (`d_k = 64`, `h = 8`, `d_model = 512`) citées telles quelles.

## 1. Cas concret d'abord

Un parent tape dans l'assistant TribuZen :

```
Propose une sortie nature ce week-end, mais pas si il pleut.
```

Claude répond correctement : il suggère une activité **extérieure** ET ajoute un plan B intérieur. Question : **comment le modèle a-t-il su que « pleut » devait modifier « nature » ?** Les deux mots sont à 6 mots d'écart. Un modèle qui lit mot par mot (comme un RNN) aurait le début de la phrase à moitié oublié en arrivant à « pleut ».

La réponse tient en un mot : **attention**. À l'intérieur du modèle, chaque mot (token) calcule à quel point il doit « regarder » chacun des autres mots de la phrase. Le token `nature` regarde fortement `pleut` et `pas`, et sa représentation interne est mise à jour en conséquence — c'est ce qui permet la nuance « nature SAUF si pluie ».

Ton objectif dans ce module : **coder toi-même ce mécanisme**. À la fin, tu auras une fonction TypeScript `selfAttention(Q, K, V)` qui, sur une mini-séquence de 3 tokens, produit exactement la matrice de poids qui dit « qui regarde qui ». C'est la brique élémentaire, répétée des dizaines de fois, qui fait tourner GPT, Claude et Llama.

Voici le squelette à compléter — il ne calcule encore rien :

```ts
// attention.ts — AVANT (à compléter dans le lab)
type Vector = number[];
type Matrix = number[][];

// On veut : Attention(Q,K,V) = softmax(Q·Kᵀ / √d_k) · V
function selfAttention(Q: Matrix, K: Matrix, V: Matrix): Matrix {
  // 1. scores = Q · Kᵀ        ← produit scalaire entre chaque query et chaque key
  // 2. scaled = scores / √d_k ← sans ça, softmax sature (voir §2.3)
  // 3. weights = softmax(scaled) ligne par ligne
  // 4. sortie = weights · V
  throw new Error('à implémenter');
}
```

Trois questions à résoudre pour le remplir : **que sont Q, K, V ?** ; **pourquoi diviser par `√d_k` ?** ; **pourquoi un softmax par ligne ?** Le §2 y répond, le §3 les résout en code.

---

## 2. Théorie complète, concise

### 2.1 Le point de départ : des tokens devenus vecteurs

À ce stade du pipeline, le texte est déjà passé par un tokenizer puis une couche d'embedding (détaillés au **module 11**). Retiens juste l'état d'entrée : une phrase de `n` tokens est une **matrice** `X` de taille `[n × d_model]` — une ligne par token, chaque ligne un vecteur dense (dans le papier original, `d_model = 512`).

```
"Le chat dort"  →  X = [[0.1, -0.3, ...],   ← "Le"    (512 nombres)
                        [0.5,  0.2, ...],   ← "chat"
                        [0.0,  0.9, ...]]   ← "dort"
```

Le rôle de l'attention : transformer `X` en une nouvelle matrice de même forme, où chaque ligne a été **enrichie du contexte** des autres tokens.

### 2.2 Query, Key, Value — l'intuition

> **Analogie bibliothèque.** Chaque token joue trois rôles simultanément :
> - **Query (Q)** — sa question : « qu'est-ce que je cherche dans le reste de la phrase ? »
> - **Key (K)** — son étiquette : « voilà le genre d'info que je contiens. »
> - **Value (V)** — son contenu réel : « voilà l'info que je transmets si on me consulte. »
>
> Chaque token compare **sa** Query à **toutes** les Keys, en déduit un poids d'attention par token, puis lit une moyenne pondérée de **toutes** les Values.

Q, K, V ne sortent pas de nulle part : on les obtient en projetant `X` par trois matrices de poids **apprises** `W_Q`, `W_K`, `W_V` :

```
Q = X · W_Q      K = X · W_K      V = X · W_V
```

Ce sont ces `W_*` que l'entraînement (module 10) ajuste. Pour ce module, on les considère déjà donnés.

### 2.3 Scaled dot-product attention — la formule

Le cœur du Transformer, verbatim du papier :

```
Attention(Q, K, V) = softmax( (Q · Kᵀ) / √d_k ) · V
```

Décomposée étape par étape :

1. **`Q · Kᵀ`** — produit scalaire de chaque Query avec chaque Key. Résultat : une matrice `[n × n]` de **scores** ; `score[i][j]` = à quel point le token `i` s'intéresse au token `j`. Le produit scalaire mesure l'alignement de deux vecteurs.
2. **`/ √d_k`** — on divise par la racine de la dimension des keys (`d_k`, ex. 64 → `√64 = 8`). **Pourquoi ?** Citation du papier : *« for large values of `d_k`, the dot products grow large in magnitude, pushing the softmax function into regions where it has extremely small gradients ».* Sans le scaling, les scores explosent, le softmax devient quasi one-hot (un seul token à ~1, les autres à ~0) et le gradient s'annule → l'entraînement se bloque. Diviser par `√d_k` garde les scores dans une plage raisonnable.
3. **`softmax(...)`** — appliqué **ligne par ligne**. Chaque ligne devient une distribution de probabilité (positifs, somme = 1) : les **poids d'attention** du token `i` sur tous les tokens.
4. **`· V`** — la matrice de poids `[n × n]` multiplie `V` `[n × d_v]`. Chaque token reçoit la **moyenne pondérée des Values** — sa nouvelle représentation contextualisée.

> **À retenir :** le produit `Q·Kᵀ` dit *qui regarde qui* ; le softmax en fait des poids qui somment à 1 ; le `·V` fait *lire* le contenu pertinent. Le `/√d_k` n'est qu'une stabilisation numérique — mais l'oublier casse l'entraînement.

### 2.4 Le masque causal — encoder vs decoder

Telle quelle, l'attention laisse chaque token voir **tous** les autres, y compris ceux qui le suivent. C'est bon pour **comprendre** (encoder, type BERT : « Le [MASK] dort » regarde à gauche ET à droite), mais interdit pour **générer** : un modèle qui prédit le mot suivant ne doit pas voir le futur, sinon il triche.

Le **masque causal** force `score[i][j] = -∞` pour tout `j > i` **avant** le softmax (car `exp(-∞) = 0`). Ainsi le token `i` ne voit que `0..i`.

```
Masque causal pour "Le chat dort" (true = visible) :

          Le    chat  dort
  Le    [ true  false false ]   ← ne voit que lui-même
  chat  [ true  true  false ]   ← voit "Le" + "chat"
  dort  [ true  true  true  ]   ← voit tout le passé
```

Les modèles génératifs — GPT, **Claude**, Llama — sont des **decoders** : attention causale, prédiction auto-régressive du token suivant. C'est exactement le mode que tu appelles via la Messages API (module 04).

### 2.5 Multi-head attention — plusieurs regards en parallèle

Une seule attention ne capte qu'un type de relation. Le Transformer en fait tourner **plusieurs en parallèle** (têtes / *heads*), chacune avec ses propres `W_Q`, `W_K`, `W_V`. Formule du papier (`h = 8` têtes) :

```
MultiHead(Q, K, V) = Concat(head₁, ..., head₈) · W_O
  où head_i = Attention(Q·W_Q_i, K·W_K_i, V·W_V_i)
```

Chaque tête travaille dans un sous-espace plus petit : avec `d_model = 512` et `h = 8`, chaque tête a `d_k = d_v = 64` (soit `512 / 8`). On concatène les 8 sorties (`8 × 64 = 512`) puis on projette par `W_O`.

```
Tête 1 : lien sujet-verbe      ("dort" regarde "chat")
Tête 2 : lien verbe-condition  ("nature" regarde "pleut")   ← le cas §1
Tête 3 : proximité locale
Tête 4 : dépendance longue distance
... (8 têtes, chacune sa spécialité émergente)
```

Le nombre de paramètres reste comparable à une attention pleine (on découpe `d_model`, on ne le multiplie pas), mais le modèle gagne plusieurs « perspectives » simultanées.

### 2.6 Positional encoding — réinjecter l'ordre

L'attention est **permutation-invariante** : elle traite la phrase comme un sac de tokens, sans notion d'ordre. « Le chat mange la souris » et « La souris mange le chat » donneraient le même résultat. Il faut donc **ajouter** une information de position à chaque embedding **avant** la première attention.

Le papier utilise un encodage **sinusoïdal**, formules verbatim :

```
PE(pos, 2i)   = sin( pos / 10000^(2i / d_model) )
PE(pos, 2i+1) = cos( pos / 10000^(2i / d_model) )
```

`pos` = position du token dans la séquence, `i` = index de dimension. Les dimensions basses oscillent vite (position fine), les hautes lentement (position globale) — comme les aiguilles secondes/minutes/heures d'une horloge : lues ensemble, elles donnent la position exacte. On **additionne** ce PE à l'embedding : `entrée = embedding + PE`.

> **Note :** les LLM récents (GPT, Llama, Claude) utilisent souvent des variantes apprises ou relatives (ex. RoPE) plutôt que le sinusoïdal figé du papier. Le principe reste : sans signal de position, l'attention ignore l'ordre des mots.

### 2.7 Le bloc Transformer complet

Un bloc empile : **multi-head attention** → **résiduel + LayerNorm** → **feed-forward** (deux couches denses par token) → **résiduel + LayerNorm**.

- **Connexion résiduelle** (`sortie = x + f(x)`) : un raccourci qui laisse le gradient passer même quand `f` apprend mal — indispensable pour empiler des dizaines de blocs.
- **LayerNorm** : normalise les activations (moyenne 0, variance 1 par token) pour stabiliser.

On empile ces blocs : GPT-3 en a 96, Llama 3.1 8B en a 32. Après le dernier bloc, une couche linéaire + softmax produit la probabilité du token suivant.

### 2.8 Pourquoi le Transformer a remplacé les RNN/LSTM

| Critère | RNN / LSTM | Transformer |
|---------|-----------|-------------|
| Traitement | **séquentiel** (token après token) | **parallèle** (tous les tokens à la fois) |
| Entraînement GPU | lent (impossible à paralléliser dans le temps) | rapide (matmuls massifs) |
| Dépendance longue | signal perdu sur ~100 tokens (vanishing gradient) | connexion **directe** token 1 ↔ token 1000 |
| Coût attention | O(n) par pas | O(n²) mais parallélisable |
| Contexte pratique | quelques centaines de tokens | 128K – 1M tokens |

Le point décisif : le RNN doit faire transiter l'information du token 1 au token 1000 à travers 999 étapes successives (elle se dilue). L'attention crée un **chemin direct** entre n'importe quelle paire de tokens, en une seule opération parallélisable sur GPU. C'est ce qui a rendu possibles les LLM actuels — et le cas §1 (« nature » qui regarde « pleut » à 6 mots d'écart) en est l'illustration la plus simple.

---

## 3. Worked examples

### Exemple 1 — Scaled dot-product attention sur 3 tokens (résolution du cas §1)

On implémente la formule complète, sans framework, sur une mini-séquence. `d_k = 2` pour rester lisible.

```ts
// attention.ts — corrigé
type Vector = number[];
type Matrix = number[][];

// Produit scalaire de deux vecteurs
function dot(a: Vector, b: Vector): number {
  return a.reduce((s, v, i) => s + v * b[i], 0);
}

// Softmax numériquement stable (on soustrait le max avant l'exp)
function softmax(row: Vector): Vector {
  const max = Math.max(...row);
  const exps = row.map((v) => Math.exp(v - max));
  const sum = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / sum);
}

// Transposée : Kᵀ
function transpose(m: Matrix): Matrix {
  return m[0].map((_, j) => m.map((row) => row[j]));
}

// Attention(Q,K,V) = softmax(Q·Kᵀ / √d_k) · V
function selfAttention(Q: Matrix, K: Matrix, V: Matrix): Matrix {
  const dK = K[0].length;          // dimension des keys
  const scale = Math.sqrt(dK);     // √d_k — le scaling du papier
  const Kt = transpose(K);

  // 1. scores[i][j] = Qᵢ · Kⱼ   puis  / √d_k
  const scaled: Matrix = Q.map((qi) =>
    Kt[0].map((_, j) => dot(qi, K[j]) / scale),
  );

  // 2. softmax ligne par ligne → poids d'attention (chaque ligne somme à 1)
  const weights: Matrix = scaled.map(softmax);

  // 3. sortie[i] = Σⱼ weights[i][j] · Vⱼ  (moyenne pondérée des Values)
  return weights.map((wRow) =>
    V[0].map((_, d) => wRow.reduce((s, w, j) => s + w * V[j][d], 0)),
  );
}

// --- Mini-séquence "Le chat dort" : 3 tokens, d_k = d_v = 2 ---
const Q: Matrix = [[1, 0], [0, 1], [1, 1]];
const K: Matrix = [[1, 0], [0, 1], [1, 1]];
const V: Matrix = [[10, 0], [0, 10], [5, 5]];

console.log(selfAttention(Q, K, V));
// Chaque ligne = la représentation contextualisée d'un token,
// mélange pondéré des Values selon l'affinité Query/Key.
```

**Ce que fait ce code, pas à pas :**
1. `dot(qi, K[j])` calcule l'affinité du token `i` (via sa Query) avec le token `j` (via sa Key).
2. On divise par `√d_k` (ici `√2 ≈ 1.41`) — sans ça, avec de grands `d_k`, un score dominerait et le softmax saturerait.
3. `softmax` transforme chaque ligne de scores en poids `[0,1]` sommant à 1 : « le token `i` répartit 100 % de son attention sur les 3 tokens ».
4. La dernière étape lit `V` pondéré : le token dont la Query s'aligne le mieux avec une Key voit sa Value peser le plus.

### Exemple 2 — Ajouter le masque causal (mode decoder / génération)

Pour un decoder (GPT, Claude), on interdit de voir le futur. On met les scores futurs à `-Infinity` **avant** le softmax.

```ts
// Masque causal : le token i ne voit que 0..i
function causalMask(n: number): boolean[][] {
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => j <= i),
  );
}

function selfAttentionCausal(Q: Matrix, K: Matrix, V: Matrix): Matrix {
  const dK = K[0].length;
  const scale = Math.sqrt(dK);
  const mask = causalMask(Q.length);

  const scaled: Matrix = Q.map((qi, i) =>
    K.map((kj, j) => (mask[i][j] ? dot(qi, kj) / scale : -Infinity)),
    //                             ↑ visible : score normal
    //                                        ↑ futur : -∞ → softmax = 0
  );

  const weights = scaled.map(softmax);
  return weights.map((wRow) =>
    V[0].map((_, d) => wRow.reduce((s, w, j) => s + w * V[j][d], 0)),
  );
}
```

Vérification attendue : la **première** ligne de poids est `[1, 0, 0]` (le token 0 ne peut regarder que lui-même), la dernière répartit sur les 3. C'est le mécanisme exact qui rend Claude *auto-régressif* : à chaque étape il ne conditionne que sur ce qui précède.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Croire que Q, K, V sont trois choses différentes en entrée

Non : en **self**-attention, Q, K et V viennent **tous** de la même matrice `X` (la séquence), via trois projections apprises différentes `W_Q`, `W_K`, `W_V`. « Self » = la séquence s'observe elle-même. (En *cross*-attention encoder-decoder, K et V viennent de l'encoder et Q du decoder — mais ce n'est pas le cas des LLM decoder-only comme Claude.)

### PIÈGE #2 — Oublier le `/ √d_k` (ou le mettre après le softmax)

Le scaling s'applique aux **scores**, **avant** le softmax. L'oublier ne casse pas la sortie sur un petit exemple jouet, mais à grande échelle (`d_k = 64`+) les produits scalaires explosent, le softmax sature en quasi one-hot, le gradient s'annule et l'entraînement stagne. Le mettre après le softmax n'a aucun sens (les poids somment déjà à 1).

### PIÈGE #3 — Appliquer le softmax sur les colonnes

Le softmax est **par ligne**. La ligne `i` = « comment le token `i` répartit son attention sur tous les tokens », et cette répartition doit sommer à 1. Sommer par colonne mélangerait les distributions de tokens différents.

### PIÈGE #4 — Confondre encoder et decoder

Encoder (BERT) = attention **bidirectionnelle**, pas de masque, tâche = comprendre (classification, recherche). Decoder (GPT/Claude/Llama) = attention **causale** (masquée), tâche = générer le token suivant. Les LLM génératifs que tu utilises sont des **decoders**. Dire « Claude est un encoder » est faux.

### PIÈGE #5 — Penser que le Transformer « comprend » l'ordre nativement

Sans **positional encoding**, l'attention est un sac de mots : elle ignore totalement l'ordre. L'information de position est **ajoutée manuellement** aux embeddings d'entrée (sinusoïdal dans le papier, RoPE/appris dans les LLM modernes). Retire le PE et « chat mange souris » = « souris mange chat » pour le modèle.

### PIÈGE #6 — Croire que multi-head = refaire n fois la même attention

Chaque tête a **ses propres** `W_Q/W_K/W_V` et travaille dans un sous-espace de dimension `d_model / h`. Les têtes se spécialisent (syntaxe, cooccurrence, longue distance…). Ce n'est pas de la redondance, c'est de la diversité de représentation, concaténée puis reprojetée par `W_O`.

---

## 5. Ancrage TribuZen

Ce module est **conceptuel** : on n'ajoute pas de code Transformer dans le produit (TribuZen appelle Claude via l'API, module 04). Mais comprendre l'attention change ta façon de **construire les prompts et le contexte**.

**Comment le modèle « lit » une demande de sortie (cas §1).** Quand un parent écrit « sortie nature ce week-end, pas si il pleut », l'attention fait que le token `nature` est modulé par `pleut` et `pas`. Conséquence pratique pour toi : l'**ordre et la proximité** des contraintes dans ton prompt comptent. Une contrainte noyée à 400 tokens d'une autre est « regardée » plus faiblement qu'une contrainte adjacente.

**Prompt caching (module 04) = KV cache.** Le « prompt caching » que tu actives sur le catalogue TribuZen repose sur le même Q/K/V : le modèle met en cache les **Keys et Values** du préfixe stable pour ne pas les recalculer. Savoir que c'est un *match de préfixe exact* découle directement du fait que K et V sont calculés token par token dans l'ordre.

**Coût O(n²).** L'attention coûte O(n²) en longueur de séquence. C'est pourquoi un long system prompt + un gros catalogue réenvoyés à chaque requête TribuZen font grimper la latence et la facture (module 18) — d'où l'intérêt du caching et de contextes concis.

**RAG (modules 13-14).** Comprendre que le modèle ne « voit » que ce qui est dans sa fenêtre de contexte (via l'attention) justifie tout le RAG : on **sélectionne** les bons documents à mettre dans le contexte plutôt que d'espérer que le modèle « connaisse » les activités TribuZen.

---

## 6. Points clés

1. L'attention transforme chaque token en une **moyenne pondérée du contexte** ; le poids dit « qui regarde qui ».
2. **Q, K, V** = projections apprises de la même séquence (self-attention) ; Query cherche, Key étiquette, Value transmet.
3. Formule : `Attention(Q,K,V) = softmax(Q·Kᵀ / √d_k) · V`.
4. Le **`/ √d_k`** stabilise : sans lui, les grands produits scalaires saturent le softmax et annulent le gradient.
5. **Softmax par ligne** : chaque token répartit 100 % de son attention (somme = 1).
6. **Masque causal** (`-∞` sur le futur avant softmax) = mode **decoder** ; c'est le mode de GPT/Claude/Llama (auto-régressif).
7. **Multi-head** (`h = 8`, `d_k = d_model/h = 64` dans le papier) = plusieurs attentions parallèles spécialisées, concaténées + `W_O`.
8. **Positional encoding** (sinusoïdal `sin/cos` base 10000, ou RoPE/appris en moderne) réinjecte l'ordre, sinon l'attention est un sac de mots.
9. Un **bloc** = attention + résiduel + LayerNorm + feed-forward + résiduel + LayerNorm ; on en empile des dizaines.
10. Le Transformer **remplace les RNN** car il est parallélisable sur GPU et crée un lien direct entre tokens distants (pas de vanishing gradient sur la longueur).

## 7. Seeds Anki

```
Que représentent Q, K et V dans le self-attention ?|Trois projections apprises de la même séquence X (via W_Q, W_K, W_V). Query = ce que le token cherche, Key = son étiquette, Value = l'info qu'il transmet. Chaque token compare sa Query à toutes les Keys, puis lit une moyenne pondérée des Values.
Quelle est la formule du scaled dot-product attention ?|Attention(Q,K,V) = softmax(Q·Kᵀ / √d_k) · V. On calcule les scores Q·Kᵀ, on divise par √d_k, softmax par ligne, puis produit par V.
Pourquoi divise-t-on par √d_k dans l'attention ?|Pour de grands d_k les produits scalaires grandissent en magnitude et poussent le softmax dans des régions à gradient quasi nul (saturation en one-hot). Diviser par √d_k garde les scores dans une plage stable et l'entraînement apprenable.
Sur quel axe applique-t-on le softmax de l'attention et pourquoi ?|Par ligne. La ligne i = comment le token i répartit son attention sur tous les tokens ; cette distribution doit sommer à 1. Softmax par colonne mélangerait les distributions de tokens différents.
À quoi sert le masque causal et qui l'utilise ?|Il met les scores des tokens futurs à -∞ avant le softmax (exp(-∞)=0), donc le token i ne voit que 0..i. C'est le mode decoder / auto-régressif, utilisé par GPT, Claude et Llama pour générer sans "voir le futur".
Qu'apporte le multi-head attention ?|Plusieurs attentions en parallèle (h=8 dans le papier), chacune avec ses propres W_Q/W_K/W_V dans un sous-espace de dimension d_model/h (=64). Elles se spécialisent (syntaxe, longue distance...), sont concaténées puis reprojetées par W_O.
Pourquoi faut-il un positional encoding ?|L'attention est permutation-invariante : sans info de position, "chat mange souris" = "souris mange chat". On ajoute aux embeddings un PE sinusoïdal (sin/cos, base 10000) — ou RoPE/appris dans les LLM modernes — pour réinjecter l'ordre.
Pourquoi le Transformer a-t-il remplacé les RNN/LSTM ?|Il est parallélisable sur GPU (tous les tokens à la fois, pas séquentiel) et crée un lien direct entre tokens distants en une opération, évitant le vanishing gradient des RNN sur les longues dépendances. D'où des contextes de 128K-1M tokens.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-09-transformer-et-attention/README.md`. Coder un **scaled dot-product attention** en TypeScript sur une petite séquence (Q·Kᵀ, scaling `/√d_k`, softmax par ligne, `·V`), puis ajouter le masque causal — vrai TS exécuté (`tsx`), zéro harnais simulé, grille + coach + variante J+30.
