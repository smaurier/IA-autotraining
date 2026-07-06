# Lab 07 — Maths essentielles pour comprendre les LLM

> **Outcome :** à la fin, tu sais coder `dotProduct`, `cosineSimilarity` et `softmax` en TypeScript pur, vérifier chaque résultat **à la main**, et t'en servir pour classer des activités TribuZen pour une famille.
> **Vrai outil :** un fichier `.ts` exécuté avec `tsx` (ou `ts-node`), plus un papier + crayon pour les vérifications manuelles. Aucun harnais auto-correcteur.
> **Feedback :** le coach valide en session — tu montres ton code ET tes calculs à la main, pas un test-runner vert.

---

## Énoncé

Tu écris `vector-math.ts`, la brique de matching du back-office TribuZen. À partir d'un starter **vide** (pas de gap-fill), tu implémentes trois fonctions, tu vérifies leurs sorties à la main, puis tu classes trois activités pour la famille Martin.

Tu dois livrer :

1. `dotProduct(a, b)` — produit scalaire de deux vecteurs de même longueur (throw si tailles différentes).
2. `norm(v)` — norme L2 (`√Σ xᵢ²`).
3. `cosineSimilarity(a, b)` — produit scalaire normalisé, dans `[-1, 1]` ; renvoie `0` si l'un des vecteurs est nul.
4. `softmax(logits)` — probabilités qui somment à 1, **avec** la soustraction du max (stabilité numérique).
5. Un petit script `matchFamille()` qui classe trois activités par similarité cosinus avec un profil famille, et affiche les scores en pourcentages via softmax.

**Contrainte forte :** pour chaque fonction, tu écris **à la main** (papier ou commentaire) le calcul attendu sur le cas de test fourni AVANT de lancer le code. Le but du lab n'est pas d'avoir un `console.log` correct, c'est de savoir d'où sort chaque nombre.

### Setup

```bash
mkdir lab-07 && cd lab-07
npm init -y
npm install -D tsx typescript
# écris vector-math.ts (starter ci-dessous), puis :
npx tsx vector-math.ts
```

### Starter minimal

```ts
// vector-math.ts — starter (à compléter, PAS de gap-fill : tu écris le corps)
type Vector = number[];

function dotProduct(a: Vector, b: Vector): number {
  // TODO
  throw new Error('à implémenter');
}

function norm(v: Vector): number {
  // TODO
  throw new Error('à implémenter');
}

function cosineSimilarity(a: Vector, b: Vector): number {
  // TODO (utilise dotProduct et norm)
  throw new Error('à implémenter');
}

function softmax(logits: Vector): Vector {
  // TODO (n'oublie pas la soustraction du max)
  throw new Error('à implémenter');
}

// --- Cas de vérification (calcule-les À LA MAIN d'abord) ---
console.log('dot   :', dotProduct([1, 0, 1], [1, 1, 0]));      // attendu ?
console.log('norm  :', norm([3, 4]));                           // attendu ?
console.log('cos   :', cosineSimilarity([1, 0], [1, 0]));       // attendu ?
console.log('cos ⊥ :', cosineSimilarity([1, 0], [0, 1]));       // attendu ?
console.log('soft  :', softmax([2, 1, 0.1]));                   // attendu ? (somme = ?)
```

---

## Étapes (en friction)

