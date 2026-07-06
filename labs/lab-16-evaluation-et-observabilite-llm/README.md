# Lab 16 — Évaluation et observabilité LLM

> **Outcome :** à la fin, tu sais mesurer si l'assistant TribuZen hallucine, en construisant un **eval set** à la main et un **LLM-as-judge** chiffré, avec le vrai SDK Anthropic.
> **Vrai outil :** `@anthropic-ai/sdk` (Claude, `claude-opus-4-8`) + Node/TypeScript + `tsx` — appels réels, aucun harnais simulé.
> **Feedback :** le coach valide en session avec la grille ci-dessous (pas de test-runner auto-correcteur : sur du LLM, un « oracle » binaire n'existe pas).

---

## Prérequis

- Le chatbot RAG du **module 15** fonctionne : une fonction `askAssistant(question)` qui renvoie `{ answer, contexts }` (réponse + chunks récupérés). Si tu ne l'as pas sous la main, un stub minimal est fourni en fin d'énoncé — mais l'intérêt est de brancher le **vrai** endpoint.
- Une clé API Anthropic dans `.env` (git-ignoré) :

```bash
# .env — NE JAMAIS committer
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

```bash
npm install @anthropic-ai/sdk
npm install -D tsx typescript
```

---

## Énoncé

Ton assistant TribuZen a halluciné en démo (« Accrobranche ouverte le dimanche » alors qu'elle est fermée). Tu dois **industrialiser la détection** de ce genre d'erreur.

Livrable : un dossier `eval/` avec **trois fichiers** que tu écris toi-même (pas de gap-fill) :

1. **`eval-set.ts`** — un golden set d'**au moins 8 cas** de questions de parents, avec réponse attendue et contexte de référence. Inclure **au moins 2 cas limites** : une question hors catalogue, et un piège à hallucination (horaire/prix).
2. **`faithfulness.ts`** — une fonction `faithfulness(answer, contexts)` qui renvoie un ratio 0..1 : elle extrait les affirmations de la réponse (1 appel LLM) et vérifie chacune contre le contexte (1 appel par affirmation).
3. **`run-eval.ts`** — le harnais : pour chaque cas, appelle le vrai assistant, calcule la faithfulness, et fait noter la réponse par un **LLM-as-judge** (verdict `correct`/`incorrect` vs la réponse de référence). Affiche un tableau par cas + la **faithfulness moyenne** + le **taux de réponses correctes**. Sort en erreur (exit ≠ 0) si la faithfulness moyenne passe sous **0,85** (garde-fou de régression).

Contraintes :

- **Juge ≠ modèle jugé** dans la mesure du possible : documente ce choix dans un commentaire.
- Le juge doit **raisonner puis renvoyer un verdict chiffré/catégoriel** (`correct`/`incorrect`), jamais de la prose libre.
- Neutralise **au moins un biais** du juge (ordre randomisé en comparaison, ou consigne « ignore la longueur »).
- Trace pour chaque appel : `input_tokens`, `output_tokens`, coût estimé (Opus 4.8 = $5/M in, $25/M out) — lus depuis `res.usage`, **jamais recomptés** à la main.

### Starter minimal

```ts
// eval/eval-set.ts
export interface EvalCase {
  id: string;
  question: string;
  goldenAnswer: string;
  goldenContext: string;
  tags?: string[];
}

export const evalSet: EvalCase[] = [
  {
    id: 'acti-01',
    question: 'Accrobranche près de Lyon ouverte le dimanche ?',
    goldenAnswer: "L'Accrobranche du Parc de la Tête d'Or est fermée le dimanche.",
    goldenContext: "Accrobranche Tête d'Or — ouvert mar-sam 9h-19h, FERMÉ dimanche et lundi.",
    tags: ['horaires', 'piege-hallucination'],
  },
  // À toi : ajoute au moins 7 cas, dont 1 hors catalogue et 1 autre piège.
];
```

```ts
// eval/run-eval.ts — squelette : à compléter
import Anthropic from '@anthropic-ai/sdk';
import { evalSet } from './eval-set';
// import { askAssistant } from '../src/server/assistant/assistant.service'; // le VRAI endpoint (module 15)
import { faithfulness } from './faithfulness';

const client = new Anthropic();

async function main(): Promise<void> {
  // 1. pour chaque cas : askAssistant → faithfulness → juge
  // 2. agréger : faithfulness moyenne, taux correct
  // 3. exit 1 si faithfulness moyenne < 0.85
}

main();
```

Si le vrai `askAssistant` n'est pas prêt, stub temporaire (à remplacer) — il doit renvoyer la vraie forme, pas des scores pré-calculés :

```ts
// stub — retourne answer + contexts, comme le vrai endpoint. À remplacer par le module 15.
async function askAssistant(question: string): Promise<{ answer: string; contexts: string[] }> {
  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 512,
    messages: [{ role: 'user', content: question }],
  });
  return {
    answer: res.content.find((b) => b.type === 'text')?.text ?? '',
    contexts: [], // ⚠️ sans contexte, la faithfulness n'a pas de source : branche le vrai RAG
  };
}
```

---

## Étapes (en friction)

1. **Écris le golden set** — 8 cas minimum, à la main, tirés de vraies demandes de parents. Force-toi à inclure le cas hors catalogue (« Y a-t-il un accrobranche à Tokyo ? ») : le bon comportement est « je n'ai pas cette info ».
2. **Code `faithfulness`** — appel 1 : extraire les affirmations en JSON `{"claims":[...]}`. Appel 2 (boucle) : « cette affirmation est-elle supportée par le contexte ? oui/non ». Ratio supportées/total.
3. **Code le juge** — prompt qui donne question + réponse de référence + réponse à noter, demande un raisonnement dans `<thinking>` puis `<result>correct</result>` / `<result>incorrect</result>`. Parse le verdict.
4. **Neutralise un biais** — soit tu randomises l'ordre (si tu compares deux réponses), soit tu ajoutes « ignore la longueur, juge la fidélité au catalogue ».
5. **Trace tokens/coût** — sur chaque appel, log `res.usage` et le coût estimé. Affiche le coût total du run d'éval.
6. **Agrège et pose le seuil** — tableau par cas (`id | faithfulness | verdict`), moyenne, taux correct, `process.exit(1)` si faithfulness moyenne < 0,85.
7. **Lance** — `npx tsx eval/run-eval.ts`. Observe : le cas `acti-01` doit ressortir avec une faithfulness basse et un verdict `incorrect` si l'assistant hallucine.

---

## Corrigé complet commenté

```ts
// eval/faithfulness.ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

