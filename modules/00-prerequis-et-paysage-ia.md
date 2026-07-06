---
titre: Prérequis et paysage de l'IA (LLM en 2026)
cours: 18-ia
notions: ["LLM comme prédicteur de tokens", "token", "embedding", "context window", "temperature", "inférence", "capacités et limites d'un LLM", "hallucination", "paysage des modèles 2026", "Claude Opus 4.8", "propriétaire vs open-source", "quand utiliser un LLM"]
outcomes:
  - sait expliquer ce qu'est (et ce que n'est pas) un LLM en termes de prédiction de tokens
  - sait situer les grandes familles de modèles de 2026 et en choisir une selon le cas d'usage
  - sait décider quand un LLM est le bon outil et quand il ne l'est pas
  - sait préparer un environnement Node/TypeScript prêt à appeler l'API Claude
prerequis: []
next: 01-prompting-fondamental
libs: []
tribuzen: cours 18-ia — cartographie des usages IA de TribuZen (assistant famille, RAG activités, agent de suggestion de sorties)
last-reviewed: 2026-07
---

# Prérequis et paysage de l'IA (LLM en 2026)

> **Outcomes — tu sauras FAIRE :** expliquer ce qu'est un LLM (prédiction de tokens), situer et choisir une famille de modèles 2026, décider quand un LLM est le bon outil, préparer un environnement prêt pour l'API Claude.
> **Difficulté :** :star::star:
>
> **Portée :** ce module pose le vocabulaire et la carte du terrain. Le *prompting* (module 01), l'*API Claude* en détail (module 04), le *fonctionnement interne* transformer/attention (modules 07-09) et le *RAG* (modules 13-15) viennent plus tard. Ici, on installe les fondations et on choisit un modèle sans encore le manipuler en profondeur.

## 1. Cas concret d'abord

Tu démarres le volet IA de **TribuZen** (l'app d'organisation familiale du fil rouge). Le product owner arrive avec trois demandes :

1. « Un **assistant famille** qui répond en langage naturel : *quelles sorties gratuites ce week-end près de chez nous ?* »
2. « Une **recherche intelligente** dans notre base d'activités : l'utilisateur tape *activité calme pour un enfant de 3 ans* et on trouve les bonnes fiches, même sans mot-clé exact. »
3. « Un **calcul du budget mensuel** de la famille à partir des dépenses saisies. »

Avant d'écrire une ligne de code, tu dois trancher **trois questions** que ce module te donne les moyens de résoudre :

```text
Demande 1 (assistant)   → un LLM en direct convient-il ? avec quel modèle ?
Demande 2 (recherche)   → un LLM seul suffit-il, ou faut-il des embeddings (RAG) ?
Demande 3 (budget)      → est-ce même un problème d'IA, ou juste une addition ?
```

Réponse courte, qu'on va justifier tout au long du module : la **1** est un cas LLM direct (choix du modèle selon coût/latence), la **2** demande des **embeddings** (recherche sémantique, base du RAG des modules 13-15), et la **3** n'est **pas** un problème d'IA — c'est une somme déterministe, un LLM y serait plus lent, plus cher et parfois **faux**. Savoir dire « ce n'est pas pour un LLM » est une compétence de ce module autant que savoir en utiliser un.

---

## 2. Théorie complète, concise

### 2.1 Ce qu'est un LLM : un prédicteur de tokens

Un **LLM** (Large Language Model) est un réseau de neurones entraîné sur d'énormes quantités de texte pour une tâche unique : **prédire le prochain token** à partir de tout ce qui précède. Rien de plus.

- Ton téléphone prédit le prochain **mot** à partir des quelques mots précédents.
- Un LLM prédit le prochain **token** à partir de toute la conversation, entraîné sur une part immense d'Internet.

Il génère le texte **token par token, de gauche à droite**. Il ne « relit » pas ce qu'il a écrit, il ne « réfléchit » pas en arrière. C'est une prédiction séquentielle, massivement parallélisée. À grande échelle, cette simple prédiction produit un comportement qui **ressemble** fortement à de la compréhension — mais l'objectif interne reste : *quel token est le plus probable ensuite ?*

### 2.2 Ce qu'un LLM n'est PAS

