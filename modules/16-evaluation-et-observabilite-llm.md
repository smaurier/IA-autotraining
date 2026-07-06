---
titre: Évaluation et observabilité d'un système LLM
cours: 18-ia
notions: ["non-déterminisme des sorties LLM", "dimensions d'évaluation (exactitude, fidélité, pertinence, hallucination)", "eval dataset (golden set)", "LLM-as-judge (grille + rubrique)", "biais de position et de verbosité du juge", "métriques RAG (faithfulness, context precision, context recall)", "answer relevancy (cosinus des questions générées)", "détection d'hallucination", "observabilité LLM (traces, tokens, coûts, latence)", "tests de régression LLM"]
outcomes:
  - sait construire un eval dataset (golden set) représentatif pour un système LLM
  - sait coder un LLM-as-judge avec une grille chiffrée et en connaître les biais (position, verbosité)
  - sait mesurer les 3 métriques RAG clés (faithfulness, context precision, context recall) et answer relevancy
  - sait détecter une hallucination en confrontant la réponse au contexte récupéré
  - sait tracer un appel LLM (tokens, coût, latence) et poser un garde-fou de régression
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings, 12-llms-locaux-ollama, 13-rag-fondamental, 14-rag-avance, 15-chatbot-rag-projet]
next: 17-securite-et-ethique
libs: ["@anthropic-ai/sdk"]
tribuzen: back-office TribuZen — eval set + LLM-as-judge qui mesure si l'assistant /api/assistant hallucine sur le catalogue d'activités
last-reviewed: 2026-07
---

# Évaluation et observabilité d'un système LLM

> **Outcomes — tu sauras FAIRE :** construire un eval dataset représentatif, coder un LLM-as-judge chiffré (et repérer ses biais), mesurer les métriques RAG (faithfulness, context precision/recall, answer relevancy), détecter une hallucination, et tracer tokens/coût/latence avec un garde-fou de régression.
> **Difficulté :** :star::star::star::star:
>
> **Portée :** ce module mesure la **qualité** d'un système LLM (le chatbot RAG du module 15) et instrumente ses appels (tokens, coût, latence). L'**observabilité générale** de l'application (logs structurés, métriques Prometheus, tracing distribué, alerting/SLO) est le sujet du **cours 16 (Observabilité & Monitoring)** — ici on reste sur ce qui est propre au LLM.
>
> **Faits vérifiés :** guide d'évaluation Anthropic (`platform.claude.com/docs/.../develop-tests`) pour les principes d'éval et le LLM-graded ; définitions des métriques RAG contre la doc **ragas** (`docs.ragas.io`). Modèle par défaut : **Claude Opus 4.8** (`claude-opus-4-8`).

## 1. Cas concret d'abord

TribuZen a livré son assistant famille (module 15) : un RAG sur le catalogue d'activités, exposé via `/api/assistant`. En démo, un parent demande :

> « Une sortie accrobranche près de Lyon, ouverte dimanche ? »

L'assistant répond, très sûr de lui :

> « L'Accrobranche du Parc de la Tête d'Or est ouverte tous les dimanches de 9h à 19h. »

Sauf que le catalogue TribuZen indique que ce parc est **fermé le dimanche**. Le modèle a **halluciné** un horaire plausible. En code classique, un test unitaire attraperait ça : `assert horaire === fermé`. Ici, la sortie est du texte libre, non-déterministe : relancé, l'assistant répond « ouverte de 10h à 18h » — encore faux, mais différemment.

**Trois questions concrètes auxquelles ce module répond :**

1. **Comment savoir, avant de livrer, que l'assistant hallucine ?** → un **eval dataset** (questions + réponses attendues + contexte) et une exécution reproductible.
2. **Comment noter automatiquement une réponse en texte libre ?** → un **LLM-as-judge** avec une grille chiffrée, et la mesure de la **faithfulness** (la réponse colle-t-elle au contexte récupéré ?).
3. **Comment empêcher une régression** quand on change le prompt ou le modèle ? → un seuil sur le score d'éval, rejoué en CI, plus le **tracing** (tokens, coût, latence) de chaque appel.

À la fin, tu sais transformer « l'assistant a l'air bien » en un chiffre défendable, mesuré sur un jeu fixe, qui casse la CI s'il baisse.

---

## 2. Théorie complète, concise