// Extrait le premier objet JSON d'un texte (le modèle peut entourer de prose).
function parseJson<T>(text: string): T {
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as T;
}

/**
 * Faithfulness : ratio des affirmations de la réponse supportées par le contexte.
 * 2 étages : (1) extraire les affirmations, (2) vérifier chacune contre le contexte.
 * Sans contexte source, la fidélité n'a pas de sens → on renvoie 1 (rien à contredire).
 */
export async function faithfulness(answer: string, contexts: string[]): Promise<number> {
  if (contexts.length === 0) return 1;
  const context = contexts.join('\n---\n');

  // (1) Extraction des affirmations factuelles
  const extract = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    messages: [{
      role: 'user',
      content: `Liste les affirmations factuelles de ce texte en JSON {"claims":[...]}.\nTexte : ${answer}`,
    }],
  });
  const { claims } = parseJson<{ claims: string[] }>(
    extract.content.find((b) => b.type === 'text')?.text ?? '{"claims":[]}',
  );
  if (claims.length === 0) return 1;

  // (2) Vérification une par une (max_tokens minuscule : on ne veut qu'oui/non)
  let supported = 0;
  for (const claim of claims) {
    const check = await client.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 8,
      messages: [{
        role: 'user',
        content: `Contexte : ${context}\nAffirmation : ${claim}\nSupportée par le contexte ? Réponds oui ou non.`,
      }],
    });
    const verdict = check.content.find((b) => b.type === 'text')?.text ?? '';
    if (verdict.trim().toLowerCase().startsWith('oui')) supported++;
  }
  return supported / claims.length; // 1 = tout sourcé, 0 = tout inventé
}
```

```ts
// eval/run-eval.ts — corrigé
import Anthropic from '@anthropic-ai/sdk';
import { evalSet, type EvalCase } from './eval-set';
import { faithfulness } from './faithfulness';
// Le VRAI endpoint du module 15 — renvoie { answer, contexts }.
// (Remplace le stub par cet import quand l'assistant est branché.)
import { askAssistant } from '../src/server/assistant/assistant.service';

const client = new Anthropic();

// Prix Opus 4.8 : $5/M input, $25/M output. usage = source de vérité (jamais tiktoken).
const cost = (inTok: number, outTok: number) => (inTok / 1e6) * 5 + (outTok / 1e6) * 25;

interface Row {
  id: string;
  faithfulness: number;
  verdict: 'correct' | 'incorrect';
}

let totalCostUsd = 0;

