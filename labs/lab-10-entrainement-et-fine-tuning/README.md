# Lab 10 — Entraînement & fine-tuning : dataset + décision

> **Outcome :** à la fin, tu sais (1) préparer un vrai dataset de fine-tuning au format JSONL conversationnel avec filtrage PII, et (2) rédiger une décision argumentée **fine-tune vs RAG vs prompting** pour un cas TribuZen, sous forme d'ADR.
> **Vrai outil :** Node/TypeScript + `npx tsx` pour produire un fichier `train.jsonl` **réel** (inspectable), et un fichier Markdown ADR **réel**. Aucun harnais simulé, aucun auto-correcteur.
> **Feedback :** le coach valide en session — le dataset s'inspecte à l'œil, la décision se défend à l'oral.

---

## Énoncé

L'équipe produit TribuZen hésite : faut-il **fine-tuner** l'assistant famille pour améliorer le **ton**, et par ailleurs pour qu'il **connaisse le catalogue d'activités local** ? Ton job en deux temps :

**Partie A — Préparer un dataset (le geste technique).**
On te donne des conversations brutes exportées du support. Tu écris un script `prepare-dataset.ts` qui produit un `train.jsonl` + `val.jsonl` propres, au format conversationnel, **sans PII**, prêts pour un fine-tuning managé (OpenAI ou Claude Haiku sur Bedrock).

**Partie B — Décider (le geste senior).**
Tu rédiges un ADR (`0007-strategie-personnalisation-assistant.md`) qui tranche, pour **deux besoins distincts**, entre prompting, RAG et fine-tuning — avec une grille de critères. C'est le livrable qui compte le plus : savoir dire **non** au fine-tuning quand il ne faut pas.

**Données brutes de départ** (copie-les dans `conversations-brutes.json`) :

```json
[
  { "question": "Idée d'activité un samedi pluvieux ?", "reponse": "Oh, un samedi pluvieux c'est parfait pour un atelier crêpes en famille ! Sinon la médiathèque a un coin lecture super cosy." },
  { "question": "Que faire avec un ado qui boude ?", "reponse": "Classique ! Laisse-le choisir LUI l'activité — un escape game ou une sortie photo urbaine, ça marche souvent mieux qu'une rando imposée." },
  { "question": "Contacte-moi", "reponse": "Bien sûr, écris à sophie.martin@example.com ou au 06 12 34 56 78 !" },
  { "question": "ok", "reponse": "👍" },
  { "question": "Une sortie nature près de chez nous ?", "reponse": "Avec plaisir ! Le sentier des cascades est top pour les enfants, compte 1h de marche tranquille et prévois un goûter." },
  { "question": "Activité intérieure pour un mercredi ?", "reponse": "Un mercredi au chaud, tente un atelier pâte à sel ou une chasse au trésor maison — les petits adorent, et ça t'occupe l'après-midi !" }
]
```

**Pas de gap-fill** — tu écris le script complet à partir du starter.

### Starter minimal

Crée un dossier de travail et ces fichiers :

```ts
// prepare-dataset.ts — starter
import { readFile, writeFile } from 'node:fs/promises';

interface RawExchange {
  question: string;
  reponse: string;
}

const SYSTEM = 'Assistant famille TribuZen. Ton chaleureux, tutoiement doux, phrases courtes, un émoji max.';

// TODO 1 : détecter une PII (email OU numéro de téléphone FR) → true si présente
function hasPII(text: string): boolean {
  return false;
}

// TODO 2..5 : lire, filtrer, convertir en JSONL, splitter, écrire
async function build(inputPath: string): Promise<void> {
  const raw: RawExchange[] = JSON.parse(await readFile(inputPath, 'utf-8'));
  // ...
}

build('./conversations-brutes.json');
```

Lance avec `npx tsx prepare-dataset.ts` et **ouvre `train.jsonl`** pour vérifier à l'œil.

---

## Étapes (en friction)