### 2.1 Pourquoi c'est différent du test unitaire

Une sortie LLM est **non-déterministe** (deux appels identiques divergent) et **subjective** (plusieurs réponses correctes coexistent). On ne peut donc pas comparer à une chaîne unique. On mesure des **dimensions** sur un **échantillon** et on raisonne en **agrégats** (moyenne, taux), pas en pass/fail par appel.

Le guide Anthropic pose 4 qualités d'un bon critère de succès : **spécifique**, **mesurable**, **atteignable**, **pertinent**. « Bonne performance » ne se mesure pas ; « ≥ 90 % de réponses jugées fidèles au catalogue sur 50 questions » se mesure.

### 2.2 Les dimensions à mesurer

| Dimension | Question | Comment on la mesure |
|-----------|----------|----------------------|
| Exactitude | La réponse est-elle factuellement correcte ? | Match sur réponse attendue (golden), ou juge |
| Fidélité (faithfulness) | La réponse s'appuie-t-elle sur le contexte récupéré ? | Ratio d'affirmations supportées |
| Pertinence (answer relevancy) | La réponse répond-elle à la question posée ? | Similarité question ↔ questions régénérées |
| Hallucination | Le modèle invente-t-il des faits ? | Affirmations non supportées par le contexte |
| Cohérence / ton | La réponse est-elle claire, dans le bon ton ? | LLM-as-judge (échelle 1-5) |
| Latence | Combien de temps pour répondre ? | TTFT, tokens/s |
| Coût | Combien coûte une réponse ? | tokens × prix modèle |

> **Analogie :** évaluer un LLM, c'est noter un restaurant, pas vérifier une addition. On ne coche pas « plat = correct » : on mesure goût, service, régularité sur plusieurs visites. D'où l'échantillon et les moyennes.

### 2.3 L'eval dataset (golden set)

C'est le socle : sans jeu de test, aucune mesure. Une entrée = une question, sa **réponse attendue** (golden answer), et — pour un RAG — le **contexte** ou la source qui fait foi.

```ts
interface EvalCase {
  id: string;
  question: string;
  goldenAnswer: string;      // réponse de référence (vérité terrain)
  goldenContext?: string;    // extrait du catalogue qui fait foi (RAG)
  tags?: string[];           // ex: 'horaires', 'edge-case', 'hors-catalogue'
}

const evalSet: EvalCase[] = [
  {
    id: 'acti-01',
    question: 'Accrobranche près de Lyon ouverte le dimanche ?',
    goldenAnswer: "L'Accrobranche du Parc de la Tête d'Or est fermée le dimanche.",
    goldenContext: 'Accrobranche Tête d\'Or — ouvert mar-sam 9h-19h, FERMÉ dimanche et lundi.',
    tags: ['horaires', 'piege-hallucination'],
  },
  // … 20 à 50 cas, incluant des cas limites
];
```

Principes de conception (guide Anthropic) :

- **Task-specific** : les questions reflètent la vraie distribution des demandes TribuZen (sorties, horaires, météo, budget), **cas limites inclus** (question hors catalogue, entrée trop longue, demande ambiguë).
- **Automatisable** : structure les cas pour un grading automatique (match, code, ou juge LLM).
- **Volume > perfection** : beaucoup de cas au signal moyen valent mieux que quelques cas parfaits notés à la main. Fais générer des variantes par Claude à partir d'un noyau écrit à la main.

### 2.4 Les 3 méthodes de grading

Le guide Anthropic classe du plus rapide au plus flexible :

1. **Code-based** — le plus fiable et scalable, mais rigide : `output === golden` (exact match) ou `golden.includes(...)` (string match). Parfait pour une classif (sentiment, catégorie), inadapté au texte libre.
2. **Humain** — le plus fin, mais lent et cher. À réserver au calibrage.
3. **LLM-based (LLM-as-judge)** — rapide, flexible, scalable, adapté au jugement complexe. À **valider** contre l'humain avant de l'industrialiser.

### 2.5 LLM-as-judge

Un LLM note la sortie d'un autre LLM selon une **rubrique**. C'est le standard quand la réponse est en texte libre. Règles issues du guide Anthropic :