1. **`dotProduct`** — avant de coder : que vaut `[1,0,1]·[1,1,0]` à la main ? Écris les 3 produits et leur somme. Puis code avec `reduce`, ajoute le throw sur `a.length !== b.length`, et vérifie que le `console.log` matche ton calcul.
2. **`norm`** — calcule `norm([3,4])` à la main (Pythagore : `√(9+16)`). Attendu : 5. Code, vérifie.
3. **`cosineSimilarity`** — prédis `cosineSimilarity([1,0],[1,0])` (mêmes vecteurs → 1) et `cosineSimilarity([1,0],[0,1])` (perpendiculaires → 0). Code en réutilisant `dotProduct` et `norm`, gère le vecteur nul (`return 0`).
4. **`softmax`** — fais le calcul de l'Exemple 2 du module à la main : soustraire le max, exp, somme, division. Vérifie que ta sortie ≈ `[0.659, 0.242, 0.099]` et que la **somme fait 1** (ajoute un `console.log` du total).
5. **Test de stabilité** — appelle `softmax([1000, 1001, 1002])`. Sans le `- max` tu obtiendrais `[NaN, NaN, NaN]` ; avec, tu obtiens une distribution valide. Commente le résultat des deux versions.
6. **`matchFamille`** — classe les trois activités ci-dessous par similarité cosinus avec `familleMartin`, puis passe les scores (×8) dans softmax et affiche les pourcentages triés.

```ts
const familleMartin: Vector = [0.9, 0.1, 0.8, 0.2];
const activites = [
  { nom: 'Sentier des cascades', vec: [0.85, 0.15, 0.9, 0.3] },
  { nom: 'Musée des sciences',   vec: [0.2, 0.9, 0.1, 0.4] },
  { nom: 'Accrobranche',         vec: [0.8, 0.2, 0.95, 0.6] },
];
```

---

## Corrigé complet commenté

```ts
// vector-math.ts — corrigé
type Vector = number[];

// Produit scalaire : Σ aᵢ·bᵢ. Un seul nombre qui mesure l'alignement.
function dotProduct(a: Vector, b: Vector): number {
  if (a.length !== b.length) {
    throw new Error(`Dimensions incompatibles: ${a.length} vs ${b.length}`);
  }
  return a.reduce((sum, v, i) => sum + v * b[i], 0);
}
// À la main : [1,0,1]·[1,1,0] = 1*1 + 0*1 + 1*0 = 1  ✓

// Norme L2 : longueur du vecteur (Pythagore généralisé).
function norm(v: Vector): number {
  return Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
}
// À la main : norm([3,4]) = √(9+16) = √25 = 5  ✓

// Similarité cosinus : produit scalaire normalisé par les longueurs → angle, pas magnitude.
function cosineSimilarity(a: Vector, b: Vector): number {
  const nA = norm(a);
  const nB = norm(b);
  if (nA === 0 || nB === 0) return 0; // vecteur nul : aucune direction définie
  return dotProduct(a, b) / (nA * nB);
}
// À la main : cos([1,0],[1,0]) = 1/(1*1) = 1 ; cos([1,0],[0,1]) = 0/(1*1) = 0  ✓

// Softmax : logits → probabilités (somme 1). Le - max borne les exponentielles.
function softmax(logits: Vector): Vector {
  const max = Math.max(...logits);          // stabilité numérique
  const exps = logits.map((l) => Math.exp(l - max));
  const sum = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / sum);
}
// À la main : softmax([2,1,0.1])
//   - max=2 → [0,-1,-1.9]
//   - exp   → [1, 0.3679, 0.1496], somme = 1.5175
//   - /sum  → [0.659, 0.242, 0.099], total = 1.000  ✓

// --- Matching TribuZen ---
function matchFamille(profil: Vector, activites: { nom: string; vec: Vector }[]) {
  const scores = activites.map((a) => cosineSimilarity(profil, a.vec));
  // ×8 = température basse : accentue l'écart pour un tri net
  const probs = softmax(scores.map((s) => s * 8));
  return activites
    .map((a, i) => ({ nom: a.nom, pct: Math.round(probs[i] * 100) }))
    .sort((x, y) => y.pct - x.pct);
}

const familleMartin: Vector = [0.9, 0.1, 0.8, 0.2];
const activites = [
  { nom: 'Sentier des cascades', vec: [0.85, 0.15, 0.9, 0.3] },
  { nom: 'Musée des sciences',   vec: [0.2, 0.9, 0.1, 0.4] },
  { nom: 'Accrobranche',         vec: [0.8, 0.2, 0.95, 0.6] },
];

console.log(matchFamille(familleMartin, activites));
// → [{ nom: 'Sentier des cascades', pct: 57 },
//    { nom: 'Accrobranche',         pct: 40 },
//    { nom: 'Musée des sciences',   pct: 3 }]   (valeurs approx.)
```

