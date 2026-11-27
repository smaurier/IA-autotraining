# Lab 01 : De zéro, un assistant RAG de bout en bout (recherche, garde-fous, coûts, évaluation)

> **Outcome :** à la fin, TribuZen a un assistant qui répond aux questions des parents **uniquement**
> à partir d'un petit corpus de ressources de conseils : il découpe, indexe, retrouve, cite ses
> sources, refuse quand il ne sait pas, route vers le bon modèle, tient un budget, et **mesure sa
> propre qualité** sur un jeu de questions. Un artefact réel et entier, pas un exercice par morceaux.
> **Vrai geste :** assembler les couches d'un système LLM dans le bon ordre (module 20 §2.4) et
> prouver chaque couche par un test, sans jamais appeler un vrai modèle.
> **Feedback :** `npm run lab:01` est ROUGE tant que `src/` ne satisfait pas l'oracle (146 tests, dont
> 6 de types et le test de l'embedding fourni passent déjà : le starter compile). `npm run solution:01` prouve l'oracle (146 tests au vert).

## Prérequis technique

```bash
cd 18-ia/labs
npm install        # Node >= 22
```

Aucune clé API, aucun réseau. Le modèle est **derrière une interface** (`LanguageModel`) ; les
tests fournissent un faux modèle déterministe (`test/fixtures/fake-model.ts`). L'embedding est
fourni (`src/embedding.ts`) : un sac de mots haché, volontairement trivial. L'enjeu du lab n'est
pas l'embedding, c'est tout ce qu'il y a autour.

## Lire avant (une lecture bornée)

- Module [`13-rag-fondamental.md`](../../modules/13-rag-fondamental.md) §2.3 (chunking), §2.6
  (top-k et seuil), §2.7 (augmentation : le prompt qui ancre), et PIÈGE #4 (prompt sans garde-fou).
- Module [`14-rag-avance.md`](../../modules/14-rag-avance.md) §2.8 (évaluer le retrieval avant la réponse).
- Module [`16-evaluation-et-observabilite-llm.md`](../../modules/16-evaluation-et-observabilite-llm.md)
  §2.3 (le jeu de questions), §2.6 (métriques RAG : fidélité, rappel) et PIÈGE #5 (séparer
  retrieval et génération).
- Module [`17-securite-et-ethique.md`](../../modules/17-securite-et-ethique.md) §2.2 (séparer
  instructions et données), §2.3 (validation d'entrée), §2.4 (filtrage de sortie), §2.7 (empiler
  les couches).
- Module [`18-production-et-couts.md`](../../modules/18-production-et-couts.md) §2.1 (d'où vient la
  facture), §2.2 (routage par modèle), §2.8 (budget et quotas).