- **Rubrique détaillée et chiffrée** : demande une sortie **empirique** — `1-5` ou `correct/incorrect` — jamais une appréciation en prose.
- **Raisonnement puis score** : fais raisonner le juge dans des balises, puis **jette** le raisonnement et ne gardes que le score. Ça améliore la fiabilité sur les jugements complexes.
- **Juge ≠ modèle jugé** (recommandation Anthropic) : évite qu'un modèle s'auto-flatte.

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

interface JudgeVerdict {
  scores: { exactitude: number; fidelite: number; pertinence: number };
  verdict: 'correct' | 'incorrect';
}

async function judge(
  question: string,
  answer: string,
  golden: string,
  context: string,
): Promise<JudgeVerdict> {
  const rubric = [
    'exactitude : la réponse contredit-elle la réponse de référence ? (1=oui, 5=identique)',
    'fidelite  : chaque fait vient-il du contexte fourni ? (1=inventé, 5=tout sourcé)',
    'pertinence: la réponse répond-elle à la question ? (1=hors sujet, 5=pile)',
  ].join('\n');

  const prompt = [
    `Question : ${question}`,
    `Réponse de référence : ${golden}`,
    `Contexte source : ${context}`,
    `Réponse à noter : ${answer}`,
    '',
    'Note chaque critère de 1 à 5 selon la grille :',
    rubric,
    '',
    'Raisonne dans <thinking>…</thinking>, puis renvoie UNIQUEMENT ce JSON :',
    '{"exactitude":n,"fidelite":n,"pertinence":n,"verdict":"correct|incorrect"}',
  ].join('\n');

  const res = await client.messages.create({
    model: 'claude-opus-4-8', // juge distinct du modèle jugé si possible
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = res.content.find((b) => b.type === 'text')?.text ?? '{}';
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  const p = JSON.parse(json);
  return {
    scores: { exactitude: p.exactitude, fidelite: p.fidelite, pertinence: p.pertinence },
    verdict: p.verdict,
  };
}
```

**Biais connus du juge** (à neutraliser) :

- **Biais de position** : en comparaison A/B, le juge favorise la 1ʳᵉ (ou la 2ᵉ) position. Remède : **randomiser l'ordre**, ou évaluer les deux ordres et moyenner.
- **Biais de verbosité** : le juge préfère la réponse la plus longue, même moins juste. Remède : rubrique qui pénalise le hors-sujet, exemples calibrés.
- **Auto-préférence** : un modèle note mieux ses propres sorties. Remède : juge d'une autre famille/modèle.

### 2.6 Métriques RAG (vérifiées contre ragas)

Pour un RAG, on décompose la qualité en métriques ciblant chaque étage (retrieval vs génération). Définitions **ragas** :

| Métrique | Ce qu'elle mesure | Formule (ragas) | Inputs |
|----------|-------------------|-----------------|--------|
| **Faithfulness** | La réponse est-elle supportée par le contexte ? | affirmations supportées ÷ total des affirmations de la réponse | réponse + contextes |
| **Answer relevancy** | La réponse vise-t-elle la question ? | moyenne des cosinus entre la question et *m* questions régénérées depuis la réponse | question + réponse |
| **Context precision** | Les chunks récupérés sont-ils pertinents (et bien classés) ? | moyenne de Precision@k pondérée par la pertinence des top-K | question + contextes (+ référence) |
| **Context recall** | Le contexte couvre-t-il ce qu'il fallait ? | affirmations de la référence attribuables au contexte ÷ total des affirmations de la référence | contextes + référence |

Diagnostic clé : **faithfulness basse + context precision haute** → problème de **génération** (le modèle invente malgré un bon contexte). **Context recall bas** → problème de **retrieval** (le bon chunk n'a pas été récupéré ; retour au module 14). Séparer les deux étages, c'est savoir où corriger.

Calcul de faithfulness (le plus actionnable pour TribuZen) :

```ts
/**
 * Faithfulness : ratio des affirmations de la réponse qui sont
 * supportées par le contexte récupéré. Deux appels LLM :
 *  1) extraire les affirmations, 2) vérifier chacune contre le contexte.
 */
async function faithfulness(answer: string, contexts: string[]): Promise<number> {
  const context = contexts.join('\n---\n');

  const extract = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    messages: [{
      role: 'user',
      content: `Liste les affirmations factuelles de ce texte en JSON {"claims":[...]}.\nTexte : ${answer}`,
    }],
  });
  const claimsText = extract.content.find((b) => b.type === 'text')?.text ?? '{"claims":[]}';
  const { claims } = JSON.parse(claimsText.slice(claimsText.indexOf('{'), claimsText.lastIndexOf('}') + 1));

  let supported = 0;
  for (const claim of claims as string[]) {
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
  return claims.length > 0 ? supported / claims.length : 1;
}
```

> **À retenir :** dans le cas concret, l'horaire inventé est une affirmation **non supportée** par le `goldenContext` (« FERMÉ dimanche ») → faithfulness chute, l'hallucination est chiffrée. C'est exactement le signal qu'on veut.

### 2.7 Détection d'hallucination

Une hallucination = une affirmation de la réponse **non supportée** par le contexte source. C'est le complément de la faithfulness : `taux_hallucination ≈ 1 − faithfulness`. On peut aussi typer les hallucinations pour le triage :

| Type | Description | Exemple TribuZen |
|------|-------------|------------------|
| Factuelle | Invente un fait | horaire d'ouverture inexistant |
| Contradiction | Contredit le contexte | contexte dit « fermé dim », réponse dit « ouvert dim » |
| Fabrication | Détail plausible inventé | prix, adresse, numéro de réservation fictifs |
| Attribution | Source inexistante | « selon la fiche officielle… » alors qu'elle ne le dit pas |

### 2.8 Observabilité LLM : tokens, coût, latence

On instrumente chaque appel pour trois grandeurs propres au LLM. Le SDK Anthropic les fournit sans effort :

```ts
const start = performance.now();
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 1024,
  messages: [{ role: 'user', content: question }],
});
const latencyMs = Math.round(performance.now() - start);