**Grille de correction (le coach coche) :**

- [ ] `dotProduct` : boucle correcte + throw sur tailles différentes, résultat = 1 sur le cas test.
- [ ] `norm([3,4])` = 5, et l'apprenant a écrit le calcul de Pythagore à la main.
- [ ] `cosineSimilarity` réutilise `dotProduct`/`norm`, gère le vecteur nul, donne 1 et 0 sur les deux cas.
- [ ] `softmax` contient le `- max`, sortie ≈ `[0.659, 0.242, 0.099]`, **somme vérifiée = 1**.
- [ ] Test de stabilité : l'apprenant sait expliquer pourquoi `softmax([1000,1001,1002])` sans `- max` donne `NaN`.
- [ ] `matchFamille` classe cascades > accrobranche > musée, et l'apprenant explique pourquoi le cosinus écarte le musée (direction « ville/intérieur »).
- [ ] Chaque fonction a été **vérifiée à la main avant** d'être exécutée (preuve papier ou commentaire).

**Questions coach (au moins 3 en session) :**

1. Pourquoi le musée obtient-il un cosinus faible alors qu'aucune de ses composantes n'est négative ? (→ direction différente, pas magnitude)
2. Que se passe-t-il si tu enlèves le `- max` de softmax et que les logits sont grands ? Montre-le. (→ overflow `Infinity` → `NaN`)
3. Si je remplace la similarité cosinus par la distance euclidienne, qu'est-ce qui change dans le classement quand une famille a des valeurs globalement plus élevées ? (→ la distance pénalise la magnitude, le cosinus non)
4. Où retrouveras-tu la similarité cosinus plus tard dans le cours ? (→ RAG modules 13-15, attention module 09, pgvector `<=>`)
5. Multiplier les scores par 8 avant softmax, ça joue le rôle de quoi ? (→ température basse : tri plus tranché)

---

## Variante J+30 (fading)

**Même exercice, de mémoire, en 30 minutes, sans rouvrir ce corrigé ni le module**, avec ces contraintes ajoutées :

1. Ajoute `softmaxWithTemperature(logits, T)` et affiche le classement pour `T = 0.3` (tri très tranché) puis `T = 3` (quasi égalité). Explique la différence observée.
2. Ajoute une activité `{ nom: 'Cinéma en plein air', vec: [0.5, 0.5, 0.7, 0.5] }` et prédis **à la main** où elle se classera **avant** de lancer le code.
3. Écris `euclideanDistance(a, b)` et trie AUSSI par distance croissante ; compare les deux classements et note un cas où ils diffèrent.

**Critère de réussite :** les deux fonctions tournent, tu as prédit correctement la place de la nouvelle activité, et tu sais expliquer une divergence cosinus vs euclidienne.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ces fonctions vivent ici :

```
tribuzen/
  src/
    server/
      matching/
        vector-math.ts     ← dotProduct, norm, cosineSimilarity, softmax (+ température)
        match.service.ts    ← classe les activités d'une famille (matchFamille)
```

**Différences par rapport au lab :**

- Les vecteurs `profil` et `vec` ne seront plus écrits à la main : ils viendront d'un modèle d'embedding (module 11), et seront stockés dans **pgvector**, qui calcule le cosinus côté base via l'opérateur `<=>`. Ton `cosineSimilarity` reste utile pour comprendre et tester en local.
- Le profil famille sera dérivé de ses préférences réelles (activités aimées) plutôt que d'un vecteur codé en dur.
- Le score sera combiné à d'autres signaux (distance géographique réelle, météo, budget) avant le softmax final.

**Commit cible :**
```
feat(matching): vector-math (dot/cosine/softmax) + classement des sorties par famille
```