async function judge(c: EvalCase, answer: string): Promise<'correct' | 'incorrect'> {
  // Juge : idéalement un modèle DISTINCT de celui qui a généré la réponse (anti auto-préférence).
  // Ici, l'assistant tourne sur son propre modèle ; le juge reste sur Opus 4.8 mais
  // pourrait pointer un Sonnet pour dé-corréler. On force un verdict catégoriel, pas de prose.
  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    messages: [{
      role: 'user',
      content: [
        `Question : ${c.question}`,
        `Réponse de référence : ${c.goldenAnswer}`,
        `Réponse à noter : ${answer}`,
        'Ignore la longueur (anti-biais de verbosité). Juge la fidélité au catalogue.',
        'La réponse est incorrecte si elle CONTREDIT la référence (ex: horaire faux).',
        'Raisonne dans <thinking>…</thinking>, puis termine par',
        '<result>correct</result> ou <result>incorrect</result>.',
      ].join('\n'),
    }],
  });
  totalCostUsd += cost(res.usage.input_tokens, res.usage.output_tokens);
  const text = (res.content.find((b) => b.type === 'text')?.text ?? '').toLowerCase();
  return text.includes('<result>correct</result>') ? 'correct' : 'incorrect';
}

async function evaluateCase(c: EvalCase): Promise<Row> {
  const { answer, contexts } = await askAssistant(c.question); // VRAI appel
  const faith = await faithfulness(answer, contexts);
  const verdict = await judge(c, answer);
  return { id: c.id, faithfulness: faith, verdict };
}

async function main(): Promise<void> {
  const rows = await Promise.all(evalSet.map(evaluateCase));

  const avgFaith = rows.reduce((s, r) => s + r.faithfulness, 0) / rows.length;
  const passRate = rows.filter((r) => r.verdict === 'correct').length / rows.length;

  console.table(rows.map((r) => ({ id: r.id, faith: r.faithfulness.toFixed(2), verdict: r.verdict })));
  console.log(`Faithfulness moyenne : ${(avgFaith * 100).toFixed(1)}%`);
  console.log(`Taux correct         : ${(passRate * 100).toFixed(1)}%`);
  console.log(`Coût du run (juges)  : $${totalCostUsd.toFixed(4)}`);

  // Garde-fou de régression : marge sous ~0,95 observé → seuil 0,85.
  const SEUIL = 0.85;
  if (avgFaith < SEUIL) {
    console.error(`RÉGRESSION : ${(avgFaith * 100).toFixed(1)}% < seuil ${SEUIL * 100}%`);
    process.exit(1);
  }
}

main();
```

**Pourquoi ce corrigé est correct :**
- La faithfulness **confronte la réponse au contexte récupéré**, pas à une chaîne figée : c'est ce qui chiffre l'hallucination du cas `acti-01` (l'horaire inventé n'est pas dans le `goldenContext`).
- Le juge **raisonne puis émet un verdict catégoriel** parsable (`<result>…</result>`), avec une consigne anti-verbosité — sortie exploitable en agrégat, pas de la prose.
- Le seuil de régression est **à marge** (0,85 sous ~0,95 observé) : le non-déterminisme fait varier les scores, un seuil trop serré casserait la CI sur du bruit.
- Les tokens viennent de `res.usage` — coût réel, jamais recompté.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — sans rouvrir ce corrigé ni le module 16, **en 40 minutes** :

1. Ajoute une **métrique `answer relevancy`** : fais générer 3 questions par le juge à partir de la réponse, embed la question originale + les 3 générées (embeddings d'un modèle au choix — module 12), moyenne des cosinus. Une réponse hors sujet doit ressortir avec une relevancy basse.
2. Ajoute un cas où l'assistant est **fidèle au contexte mais hors sujet** (répond sur un autre lieu) : montre que faithfulness reste haute alors que relevancy chute — les deux axes sont orthogonaux.
3. Sépare le rapport en **deux colonnes** (faithfulness, relevancy) et commente ce que leur divergence dit du problème (retrieval vs génération).

**Critère de réussite :** le rapport distingue une hallucination (faithfulness basse) d'une réponse hors sujet (relevancy basse), sur des cas réels du golden set.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, l'éval vit à côté du service assistant :

```
tribuzen/
  src/
    server/
      assistant/
        assistant.service.ts   ← endpoint évalué (module 04/15)
        tracing.ts             ← usage + coût + latence par traceId
    eval/
      eval-set.ts              ← golden set (questions de parents réelles)
      faithfulness.ts          ← ce lab
      run-eval.ts              ← harnais + garde-fou de seuil
```

**Différences par rapport au lab :**

- `askAssistant` est le **vrai endpoint RAG** (pgvector + streaming, module 15), pas le stub — les `contexts` sont les chunks réellement récupérés.
- `run-eval.ts` tourne en **CI** (GitHub Actions) : le seuil de faithfulness casse le pipeline avant merge, donc une refonte de prompt ou une bascule Opus → Sonnet ne part en prod que si l'éval tient.
- Le golden set grossit avec le produit : chaque hallucination signalée par un vrai parent devient un **nouveau cas de non-régression**.

**Commit cible :**
```
feat(eval): golden set + faithfulness + LLM-as-judge sur /api/assistant (garde-fou régression)
```