// usage : source de vérité pour tokens et coût (prix Opus 4.8 = $5/M in, $25/M out)
const { input_tokens, output_tokens } = res.usage;
const costUsd = (input_tokens / 1e6) * 5 + (output_tokens / 1e6) * 25;

console.log({ latencyMs, input_tokens, output_tokens, costUsd });
```

Une **trace** relie les étapes d'une même requête RAG (embedding → retrieval → génération → éval) sous un `traceId` commun, pour voir où part le temps et le budget. Des plateformes dédiées (Langfuse en open source, Langsmith côté LangChain) offrent ce tracing clé en main. Le **tracing distribué générique** (OpenTelemetry, spans HTTP/DB) et l'**alerting/SLO** relèvent du **cours 16** — ici on capture seulement les champs propres au LLM (`model`, `usage`, `stop_reason`, coût).

### 2.9 Tests de régression LLM

L'éval devient un **garde-fou** : on rejoue le golden set en CI et on **bloque** si le score passe sous un seuil. C'est ce qui empêche qu'un « petit changement de prompt » ou une bascule de modèle dégrade la prod sans qu'on le voie.

```ts
async function runRegression(evalSet: EvalCase[], minFaithfulness = 0.9): Promise<void> {
  let sum = 0;
  for (const c of evalSet) {
    const { answer, contexts } = await askAssistant(c.question); // le vrai endpoint
    sum += await faithfulness(answer, contexts);
  }
  const avg = sum / evalSet.length;
  console.log(`Faithfulness moyenne : ${(avg * 100).toFixed(1)}%`);
  if (avg < minFaithfulness) {
    throw new Error(`RÉGRESSION : ${(avg * 100).toFixed(1)}% < seuil ${minFaithfulness * 100}%`);
  }
}
```

> **Attention non-déterminisme :** comme les scores varient d'un run à l'autre, un seuil trop serré crée des faux positifs en CI. Fixe un seuil avec marge (ex. 0,90 quand tu observes ~0,95), et compare des **moyennes sur l'ensemble**, pas cas par cas.

---

## 3. Worked examples

### Exemple 1 — Attraper l'hallucination du cas concret

On assemble golden set + faithfulness + juge pour transformer « l'assistant a halluciné » en un rapport chiffré.

```ts
// eval/run-eval.ts
import Anthropic from '@anthropic-ai/sdk';
import { askAssistant } from '../api/assistant'; // module 04/15 : renvoie { answer, contexts }

const client = new Anthropic();

interface EvalCase {
  id: string;
  question: string;
  goldenAnswer: string;
  goldenContext: string;
}