1. **Écris `hasPII`** — deux regex : un email et un numéro FR (`0` + 9 chiffres, séparateurs espace/point/tiret tolérés). Retourne `true` si l'un matche.
2. **Filtre qualité** — écarte les échanges où la réponse fait moins de ~40 caractères (ex. `"👍"`) **ou** contient une PII dans la question ou la réponse.
3. **Convertis au format conversationnel** — pour chaque échange retenu, un objet `{ messages: [ {role:'system',content:SYSTEM}, {role:'user',...}, {role:'assistant',...} ] }`, puis `JSON.stringify` (une ligne par exemple).
4. **Split 80/20** train/validation et **écris** `train.jsonl` / `val.jsonl` (lignes jointes par `\n`).
5. **Vérifie à l'œil** — ouvre `train.jsonl` : les deux exemples pollués (le `👍` et celui avec email+téléphone) doivent avoir **disparu**. Compte les lignes.
6. **Partie B — l'ADR.** Rédige `0007-strategie-personnalisation-assistant.md`. Remplis la grille (ci-dessous) pour **deux besoins** :
   - Besoin 1 : « ton plus chaleureux » ;
   - Besoin 2 : « connaître le catalogue d'activités local, mis à jour chaque semaine ».
   Pour chacun : la décision (prompting / RAG / fine-tuning), **pourquoi**, et la contrainte de faisabilité (rappel : Claude Opus/Sonnet non fine-tunable).

**Grille de décision à remplir dans l'ADR :**

| Critère | Besoin 1 (ton) | Besoin 2 (catalogue) |
|---------|----------------|----------------------|
| Nature du besoin (format/style ? connaissances ? fraîcheur ?) | ? | ? |
| Les données changent-elles souvent ? | ? | ? |
| Option la moins chère qui marche | ? | ? |
| Contrainte modèle (fine-tune possible sur notre Claude ?) | ? | ? |
| **Décision** | ? | ? |

---

## Corrigé complet commenté

```ts
// prepare-dataset.ts — corrigé
import { readFile, writeFile } from 'node:fs/promises';

interface RawExchange {
  question: string;
  reponse: string;
}

// Un SEUL system prompt, identique partout → le modèle apprend un persona STABLE.
const SYSTEM = 'Assistant famille TribuZen. Ton chaleureux, tutoiement doux, phrases courtes, un émoji max.';

// TODO 1 — PII : on REJETTE tout email ou numéro FR. Données de familles = sensibles (RGPD).
function hasPII(text: string): boolean {
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i; // adresse e-mail
  const tel = /\b0\d([ .-]?\d\d){4}\b/;                    // 06 12 34 56 78, 06.12..., 0612345678
  return email.test(text) || tel.test(text);
}

async function build(inputPath: string): Promise<void> {
  const raw: RawExchange[] = JSON.parse(await readFile(inputPath, 'utf-8'));

  // TODO 2 — filtrage qualité :
  //   - réponse < 40 car. = pas exemplaire (ex. "👍") → on jette
  //   - PII dans question OU réponse → on jette (RGPD)
  const clean = raw.filter((x) => {
    if (x.reponse.trim().length < 40) return false;
    if (hasPII(x.question) || hasPII(x.reponse)) return false;
    return true;
  });

  // TODO 3 — conversion au format conversationnel JSONL (une ligne = un exemple)
  const lines = clean.map((x) =>
    JSON.stringify({
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: x.question },
        { role: 'assistant', content: x.reponse },
      ],
    }),
  );

  // TODO 4 — split 80/20 : val sert à détecter l'overfitting (loss qui remonte)
  const cut = Math.max(1, Math.floor(lines.length * 0.8));
  await writeFile('train.jsonl', lines.slice(0, cut).join('\n'), 'utf-8');
  await writeFile('val.jsonl', lines.slice(cut).join('\n'), 'utf-8');

  // TODO 5 — trace : combien d'exemples éliminés, et pourquoi
  console.log(`Brut ${raw.length} → propre ${clean.length} `
    + `(rejetés ${raw.length - clean.length} : trop courts / PII). `
    + `train ${cut}, val ${lines.length - cut}.`);
}

build('./conversations-brutes.json');
```

**Résultat attendu à l'exécution** (`npx tsx prepare-dataset.ts`) :