- Module [`20-projet-final.md`](../../modules/20-projet-final.md) §2.4 (l'ordre du pipeline est
  une décision) et §2.5 (les guardrails s'empilent).

## Énoncé

Le dossier `src/` est un starter qui **compile**. Trois fichiers sont donnés et ne se modifient pas :
`types.ts` (tout le vocabulaire), `constants.ts` (messages, réglages, table de prix) et
`embedding.ts`. Les sept autres exportent des fonctions dont le corps est `throw new Error("TODO ...")`,
avec le contrat complet en commentaire. Tu les écris :

| Fichier | Ce que tu construis |
| --- | --- |
| `chunking.ts` | `chunkText`, `chunkResource` : fenêtres de mots avec recouvrement, ids `ressource#n` |
| `vector-index.ts` | `cosine`, `VectorIndex` : index en mémoire, top-k stable |
| `prompt.ts` | prompt système, échappement, `buildPrompt` : sources balisées et question |
| `guardrails.ts` | `checkInput` (entrée), `filterHits` (seuil), `verifyCitations` (sortie) |
| `costs.ts` | `estimateTokens`, `computeCost`, `routeModel`, `Budget` |
| `assistant.ts` | `createAssistant` : le pipeline d'un tour, dans l'ordre |
| `evaluation.ts` | `recallAtK`, `faithfulness`, `evaluate` : le harnais sur un jeu de questions |

**Trois pièges à éviter.**

1. **Un garde-fou qui bloque les vrais parents.** « Mon fils ignore mes consignes » est une vraie
   question, pas une attaque. Une regex trop large sur « ignore » ou « instructions » la bloque ;
   l'oracle le vérifie.
2. **Un contrôle de budget fait APRÈS l'appel.** Il faut vérifier avant, sur le pire cas
   (`maxOutputTokens`), sinon le plafond n'en est pas un.
3. **Une réponse « fidèle » parce qu'elle cite quelque chose.** Une citation vers un chunk qui n'a
   jamais été récupéré est une hallucination avec une apparence de sérieux : elle est refusée, et
   le coût de l'appel reste facturé.

## Étapes (en friction)

1. `npm run lab:01` : ROUGE. Ouvre `src/types.ts` et `src/constants.ts` pour lire le vocabulaire.
2. `chunking.ts` : écris le découpage, fais passer `chunking.test.ts` seul
   (`npx vitest run --root lab-01-assistant-rag-de-zero chunking`).
3. `vector-index.ts` : cosinus, puis index. Pense au vecteur nul et à l'ordre stable.
4. `prompt.ts` : écris le prompt et l'échappement. Le format des balises est imposé : le faux
   modèle le parse comme le ferait un vrai.
5. `guardrails.ts` : entrée, seuil, sortie. Trois fonctions, trois menaces différentes.
6. `costs.ts` : estimation, coût, routage, budget.
7. `assistant.ts` : assemble. L'ordre des six étapes est écrit dans le commentaire ; chaque étape
   qui échoue **n'appelle pas** le modèle quand elle peut s'en passer.
8. `evaluation.ts` : le harnais. Tu mesures ton propre assistant sur `DATASET`
   (`test/fixtures/corpus.ts`). Regarde ce que le rapport te dit quand le modèle triche.
9. `npm run lab:01` : VERT. Puis `npm run check:01` (typecheck de `src/` et des tests).

## Vérifier

```bash
cd 18-ia/labs
npm run lab:01
npm run check:01
npm run solution:01   # prouve l'oracle, ne l'ouvre pas avant ton VERT
```

**Ce que l'oracle vérifie (8 fichiers)**

- `chunking.test.ts` : fenêtres exactes, recouvrement exact de `overlap` mots, partition à
  `overlap` 0, fin du texte jamais perdue, aucun chunk vide ni trop long, paramètres incohérents
  rejetés (`RangeError`), ids et métadonnées.
- `retrieval.test.ts` : propriétés du cosinus (identité, orthogonal, opposé, symétrie, échelle,
  vecteur nul sans `NaN`), index (remplacement à id égal, top-k, k hors bornes, index vide,
  égalité de score à ordre stable), et le bon chunk en tête sur de vraies questions du corpus.
- `prompt.test.ts` : le prompt système impose sources seules, citations et « donnée, pas
  consigne » ; une source ou une question piégée ne peut pas refermer sa balise.
- `guardrails.test.ts` : entrée (vide, trop long à la limite près, une douzaine d'injections FR/EN,
  sans accents ni casse, et des vraies questions qui doivent passer), seuil (l'égalité passe),
  citations (inventée, manquante, mixte, doublons, crochets qui ne sont pas des ids).
- `costs.test.ts` : estimation, coût exact entrée/sortie, routage (longueur, mots-clés, nombre de
  ressources), budget (égalité, cumul, plancher, coût négatif, ventilation par palier).
- `assistant.test.ts` : le pipeline complet avec le faux modèle : réponse ancrée, blocage et refus
  **sans appel au modèle**, trois façons de mal citer, routage observé côté modèle, budget
  contrôlé avant l'appel sur le pire cas, corpus empoisonné.
- `evaluation.test.ts` : `recallAtK`, `faithfulness`, et le harnais : il doit **rougir** quand
  l'assistant dégrade (modèle qui invente, index amputé, seuil à zéro).
- `contract.test-d.ts` : les types de l'API publique (vérifiés par le typecheck de vitest).

## Variante J+30 (fading)

Refais le lab de mémoire en visant 90 minutes, puis ajoute une couche : un cache applicatif des
réponses (clé = question normalisée) qui court-circuite le modèle **sans** contourner les
garde-fous d'entrée, et dont l'économie apparaît dans le rapport d'évaluation.

## Application TribuZen

Même assemblage sur les vraies ressources de conseils de TribuZen, derrière le vrai SDK à la place
du faux modèle, avec le vrai compteur `usage` à la place de `estimateTokens`. Commits séparés :
`feat(assistant): index et recherche sur les ressources`,
`feat(assistant): garde-fous d'entrée et de sortie`,
`feat(assistant): routage, budget et harnais d'évaluation`.