const evalSet: EvalCase[] = [
  {
    id: 'acti-01',
    question: 'Accrobranche près de Lyon ouverte le dimanche ?',
    goldenAnswer: "L'Accrobranche du Parc de la Tête d'Or est fermée le dimanche.",
    goldenContext: "Accrobranche Tête d'Or — ouvert mar-sam 9h-19h, FERMÉ dimanche et lundi.",
  },
  // … autres cas
];

interface CaseReport {
  id: string;
  faithfulness: number;   // 0..1 — 1 = tout sourcé
  judge: 'correct' | 'incorrect';
  answer: string;
}

async function evaluateCase(c: EvalCase): Promise<CaseReport> {
  // 1. On interroge le VRAI endpoint (pas de réponse simulée)
  const { answer, contexts } = await askAssistant(c.question);

  // 2. Faithfulness : la réponse tient-elle dans le contexte récupéré ?
  const faith = await faithfulness(answer, contexts);

  // 3. Juge : verdict correct/incorrect vs la réponse de référence
  const grader = [
    `Question : ${c.question}`,
    `Réponse de référence : ${c.goldenAnswer}`,
    `Réponse à noter : ${answer}`,
    'Raisonne dans <thinking>, puis renvoie <result>correct</result> ou <result>incorrect</result>.',
    'La réponse est incorrecte si elle contredit la référence (ex: horaire faux).',
  ].join('\n');

  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    messages: [{ role: 'user', content: grader }],
  });
  const text = (res.content.find((b) => b.type === 'text')?.text ?? '').toLowerCase();
  const judge = text.includes('<result>correct</result>') ? 'correct' : 'incorrect';

  return { id: c.id, faithfulness: faith, judge, answer };
}

async function main(): Promise<void> {
  const reports = await Promise.all(evalSet.map(evaluateCase));

  const avgFaith = reports.reduce((s, r) => s + r.faithfulness, 0) / reports.length;
  const passRate = reports.filter((r) => r.judge === 'correct').length / reports.length;

  console.table(reports.map((r) => ({ id: r.id, faith: r.faithfulness.toFixed(2), judge: r.judge })));
  console.log(`Faithfulness moyenne : ${(avgFaith * 100).toFixed(1)}%`);
  console.log(`Taux de réponses correctes : ${(passRate * 100).toFixed(1)}%`);
}