```
Brut 6 → propre 4 (rejetés 2 : trop courts / PII). train 3, val 1.
```

**Pourquoi ce corrigé est correct :**
- Les deux exemples pollués sont éliminés : `"👍"` (trop court) et l'échange avec `sophie.martin@example.com` + `06 12 34 56 78` (PII). Un fine-tune ne doit **jamais** apprendre des données personnelles.
- Le `system` est **identique** sur chaque ligne → le modèle apprend un persona cohérent, pas un système qui varie.
- Le split `train`/`val` permet de mesurer la **généralisation** : si la loss de validation remonte alors que celle de train baisse, c'est de l'**overfitting** → on arrête l'entraînement.
- Le format `{ "messages": [...] }` est celui attendu par les services de fine-tuning managés (OpenAI, Claude Haiku sur Bedrock). L'entraînement lui-même se fait **ailleurs** (service managé ou GPU Python) — ce script ne fait que produire les données propres.

**ADR attendu (Partie B) — résumé de la bonne décision :**

| Critère | Besoin 1 (ton) | Besoin 2 (catalogue) |
|---------|----------------|----------------------|
| Nature du besoin | Format / style | Connaissances + fraîcheur |
| Données changent souvent ? | Non (persona stable) | **Oui** (catalogue hebdo) |
| Option la moins chère qui marche | System prompt + few-shot | RAG (retrieval) |
| Fine-tune possible sur notre Claude ? | Non (Opus non fine-tunable) | Non — et sans intérêt ici |
| **Décision** | **Prompting** (fine-tuning parqué) | **RAG** (jamais fine-tuning) |

L'ADR doit expliciter : (1) on ne fine-tune pas des **faits** qui changent (Besoin 2 = RAG), (2) le **ton** se règle d'abord par prompt, (3) de toute façon Opus/Sonnet ne sont pas fine-tunables via l'API — le seul chemin serait Haiku sur Bedrock ou un modèle ouvert, à n'envisager qu'après échec mesuré du prompt.

---

## Variante J+30 (fading)

**Même exercice, contraintes ajoutées, sans rouvrir le module :**

1. Ajoute au filtre une règle **anti-doublon** : deux réponses identiques (ou quasi — même 20 premiers caractères) ne doivent apparaître qu'une fois (l'overfitting adore les doublons).
2. Ajoute un **garde-fou de taille** : si le dataset propre fait **moins de 10 exemples**, le script affiche un avertissement « dataset trop petit — le few-shot fera probablement aussi bien, reconsidère le fine-tuning » et **n'écrit pas** les fichiers.
3. **En 25 minutes**, sans regarder le corrigé.

**Critère de réussite :** `train.jsonl` ne contient ni PII, ni doublon, ni exemple non exemplaire ; et le garde-fou se déclenche si tu réduis les données brutes à 3 lignes.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce lab produit **deux artefacts réels** :

```
tribuzen/
  docs/
    adr/
      0007-strategie-personnalisation-assistant.md   ← la décision (Partie B) — le livrable senior
  ml/
    finetuning/
      prepare-dataset.ts                              ← Partie A
      conversations-brutes.json                       ← source (anonymisée)
      train.jsonl / val.jsonl                         ← GÉNÉRÉS — .gitignore (données familles)
```

**Différences avec le lab :**
- Les conversations brutes viendront d'un vrai export (support / logs assistant), **anonymisées en amont** — jamais de PII committée. `train.jsonl` / `val.jsonl` restent **git-ignorés**.
- L'ADR devient un document vivant : si un jour le prompt plafonne sur le ton **à l'échelle**, on rouvre la question fine-tuning en évaluant Claude Haiku sur Bedrock **ou** un modèle ouvert auto-hébergé via Ollama (module 12).
- Le vrai levier du ton, lui, vit dans `src/server/assistant/persona.prompt.ts` (module 04) — pas dans un modèle entraîné.

**Commit cible :**
```
docs(assistant): ADR 0007 — prompting+RAG plutôt que fine-tuning + script prépa dataset JSONL
```