C'est la moitié la plus utile du module. Un LLM **n'est pas** :

- **une base de connaissances fiable** — il produit le texte le plus *plausible*, pas le plus *vrai*. D'où les **hallucinations** (affirmations fausses énoncées avec assurance).
- **une calculatrice** — il n'exécute pas d'arithmétique, il prédit à quoi ressemble une réponse. Pour le budget de TribuZen, du code déterministe est requis.
- **déterministe par défaut** — à `temperature > 0`, deux appels identiques peuvent différer.
- **conscient de l'heure ou d'événements récents** — sa connaissance s'arrête à une *date de coupure* (cutoff). Sans outil externe, il ne connaît ni la date du jour ni la météo de ce week-end.
- **une source à jour** — un modèle figé ne « sait » rien après son entraînement.

> Règle d'or : un LLM est excellent pour **transformer du langage** (résumer, reformuler, classer, extraire, générer du code) et médiocre comme **oracle de faits** ou moteur de calcul. On lui *donne* les faits (contexte, RAG, outils) plutôt que de lui faire confiance de mémoire.

### 2.3 Le vocabulaire minimal

| Terme | Définition courte | À retenir |
| --- | --- | --- |
| **Token** | Morceau de texte (ni mot, ni caractère) défini par le tokenizer du modèle | On **facture** et on **compte le contexte** en tokens |
| **Inférence** | Le fait de générer une réponse à partir d'une entrée | Chaque appel API = une inférence |
| **Prompt / completion** | Ce que tu envoies / ce que le modèle génère | Input tokens / output tokens |
| **Context window** | Nombre max de tokens traités en une requête (input + output) | Contrainte n°1 ; se mesure en tokens |
| **Embedding** | Représentation numérique (vecteur) d'un texte ; textes proches → vecteurs proches | Base de la **recherche sémantique** et du RAG |
| **Hallucination** | Affirmation fausse énoncée avec assurance | Le risque n°1 en production |

Ordre de grandeur des tokens : anglais ≈ 4 caractères/token, français ≈ 3 caractères/token (un peu moins efficace), code très variable. « Bonjour » ≈ 2 tokens. La **context window** englobe *tout* : system prompt + historique + message courant + réponse générée.

### 2.4 Les leviers de génération (paramètres)

Tu n'as pas besoin de tout maîtriser aujourd'hui, mais retiens les deux qui comptent :

- **`temperature`** (souvent 0.0 à 1.0) — contrôle l'aléa. `0` = quasi déterministe (code, extraction, classification). `0.7-1.0` = créatif (brainstorming, rédaction). C'est ton **levier principal**.
- **`max_tokens`** — plafond de la réponse. C'est une limite *haute* : tu ne paies que les tokens réellement générés.

Autres leviers, plus rares : `top_p` (nucleus sampling) et `top_k` — Anthropic recommande d'ajuster **surtout la `temperature`**, et rarement `temperature` et `top_p` en même temps.

### 2.5 Le paysage des modèles en 2026

Deux mondes coexistent.