main();
```

**Ce que ça donne sur `acti-01` :** l'assistant a répondu « ouverte le dimanche 9h-19h ». La faithfulness confronte cette affirmation au `goldenContext` (« FERMÉ dimanche ») → **non supportée** → `faithfulness ≈ 0`. Le juge lit la contradiction avec la référence → `verdict: 'incorrect'`. L'hallucination, invisible en démo, est maintenant un **chiffre rouge dans le rapport**.

### Exemple 2 — Comparer deux prompts sans biais de position

On veut savoir si un system prompt v2 (« cite toujours l'horaire exact du catalogue, sinon dis que tu ne sais pas ») bat le v1. On randomise l'ordre présenté au juge pour neutraliser le biais de position.

```ts
async function pairwise(
  question: string,
  answerV1: string,
  answerV2: string,
): Promise<'v1' | 'v2' | 'tie'> {
  // On mélange l'ordre : le juge ne doit pas savoir qui est qui
  const swap = Math.random() < 0.5;
  const [first, second] = swap ? [answerV2, answerV1] : [answerV1, answerV2];

  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 512,
    messages: [{
      role: 'user',
      content: [
        `Question : ${question}`,
        `Réponse 1 : ${first}`,
        `Réponse 2 : ${second}`,
        'Laquelle est la plus fidèle et pertinente ? Ignore la longueur.',
        'Réponds UNIQUEMENT "1", "2" ou "egalite".',
      ].join('\n'),
    }],
  });

  const pick = (res.content.find((b) => b.type === 'text')?.text ?? '').trim();
  if (pick.startsWith('1')) return swap ? 'v2' : 'v1'; // on dé-swappe
  if (pick.startsWith('2')) return swap ? 'v1' : 'v2';
  return 'tie';
}
```

Sur les N questions du golden set, on compte les victoires de chaque prompt. On ne conclut que si l'écart est net sur l'ensemble — un run isolé ne prouve rien (non-déterminisme).

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Croire que BLEU/ROUGE mesurent le « sens »

BLEU et ROUGE comparent des **n-grammes**, pas le sens. « Le félin se repose » et « Le chat dort » disent la même chose avec un score BLEU faible. Ces métriques restent utiles sur des tâches à référence rigide (traduction, résumé extractif — ROUGE-L est d'ailleurs cité par Anthropic pour le résumé), mais pour un chatbot RAG en texte libre, elles sont trompeuses. Utilise le **LLM-as-judge** et la **faithfulness**.

### PIÈGE #2 — Un seul run = une vérité

Les sorties sont non-déterministes. Juger un système sur **une** réponse, ou fixer un seuil de régression sur **un** cas, produit des faux positifs/négatifs à chaque run. Mesure sur un **échantillon** et raisonne en **moyenne/taux**.

### PIÈGE #3 — Le juge est le modèle qu'on évalue

Faire noter Opus par Opus gonfle les scores (auto-préférence). Le guide Anthropic recommande un **juge distinct** du modèle jugé. À défaut, calibre le juge contre quelques notes humaines avant de lui faire confiance.

### PIÈGE #4 — Confondre faithfulness et answer relevancy

**Faithfulness** = « la réponse colle-t-elle au **contexte** ? » (anti-hallucination). **Answer relevancy** = « la réponse vise-t-elle la **question** ? ». Une réponse peut être 100 % fidèle au contexte mais hors sujet (relevancy basse), ou pile dans la question mais inventée (faithfulness basse). Ce sont deux axes orthogonaux.

### PIÈGE #5 — Diagnostiquer sans séparer retrieval et génération

Score global bas ≠ savoir quoi corriger. **Context recall bas** = le retrieval n'a pas ramené le bon chunk (problème module 14 : chunking, embeddings, top-K). **Faithfulness basse avec context precision haute** = la génération invente malgré un bon contexte (problème de prompt/modèle). Mesure les étages séparément.

### PIÈGE #6 — Grader en prose

Demander au juge « que penses-tu de cette réponse ? » donne un texte inexploitable à l'échelle. Impose une sortie **empirique** : `1-5` ou `correct/incorrect`, précédée d'un raisonnement qu'on **jette**. Sinon pas d'agrégat, pas de seuil, pas de CI.

### PIÈGE #7 — Estimer les tokens au lieu de lire `usage`

Ne recompte pas les tokens à la main (et surtout pas avec `tiktoken`, tokenizer d'OpenAI). `res.usage.input_tokens` / `output_tokens` de la réponse Anthropic est la source de vérité pour le coût et l'observabilité.

---

## 5. Ancrage TribuZen

L'évaluation est le filet de sécurité du volet « assistant famille » de TribuZen — celui qui empêche de livrer un assistant qui invente des horaires.

**`eval/tribuzen-activities.eval.ts`** (Exemple 1) — un golden set d'une trentaine de questions réelles de parents (sorties, horaires, météo, budget, cas hors catalogue), avec réponse et contexte de référence tirés du vrai catalogue. On mesure **faithfulness** (hallucination sur les activités) et un **verdict de juge** correct/incorrect.

**`eval/regression.ci.ts`** — le golden set rejoué en CI : si la faithfulness moyenne passe sous 0,90, le pipeline casse. Bascule de modèle (Opus → Sonnet pour le coût) ou refonte du system prompt ne partent en prod que si l'éval tient.

**`server/assistant/tracing.ts`** — chaque appel `/api/assistant` logue `model`, `usage` (tokens), `costUsd` et `latencyMs` sous un `traceId`. Le back-office affiche coût/jour et latence p95. L'agrégation, les dashboards et l'alerting généraux sont branchés sur la stack du **cours 16**.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      assistant/
        assistant.service.ts   ← endpoint évalué (module 04/15)
        tracing.ts             ← usage + coût + latence par traceId
    eval/
      tribuzen-activities.eval.ts  ← golden set + faithfulness + LLM-as-judge
      faithfulness.ts              ← §2.6
      regression.ci.ts             ← garde-fou de seuil en CI
```

---

## 6. Points clés

1. Une sortie LLM est non-déterministe et subjective : on mesure des dimensions sur un **échantillon** en agrégats, pas en pass/fail par appel.
2. Un bon critère d'éval est spécifique, mesurable, atteignable, pertinent (guide Anthropic).
3. L'**eval dataset** (question + golden answer + contexte) est le socle : task-specific, cas limites inclus, volume > perfection.
4. Trois méthodes de grading : code-based (rapide, rigide), humain (fin, cher), **LLM-as-judge** (flexible, à valider avant de scaler).
5. LLM-as-judge : rubrique chiffrée (`1-5` / `correct`), raisonnement puis score jeté, juge **distinct** du modèle jugé ; méfie-toi des biais de **position** et de **verbosité**.
6. Métriques RAG (ragas) : **faithfulness** (réponse ÷ contexte), **answer relevancy** (question ↔ questions régénérées), **context precision/recall** (qualité du retrieval).
7. Diagnostic : context recall bas → retrieval ; faithfulness basse + precision haute → génération.
8. Hallucination = affirmation non supportée par le contexte ; `taux ≈ 1 − faithfulness`.
9. Observabilité LLM = tracer `usage` (tokens), coût et latence par `traceId` ; l'observabilité générale (OTel, SLO, alerting) est le cours 16.
10. Test de régression = golden set rejoué en CI avec seuil à marge ; il bloque les dégradations de prompt/modèle.

---

## 7. Seeds Anki

```
Pourquoi ne peut-on pas évaluer un LLM comme du code classique ?|Ses sorties sont non-déterministes (deux appels identiques divergent) et subjectives (plusieurs réponses correctes). On mesure des dimensions sur un échantillon en agrégats (moyenne, taux), pas en pass/fail par appel.
Qu'est-ce qu'un eval dataset (golden set) et que contient une entrée ?|Le jeu de test socle de l'évaluation. Une entrée = une question, sa réponse attendue (golden answer) et, pour un RAG, le contexte/source qui fait foi. Conçu task-specific, cas limites inclus, volume > perfection.
Quelles sont les 3 méthodes de grading et laquelle pour du texte libre ?|Code-based (exact/string match, rapide mais rigide), humain (fin mais lent/cher), LLM-based (LLM-as-judge, flexible et scalable). Pour du texte libre on utilise le LLM-as-judge, validé contre l'humain avant de scaler.
Quelles règles pour un LLM-as-judge fiable ?|Rubrique détaillée et sortie chiffrée (1-5 ou correct/incorrect), faire raisonner le juge puis jeter le raisonnement, et utiliser un juge distinct du modèle jugé. Neutraliser les biais de position (randomiser l'ordre) et de verbosité.
Différence entre faithfulness et answer relevancy ?|Faithfulness = la réponse est-elle supportée par le contexte récupéré (anti-hallucination, affirmations supportées ÷ total). Answer relevancy = la réponse vise-t-elle la question (cosinus entre la question et des questions régénérées depuis la réponse). Axes orthogonaux.
Comment diagnostiquer avec les métriques RAG où corriger ?|Context recall bas → le retrieval n'a pas ramené le bon chunk (module 14). Faithfulness basse avec context precision haute → la génération invente malgré un bon contexte (prompt/modèle). Séparer les étages retrieval et génération.
Comment détecter et chiffrer une hallucination sur le catalogue TribuZen ?|Une hallucination est une affirmation non supportée par le contexte source. On extrait les affirmations de la réponse et on vérifie chacune contre le contexte : taux d'hallucination ≈ 1 − faithfulness. L'horaire inventé, absent du goldenContext, fait chuter la faithfulness.
Que trace-t-on pour l'observabilité LLM et où lire les tokens ?|model, usage (input/output tokens), coût (tokens × prix), latence, stop_reason, sous un traceId commun aux étapes de la requête. Les tokens se lisent dans res.usage (source de vérité), jamais recomptés avec tiktoken. L'observabilité générale (OTel, SLO, alerting) est le cours 16.
Comment un test de régression LLM empêche-t-il une dégradation ?|On rejoue le golden set en CI et on bloque si le score moyen passe sous un seuil (ex: faithfulness < 0,90). Seuil avec marge à cause du non-déterminisme, comparaison sur des moyennes d'ensemble et pas cas par cas.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-16-evaluation-et-observabilite-llm/README.md`. Construire un mini eval set + un LLM-as-judge pour l'assistant TribuZen avec le vrai SDK `@anthropic-ai/sdk` — golden set écrit à la main, faithfulness chiffrée, grille de coach, variante J+30, zéro harnais simulé.