**Modèles propriétaires (via API, tu n'héberges rien).** La famille **Claude** d'Anthropic est structurée par niveaux. Données vérifiées sur la doc officielle (models overview) en juillet 2026 :

| Modèle | ID API | Context | Prix (input / output par Mtok) | Pour quoi |
| --- | --- | --- | --- | --- |
| **Claude Opus 4.8** *(défaut du cours)* | `claude-opus-4-8` | 1M tokens | 5 $ / 25 $ | Agentique complexe, code, entreprise |
| **Claude Sonnet 5** | `claude-sonnet-5` | 1M tokens | 3 $ / 15 $ (intro 2 $ / 10 $ jusqu'au 31/08/2026) | Meilleur équilibre vitesse/intelligence |
| **Claude Haiku 4.5** | `claude-haiku-4-5` | 200k tokens | 1 $ / 5 $ | Le plus rapide, tâches simples à volume |
| **Claude Fable 5** | `claude-fable-5` | 1M tokens | 10 $ / 50 $ | Capacité maximale, agents longs |

<!-- Prix/IDs/contextes vérifiés via WebFetch docs Anthropic (platform.claude.com/docs .../models/overview) le 2026-07. NE PAS mémoriser ces chiffres : ils bougent — re-vérifier à la source. -->

Chez les autres fournisseurs propriétaires, on trouve les familles **GPT** (OpenAI) et **Gemini** (Google) — on les cite en comparaison au module 04, sans reproduire ici des IDs/prix non vérifiés.

**Modèles open-source (téléchargeables, hébergeables chez toi).** **Llama** (Meta), **Mistral / Mixtral** (Mistral AI), **Phi** (Microsoft), **Gemma** (Google). Avantage : données qui restent chez toi, personnalisation totale, coût par requête nul une fois hébergé. Coût réel : l'**infrastructure** (GPU, maintenance) est un sujet à part entière — on l'aborde au module 12 (Ollama) pour le local.

> Pour débuter : commence par une **API propriétaire** (Claude). L'hébergement open-source vient plus tard, quand les concepts sont acquis.

### 2.6 Quand utiliser un LLM (arbre de décision)

```text
Mon problème…
│
├─ est-il déterministe / calculable exactement (somme, tri, règle métier) ?
│     → OUI : PAS d'IA. Écris du code. (ex. budget TribuZen)
│
├─ demande-t-il de comprendre / générer du langage naturel ?
│     → NON : probablement pas un LLM.
│     → OUI ↓
│
├─ ai-je besoin de faits privés / récents / volumineux ?
│     → OUI : LLM + contexte fourni (RAG, outils) — pas le LLM seul.
│     → NON : LLM direct.
│
└─ quel modèle ? critique + précision haute → Opus 4.8 / Fable 5
                   équilibre → Sonnet 5
                   volume + latence faible + coût → Haiku 4.5
```

---

## 3. Worked examples

### Exemple 1 — Trancher les trois demandes de TribuZen

On applique l'arbre de la §2.6 aux trois demandes du cas concret.

**Demande 3 — budget mensuel.** Question : *déterministe ?* → OUI, c'est une addition sur des montants saisis. **Verdict : pas d'IA.** Un `reduce` en TypeScript est plus rapide, gratuit et **toujours exact**. Confier une addition à un LLM, c'est risquer une hallucination arithmétique sur un chiffre que l'utilisateur vérifiera.

```ts
// budget.ts — la bonne réponse à la demande 3 : PAS un LLM
interface Depense { libelle: string; montant: number }

function budgetMensuel(depenses: Depense[]): number {
  return depenses.reduce((total, d) => total + d.montant, 0)
}
// Déterministe, testable, zéro coût, zéro hallucination.
```

**Demande 1 — assistant famille.** Langage naturel en entrée et en sortie → OUI, un LLM. A-t-on besoin de faits récents (sorties de *ce* week-end) ? OUI → LLM **+ contexte fourni** (on lui passe la liste des sorties, ou on branche un outil/RAG plus tard). Choix du modèle : conversationnel, latence perçue importante, volume potentiellement élevé → **Sonnet 5** (équilibre) au démarrage, **Haiku 4.5** si le coût explose.

**Demande 2 — recherche « activité calme pour un enfant de 3 ans ».** L'utilisateur ne tape pas les mots-clés exacts des fiches. Un `LIKE '%calme%'` échoue. Il faut mesurer la **proximité de sens** → **embeddings** : on transforme fiches et requête en vecteurs, on compare par distance. C'est la fondation du RAG (modules 13-15).

### Exemple 2 — Préparer l'environnement et faire un premier appel

Objectif : un projet Node/TypeScript qui parle à l'API Claude. (Le détail de l'API est au module 04 ; ici on valide juste que la tuyauterie fonctionne.)

```bash
# Vérifier les versions
node --version   # >= 20.x
pnpm --version   # >= 9.x (ou npm >= 10.x)

# Créer le projet du cours
mkdir ia-playground && cd ia-playground
pnpm init

# Dépendances de base
pnpm add @anthropic-ai/sdk dotenv
pnpm add -D typescript tsx @types/node
npx tsc --init --target ES2022 --module NodeNext --moduleResolution NodeNext --strict
```

Fichier `.env` à la racine — **jamais commité** (ajoute-le à `.gitignore`) :

```bash
# .env — placeholder. La vraie clé se génère sur la console Anthropic.
ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
```

Premier appel, avec le modèle par défaut du cours :

```ts
// src/hello.ts
import Anthropic from "@anthropic-ai/sdk"
import "dotenv/config"

const client = new Anthropic() // lit ANTHROPIC_API_KEY dans l'environnement

async function main(): Promise<void> {
  const message = await client.messages.create({
    model: "claude-opus-4-8", // modèle par défaut du cours (vérifié doc Anthropic 2026-07)
    max_tokens: 256,
    messages: [{ role: "user", content: 'Dis "Bonjour" en 5 langues.' }],
  })

  // content est un tableau de blocs ; on garde le texte
  const bloc = message.content[0]
  console.log(bloc.type === "text" ? bloc.text : bloc)
  console.log("tokens in/out:", message.usage.input_tokens, message.usage.output_tokens)
}

main().catch(console.error)
```

```bash
npx tsx src/hello.ts
```

Si tu vois une réponse et un décompte de tokens, l'environnement est prêt pour tout le cours.

---

## 4. Pièges et misconceptions

### PIÈGE #1 — « Le LLM connaît la réponse »

Faux. Il produit le texte le plus **probable**, pas le plus **vrai**. Sur un fait précis (une date, un prix, une adresse), il peut **halluciner** avec aplomb. Le correct : lui **fournir** les faits (contexte, RAG, appel d'outil) et traiter sa sortie comme une *proposition à vérifier*, jamais comme une source d'autorité.

### PIÈGE #2 — Confier un calcul exact à un LLM

Le budget de TribuZen, un total de panier, un tri : ce sont des tâches **déterministes**. Un LLM les fait *parfois* juste, ce qui est pire que *jamais* (le bug est intermittent). Le correct : code classique pour tout ce qui est calculable ; le LLM sert seulement à *comprendre la demande* ou *formuler la réponse*, pas à calculer.

### PIÈGE #3 — Confondre « token » et « mot »

Un token n'est ni un mot ni un caractère. « développeur » peut faire 3 tokens, « { » en fait 1. Conséquences concrètes : la **facturation** et la **context window** se comptent en tokens, pas en mots — un prompt français « court » peut être plus lourd qu'attendu.

### PIÈGE #4 — Croire qu'un plus gros modèle est toujours le bon choix

Fable 5 est le plus capable, mais aussi le plus **cher** (10 $/50 $) et le plus **lent**. Pour classer 10 000 messages ou répondre en temps réel, **Haiku 4.5** (1 $/5 $, le plus rapide) est souvent le meilleur choix. Le bon modèle dépend du triplet **précision requise / latence / coût**, pas d'un classement absolu.

### PIÈGE #5 — Oublier que le paysage bouge vite

Les IDs, prix et fenêtres de contexte de ce module sont **datés (juillet 2026)** et seront partiellement obsolètes dans quelques mois. Le correct : mémoriser les **concepts** (prédiction de tokens, embeddings, arbre de décision) et **re-vérifier les chiffres à la source** (doc officielle) avant toute décision d'architecture ou de budget.

### PIÈGE #6 — Committer une clé API

`ANTHROPIC_API_KEY` est un secret. Une clé poussée sur un repo public est exploitée en minutes (facturation à ta charge). Toujours `.env` + `.gitignore`, jamais de clé en dur dans le code. Le placeholder de ce cours (`sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>`) rappelle la règle.

---

## 5. Ancrage TribuZen

Ce module est la **carte des usages IA de TribuZen** — la référence qu'on décline dans tout le cours 18-ia. Trois usages, trois techniques distinctes :

| Usage TribuZen | Technique | Module où on le construit |
| --- | --- | --- |
| **Assistant famille** (« quoi faire ce week-end ? ») | LLM direct + contexte / outils | 04 (API), 06 (agents) |
| **Recherche d'activités** par le sens | Embeddings → RAG | 11 (embeddings), 13-15 (RAG) |
| **Suggestion de sorties** proactive | Agent + RAG sur la base d'activités | 06, 14-15 |
| **Budget mensuel** | *Aucune* — code déterministe | (hors IA, volontairement) |

Le choix de modèle par défaut de TribuZen suit la §2.6 : **Sonnet 5** pour l'assistant conversationnel (équilibre coût/latence), **Haiku 4.5** pour les tâches de classification à volume (trier les activités par catégorie), et on réserve **Opus 4.8 / Fable 5** aux cas agentiques complexes (planifier un week-end multi-contraintes).

Fichiers cibles dans `smaurier/tribuzen` (mis en place progressivement) :

```text
tribuzen/
  src/
    ai/
      client.ts          ← config @anthropic-ai/sdk, modèle par défaut
      assistant.ts        ← demande 1 (module 04)
    search/
      embeddings.ts       ← demande 2 (module 11)
    budget/
      budget.ts           ← PAS d'IA (Exemple 1 de ce module)
  .env                    ← ANTHROPIC_API_KEY (jamais commité)
```

---

## 6. Points clés

1. Un LLM **prédit le prochain token** — de gauche à droite, un token à la fois. C'est tout ce qu'il fait.
2. Un LLM produit le texte **plausible**, pas **vrai** : il peut halluciner. On lui *fournit* les faits, on ne s'y fie pas de mémoire.
3. Un LLM n'est ni une calculatrice ni une source à jour : ce qui est déterministe ou calculable reste du **code**.
4. **Token ≠ mot** : facturation et context window se comptent en tokens.
5. La **`temperature`** est le levier principal : `0` pour code/extraction, `0.7-1.0` pour le créatif.
6. Modèle par défaut du cours : **Claude Opus 4.8** (`claude-opus-4-8`). Choisir par le triplet précision/latence/coût, pas par « le plus gros ».
7. **Embeddings** = proximité de sens → recherche sémantique et RAG (la demande 2 de TribuZen).
8. IDs/prix/contextes sont **datés** : mémoriser les concepts, re-vérifier les chiffres à la source.

---

## 7. Seeds Anki

```
En une phrase, qu'est-ce qu'un LLM fait réellement ?|Il prédit le prochain token à partir de tout le texte qui précède, un token à la fois, de gauche à droite. Le reste (résumé, code, raisonnement apparent) émerge de cette seule tâche.
Pourquoi ne jamais confier un calcul exact (ex. un budget) à un LLM ?|Il ne calcule pas, il prédit un texte plausible : il peut se tromper de façon intermittente. Le déterministe se code (reduce, tri) — toujours exact, gratuit, testable.
Qu'est-ce qu'une hallucination et pourquoi arrive-t-elle ?|Une affirmation fausse énoncée avec assurance. Elle vient de l'objectif du modèle : produire le texte le plus probable, pas le plus vrai. Parade : fournir les faits (contexte/RAG/outils).
Token vs mot : quelle différence pratique ?|Un token est un morceau de texte défini par le tokenizer, ni mot ni caractère (fr ≈ 3 car/token). Facturation et context window se comptent en tokens, pas en mots.
Quel est le modèle par défaut du cours et son ID API ?|Claude Opus 4.8, ID claude-opus-4-8 (famille Claude 4.x, ~1M tokens de contexte). Vérifié sur la doc Anthropic, juillet 2026.
Comment choisir entre Haiku 4.5, Sonnet 5, Opus 4.8 et Fable 5 ?|Par le triplet précision/latence/coût : Haiku 4.5 = rapide/volume/pas cher, Sonnet 5 = équilibre, Opus 4.8/Fable 5 = agentique complexe (plus cher, plus lent). Pas « le plus gros gagne ».
À quoi servent les embeddings ?|À représenter un texte par un vecteur où la proximité = proximité de sens. Base de la recherche sémantique (trouver sans mot-clé exact) et du RAG.
Quels signes disent « ce n'est PAS un problème d'IA » ?|Tâche déterministe/calculable (somme, tri, règle métier), besoin de résultat exact et reproductible : écris du code, pas un prompt.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-00-prerequis-et-paysage-ia/README.md`. Audit et cartographie : classer une liste de fonctionnalités TribuZen en « LLM direct / embeddings-RAG / pas d'IA », choisir un modèle pour chacune, et vérifier IDs et prix à la source officielle. Corrigé commenté intégral, zéro gap-fill.
