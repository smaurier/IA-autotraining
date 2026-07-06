---
titre: Entraînement & fine-tuning — décider quand personnaliser un modèle
cours: 18-ia
notions: ["pré-entraînement (next-token prediction)", "SFT (supervised fine-tuning)", "RLHF et DPO", "fine-tuning vs prompting vs RAG (arbre de décision)", "LoRA (Low-Rank Adaptation)", "QLoRA et PEFT", "format JSONL (messages / role / content)", "overfitting et catastrophic forgetting", "coûts et fine-tuning managé (Bedrock Haiku)"]
outcomes:
  - sait situer pré-entraînement, SFT et RLHF/DPO dans le cycle de vie d'un LLM
  - sait décider entre prompting, RAG et fine-tuning pour un cas donné, avec les bons critères
  - sait expliquer LoRA/QLoRA (poids gelés + matrices de faible rang) et pourquoi ça rend le fine-tuning accessible
  - sait préparer un dataset de fine-tuning au format JSONL conversationnel et repérer un dataset toxique
  - sait nommer les risques (overfitting, catastrophic forgetting) et les contraintes de coût/disponibilité (Claude non fine-tunable hors Bedrock Haiku)
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention]
next: 11-tokenization-et-embeddings
libs: []
tribuzen: assistant famille TribuZen — décision fine-tune vs RAG vs prompting pour obtenir le ton "famille"
last-reviewed: 2026-07
---

# Entraînement & fine-tuning — décider quand personnaliser un modèle

> **Outcomes — tu sauras FAIRE :** situer pré-entraînement / SFT / RLHF, décider entre prompting, RAG et fine-tuning, expliquer LoRA/QLoRA, préparer un dataset JSONL et nommer les risques (overfitting, catastrophic forgetting) et les contraintes de coût.
> **Difficulté :** :star::star::star:
>
> **Portée :** module **orienté décision et concepts**, pas un tuto GPU. Tu n'entraîneras pas un modèle ici (ça se fait en Python sur GPU) — tu apprends **quand** fine-tuner, **ce que ça implique**, et **comment préparer les données**. L'entraînement d'un réseau (rétropropagation, loss) vient du module 08 ; l'architecture Transformer et l'attention du module 09. Le RAG — souvent la meilleure alternative au fine-tuning — est traité aux modules 13-14.
>
> **Faits vérifiés** via HuggingFace PEFT (LoRA), OpenAI (guide de fine-tuning) et l'annonce Anthropic/AWS (fine-tuning Claude Haiku sur Bedrock). Pas de prix GPU inventé : les coûts sont donnés en **ordres de grandeur**.

## 1. Cas concret d'abord

Réunion produit TribuZen. La cheffe de produit arrive avec une idée :

> « Notre assistant famille répond juste, mais le **ton** n'est pas le bon : trop scolaire, pas assez chaleureux. Je veux qu'il parle comme un animateur de centre de loisirs — tutoiement doux, émojis parcimonieux, phrases courtes. On **fine-tune Claude** sur 500 de nos meilleures réponses, non ? »

Tu es le dev IA. Tu dois répondre — et la bonne réponse n'est pas « oui, chef ». Trois questions te sautent aux yeux :

1. **Peut-on seulement fine-tuner Claude ?** (Spoiler : Opus et Sonnet, **non**. Voir §2.7.)
2. **Le ton, ça se règle par fine-tuning ou par prompt ?** Un system prompt bien écrit change le ton **en 10 minutes** et coûte 0 € de plus. Le fine-tuning, c'est des jours, un dataset, un GPU, et un modèle figé.
3. **Et si le vrai besoin, c'était les *connaissances* (le catalogue d'activités local), pas le ton ?** Là ce serait du **RAG**, pas du fine-tuning.

Ce module te donne la grille pour trancher ce genre de réunion **sans te faire embarquer** dans un chantier de fine-tuning à 3 semaines qu'un system prompt de 15 lignes aurait réglé. On y revient au §5.

---

## 2. Théorie complète, concise

### 2.1 Le cycle de vie d'un LLM : trois grandes phases

Un modèle de chat comme Claude n'est pas entraîné en une fois. Trois phases s'enchaînent, chacune avec un objectif distinct :

| Phase | Ce qu'elle apprend | Données | Qui le fait | Ordre de grandeur |
|-------|--------------------|---------|-------------|-------------------|
| **Pré-entraînement** | Langue, faits, code, raisonnement implicite | Des **trillions** de tokens (web, livres, code) | Labs (Anthropic, OpenAI, Meta…) | millions à centaines de millions de $ |
| **SFT** (supervised fine-tuning) | **Suivre des instructions**, format conversation | ~10K–100K paires instruction→réponse annotées | Labs + communauté | milliers à dizaines de milliers de $ |
| **RLHF / DPO** | **Préférer** les bonnes réponses (utiles, sûres) | Comparaisons humaines « A meilleur que B » | Labs | idem |

> **Analogie.** Pré-entraînement = l'école (culture générale massive, mais l'élève complète des phrases au lieu de répondre). SFT = le premier stage (apprendre à répondre à une demande). RLHF = le feedback du tuteur (apprendre *ce qui fait une bonne réponse*). Quand tu « fine-tunes », tu ajoutes une **4ᵉ couche** minuscule et spécialisée par-dessus tout ça.

### 2.2 Pré-entraînement : la prédiction du prochain token

Le pré-entraînement repose sur une tâche unique et trompeusement simple : **prédire le token suivant**.

```
Entrée : "Le développeur a écrit une fonction qui"
Cible  : "retourne"
```

À force de faire ça sur des trillions de tokens, le modèle apprend la grammaire, la sémantique, la logique. C'est ce que le module 08 t'a montré à petite échelle (loss cross-entropy, rétropropagation) et le module 09 explique **avec quelle architecture** (Transformer). Retiens juste : le pré-entraînement est **totalement hors de portée** d'un individu ou d'une PME. On ne pré-entraîne jamais soi-même — on **part d'un modèle pré-entraîné**.

### 2.3 SFT : apprendre à suivre des instructions

Après pré-entraînement, le modèle **complète du texte** mais ne **répond pas** :

```
Modèle de base :
  Entrée : "Explique les closures en JavaScript"
  Sortie : "et en TypeScript. Le sujet est vaste..."   ← il continue le texte !

Après SFT :
  Entrée : "Explique les closures en JavaScript"
  Sortie : "Une closure est une fonction qui capture..." ← il répond !
```

Le SFT, c'est apprendre le **format conversation** (système / user / assistant) à partir d'exemples annotés. **C'est exactement le mécanisme que tu réutilises quand TU fine-tunes** : tu fournis tes propres paires demande→réponse au bon format (§2.8).

### 2.4 RLHF et DPO : aligner sur les préférences humaines

Le SFT apprend **à répondre** ; il n'apprend pas **à bien répondre**. RLHF (*Reinforcement Learning from Human Feedback*) aligne le modèle sur les préférences humaines : des annotateurs classent des paires de réponses (« B est meilleure que A »), on entraîne un *reward model*, puis on optimise le LLM pour maximiser ce score.

**DPO** (*Direct Preference Optimization*, 2023) fait la même chose **sans reward model séparé** : on donne directement des triplets `(prompt, chosen, rejected)` et une loss supervisée. Plus simple, plus stable — devenu le défaut de l'industrie pour l'alignement léger.

```
RLHF : LLM → Reward Model → PPO → LLM      (3 composants, instable)
DPO  : LLM + paires (chosen/rejected) → LLM (1 composant, stable)
```

Tu ne feras quasi jamais de RLHF toi-même. En pratique, ton fine-tuning à toi = **du SFT** (parfois du DPO si tu as des préférences).

### 2.5 Le vrai arbre de décision : prompting → RAG → fine-tuning

C'est **le cœur du module**. Face à un modèle qui ne fait pas ce que tu veux, la question n'est pas « comment fine-tuner ? » mais « **faut-il** fine-tuner ? ». Ordre à respecter, du moins cher au plus cher :

```
Le modèle ne fait pas ce que je veux :
│
├─ Il lui MANQUE des connaissances (catalogue, docs internes, données fraîches) ?
│   └─→ RAG. On injecte les données en contexte. Rien à ré-entraîner.
│       (modules 13-14)
│
├─ Il ne respecte pas le FORMAT / TON / STYLE ?
│   └─→ 1. Prompting d'abord (system prompt + few-shot). Gratuit, immédiat.
│       └─ Toujours insuffisant APRÈS un vrai effort de prompt ?
│           └─→ 2. Fine-tuning (SFT sur des exemples du bon format).
│
├─ Les données changent souvent ?
│   └─→ RAG (mise à jour sans ré-entraînement — un fine-tune est un snapshot figé).
│
└─ Besoin de réduire coût/latence à grande échelle ?
    └─→ Fine-tuner un PETIT modèle pour remplacer un gros + prompt long.
```

Tableau de tranchage :

| Critère | Prompting | RAG | Fine-tuning |
|---------|-----------|-----|-------------|
| Mise en place | minutes | heures/jours | jours/semaines |
| Coût initial | ~0 | moyen | élevé |
| **Connaissances fraîches** | non | **oui** | non (snapshot figé) |
| **Format / ton / style** | bon | limité | **excellent** |
| Données nécessaires | 0 | tes documents | 100–10K+ exemples annotés |
| Latence à l'inférence | basse | moyenne (retrieval) | basse |
| Maintenance | facile | moyenne | difficile (ré-entraîner à chaque évolution) |
| Combinable | — | + prompting | + RAG + prompting |

> **Règle d'or (vérifiée dans les guides OpenAI comme Anthropic) :** commence **toujours** par le prompting, construis d'abord tes évaluations. Passe au RAG si le besoin est un manque de **connaissances**. Le fine-tuning est le **dernier recours** — réservé au format/comportement quand le prompt a vraiment échoué, ou à la réduction de coût à l'échelle.

**Piège fréquent :** on croit avoir besoin de fine-tuning (« il ne connaît pas nos activités ») alors que le vrai besoin est du **RAG** (des connaissances). Le fine-tuning apprend un **comportement**, pas des **faits** à jour.

### 2.6 LoRA et QLoRA : pourquoi le fine-tuning est devenu accessible

Fine-tuner **tous** les poids d'un modèle (« full fine-tuning ») demande d'énormes quantités de VRAM (poids + gradients + états de l'optimiseur). **LoRA** (*Low-Rank Adaptation*) contourne ça :

- On **gèle** la grande matrice de poids `W` (aucun gradient).
- On ajoute à côté **deux petites matrices** `A` (down-projection) et `B` (up-projection), de **rang faible** `r`.
- Seules `A` et `B` sont entraînées. La sortie devient `W·x + (B·A)·x × (alpha / r)`.

```
Full fine-tuning :        LoRA :
┌────────────────┐        ┌────────────────────────────┐
│ W  (4096×4096) │        │ W  (gelée, inchangée)      │
│ 16M paramètres │        │  +  A(4096×r) · B(r×4096)  │
│ TOUS entraînés │        │  ~ r×(4096+4096) params    │
└────────────────┘        └────────────────────────────┘
```

Avec `r = 8`, on n'entraîne plus qu'une **infime fraction** des paramètres. HuggingFace **PEFT** (*Parameter-Efficient Fine-Tuning*) est la librairie de référence qui implémente LoRA. Config type (vérifiée sur les docs PEFT) :

```python
# HuggingFace PEFT — configuration LoRA (exécutée en Python, sur GPU)
from peft import LoraConfig

config = LoraConfig(
    r=8,                    # rang des matrices A/B (petit = léger)
    lora_alpha=16,          # facteur d'échelle ; scaling = alpha / r
    target_modules=["q_proj", "v_proj"],  # quels layers adapter
    bias="none",
    use_rslora=True,        # rank-stabilized : scaling = alpha / sqrt(r), stable à r élevé
)
```

**QLoRA** = LoRA + **quantization 4-bit** du modèle de base gelé. Le modèle de base tient alors en mémoire réduite, et seules les matrices LoRA restent en pleine précision. Résultat : un modèle de ~7-8 milliards de paramètres devient fine-tunable sur **un seul GPU grand public** (type 16-24 Go de VRAM) au lieu d'un cluster. C'est ce qui a démocratisé le fine-tuning.

Avantage bonus de LoRA : les matrices produites sont un **adaptateur** de quelques Mo, séparé du modèle de base. On peut en charger plusieurs par-dessus le même modèle, et les **fusionner** au modèle pour zéro surcoût de latence à l'inférence.

### 2.7 Contrainte réelle : que peux-tu fine-tuner ?

Point souvent ignoré, **décisif pour TribuZen** :

- **Claude (Anthropic) n'est PAS fine-tunable via l'API publique.** Ni Opus, ni Sonnet. Le seul chemin officiel est le **SFT de Claude Haiku sur Amazon Bedrock** (région `us-west-2`) — un service managé, pas ton `client.messages.create` habituel.
- **OpenAI** propose du fine-tuning managé (SFT/DPO) sur certains de ses modèles via son API.
- **Modèles ouverts** (Llama, Mistral, Qwen, Gemma…) : tu fine-tunes **toi-même** (LoRA/QLoRA) et tu héberges le résultat, par ex. via Ollama (module 12).

> **Conséquence directe :** si ton assistant TribuZen tourne sur **Claude Opus/Sonnet**, l'option « fine-tuner notre modèle » **n'existe pas** — il faudrait changer de modèle (Haiku sur Bedrock, ou un modèle ouvert auto-hébergé). Ça, à soi seul, tue souvent l'idée de fine-tuning en réunion.

### 2.8 Données : le format JSONL conversationnel

Un fine-tuning managé (OpenAI, Bedrock) attend un fichier **JSONL** : une ligne = un exemple = un objet JSON. Format conversationnel standard (`messages` / `role` / `content`) :

```jsonl
{"messages":[{"role":"system","content":"Assistant famille chaleureux."},{"role":"user","content":"Idée d'activité pluie samedi ?"},{"role":"assistant","content":"Oh, un samedi pluvieux, c'est parfait pour un atelier crêpes en famille ! Sinon, la médiathèque du quartier a un coin lecture cosy."}]}
{"messages":[{"role":"system","content":"Assistant famille chaleureux."},{"role":"user","content":"Que faire avec un ado boudeur ?"},{"role":"assistant","content":"Classique ! Propose-lui de choisir LUI l'activité — un escape game ou une sortie photo urbaine, ça marche souvent mieux qu'une rando imposée."}]}
```

Ce que le modèle apprend ici, c'est le **ton et le format** des réponses `assistant`. Règles de qualité d'un dataset :

| Règle | Pourquoi |
|-------|----------|
| Diversité des demandes | Éviter l'overfitting sur un seul style de question |
| System prompt **cohérent** partout | Le modèle apprend un persona stable |
| **Zéro PII** (emails, téléphones, noms d'enfants réels) | RGPD + sécurité — les données de familles sont sensibles |
| Réponses exemplaires (vraiment le ton visé) | Le modèle imite ce qu'on lui montre, défauts inclus |
| Équilibre des catégories | Pas 90 % de « quoi faire quand il pleut » |
| Split train / validation | Mesurer la généralisation, pas la mémorisation |
| Minimum ~50-100 exemples utiles | En dessous, le prompting/few-shot fait aussi bien |

> **Garbage in, garbage out.** Un fine-tune ne « comprend » pas tes réponses : il **imite leur distribution**. 20 exemples au ton bancal produisent un modèle au ton bancal, avec assurance.

### 2.9 Les risques : overfitting et catastrophic forgetting

Deux dangers propres au fine-tuning :

- **Overfitting** : trop d'epochs ou un dataset trop petit/répétitif → le modèle **récite** ses exemples au lieu de généraliser. Il répond génialement aux 50 questions du dataset et à côté de la plaque sur une 51ᵉ. Défense : dataset varié, peu d'epochs (souvent 1-3), et un **set de validation** pour arrêter au bon moment.
- **Catastrophic forgetting** (oubli catastrophique) : en s'adaptant à ta tâche, le modèle **écrase** des compétences acquises au pré-entraînement. Tu fine-tunes le ton « famille » et il devient soudain mauvais en dates ou en code. LoRA **atténue** ce risque (les poids de base sont gelés, on ne touche qu'un petit adaptateur) — c'est un argument de plus en sa faveur.

Autres coûts cachés : chaque évolution du besoin = **ré-entraîner** (un fine-tune est un snapshot figé), il faut **évaluer** sérieusement (module 16), et **héberger/servir** le modèle si tu as pris un modèle ouvert.

---

## 3. Worked examples

### Exemple 1 — Trancher la réunion TribuZen (le cas du §1)

**Demande :** « fine-tuner Claude pour un ton plus chaleureux ». Déroulé du raisonnement :

1. **Faisabilité technique.** L'assistant TribuZen tourne sur `claude-opus-4-8`. Or Opus **n'est pas fine-tunable** (§2.7). L'idée telle quelle est **impossible** sans changer de modèle. → On ne fine-tune pas Opus.
2. **Est-ce le bon outil ?** Le besoin est le **ton** (format/style), pas des connaissances. L'arbre (§2.5) dit : **prompting d'abord**. Un system prompt de 15 lignes (« tutoiement doux, phrases courtes, un émoji max, ton animateur de centre de loisirs ») + 3-4 exemples few-shot règle 90 % du problème **aujourd'hui**, à coût nul.
3. **Décision.** On teste d'abord un system prompt renforcé + few-shot, mesuré sur 20 réponses. Si — **et seulement si** — après un vrai effort de prompt le ton reste insuffisant à l'échelle, alors on évalue un **SFT de Claude Haiku sur Bedrock** (ou un modèle ouvert) avec un dataset de ~200 réponses exemplaires. Le fine-tuning devient un **projet daté**, pas une case à cocher en réunion.

**Livrable de la réunion :** « Pas de fine-tuning cette semaine. Je livre demain un system prompt + few-shot sur le ton, mesuré. On rouvre la question fine-tuning seulement si le prompt plafonne, et il faudra alors basculer sur Haiku/Bedrock ou un modèle ouvert. »

### Exemple 2 — Préparer un mini-dataset de fine-tuning (si on y allait)

Supposons la décision prise : on veut un dataset JSONL propre à partir de vraies conversations. Transformation d'exemples bruts en JSONL conversationnel, avec filtrage qualité :

```ts
// prepare-dataset.ts — à exécuter avec: npx tsx prepare-dataset.ts
import { readFile, writeFile } from 'node:fs/promises';

interface RawExchange {
  question: string;
  reponse: string;
}

const SYSTEM = 'Assistant famille TribuZen. Ton chaleureux, tutoiement doux, phrases courtes, un émoji max.';

// Détecte une PII grossière — on REJETTE, on ne fine-tune jamais sur des données perso
function hasPII(text: string): boolean {
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const tel = /\b0\d([ .-]?\d\d){4}\b/;         // numéro FR
  return email.test(text) || tel.test(text);
}

async function build(inputPath: string): Promise<void> {
  const raw: RawExchange[] = JSON.parse(await readFile(inputPath, 'utf-8'));

  // 1. Filtrage qualité
  const clean = raw.filter((x) => {
    if (x.reponse.length < 40) return false;             // trop court = pas exemplaire
    if (hasPII(x.question) || hasPII(x.reponse)) return false; // RGPD
    return true;
  });

  // 2. Conversion au format conversationnel JSONL
  const lines = clean.map((x) =>
    JSON.stringify({
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: x.question },
        { role: 'assistant', content: x.reponse },
      ],
    }),
  );

  // 3. Split 90/10 train / validation (mesurer la généralisation)
  const cut = Math.floor(lines.length * 0.9);
  await writeFile('train.jsonl', lines.slice(0, cut).join('\n'));
  await writeFile('val.jsonl', lines.slice(cut).join('\n'));

  console.log(`Brut ${raw.length} → propre ${clean.length} (train ${cut}, val ${lines.length - cut})`);
}

build('./conversations-brutes.json');
```

Points clés du corrigé : un **system prompt identique** sur toutes les lignes (persona stable), un filtre **PII** strict (données de familles = sensibles), un seuil de longueur pour écarter les réponses non exemplaires, et un **split validation** pour détecter l'overfitting. Ce script produit les fichiers ; l'entraînement, lui, se ferait en Python/GPU ou via le service managé.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — « On va fine-tuner pour lui apprendre nos activités »

Le fine-tuning apprend un **comportement/style**, pas des **faits** à jour. Pour injecter des connaissances (catalogue, docs), c'est du **RAG** (modules 13-14). Fine-tuner des faits, c'est cher, figé, et ça hallucine dès que les données changent.

### PIÈGE #2 — Sauter le prompting

Fine-tuner avant d'avoir sérieusement travaillé le system prompt + few-shot, c'est dépenser des jours pour un résultat qu'un prompt de 20 lignes atteint en 20 minutes. **Prompting → RAG → fine-tuning**, dans cet ordre, toujours.

### PIÈGE #3 — Croire qu'on peut fine-tuner Claude Opus/Sonnet

Non. L'API Anthropic **n'expose pas** de fine-tuning ; seul **Claude Haiku** est fine-tunable, et **uniquement via Amazon Bedrock**. Si ton produit est sur Opus, « fine-tuner notre Claude » est un non-choix technique tant qu'on ne change pas de modèle.

### PIÈGE #4 — « Plus d'epochs = meilleur modèle »

Faux. Trop d'epochs = **overfitting** : le modèle récite le dataset et généralise mal. On surveille la loss de **validation**, pas de train, et on s'arrête quand elle remonte (souvent 1-3 epochs suffisent).

### PIÈGE #5 — Confondre LoRA et quantization

LoRA = entraîner de **petites matrices** de faible rang à côté des poids gelés. La **quantization** = stocker les poids en moins de bits (4-bit). **QLoRA** = les deux combinés. Ce sont des idées orthogonales : LoRA réduit les paramètres *entraînés*, la quantization réduit la *mémoire* du modèle de base.

### PIÈGE #6 — Un Modelfile Ollama n'est pas un fine-tuning

Créer un modèle Ollama avec un `SYSTEM` figé (module 12) **personnalise le comportement sans ré-entraîner** : c'est du prompting persistant, pas du fine-tuning. Aucun poids n'est modifié. Utile, mais à ne pas confondre avec un vrai SFT.

### PIÈGE #7 — Fine-tuner sur un petit dataset toxique

« On a 30 conversations, ça suffira. » Non : sous ~50-100 exemples variés, le few-shot fait aussi bien, et un petit dataset **biaisé/répétitif** produit un modèle biaisé **avec assurance** (garbage in, garbage out). La qualité et la diversité priment sur le volume.

---

## 5. Ancrage TribuZen

**La question du §1 est la vraie décision d'architecture IA de TribuZen** : le ton « famille » de l'assistant relève-t-il du fine-tuning ?

Réponse produit, justifiée par ce module :

1. **Ton chaleureux → prompting.** System prompt persona + few-shot dans l'endpoint `/api/assistant` (vu au module 04). Zéro coût d'entraînement, itérable en continu.
2. **Connaissances (catalogue d'activités local, agenda de la famille) → RAG.** C'est le fil rouge des modules 13-15 : embeddings réels + retrieval, jamais du fine-tuning. Les activités changent → RAG les met à jour sans ré-entraîner.
3. **Fine-tuning → parqué.** Réservé à un futur besoin d'échelle (réduire le coût en migrant vers un Haiku fine-tuné sur Bedrock, ou un modèle ouvert auto-hébergé via Ollama) — et seulement après que prompting + RAG aient montré leurs limites, mesures à l'appui.

Traçabilité de la décision dans `smaurier/tribuzen` :

```
tribuzen/
  docs/
    adr/
      0007-pas-de-fine-tuning-assistant.md   ← Architecture Decision Record : pourquoi prompting+RAG > fine-tuning
  src/
    server/
      assistant/
        persona.prompt.ts                     ← system prompt "ton famille" (le vrai levier, module 04)
  ml/
    finetuning/                               ← existe SEULEMENT si l'échelle l'exige un jour
      prepare-dataset.ts                      ← Exemple 2 (JSONL + filtre PII)
      train.jsonl / val.jsonl                 ← généré, jamais committé (données familles)
```

Le livrable concret de ce cours n'est pas un modèle entraîné : c'est **une décision documentée** (ADR) + un **script de préparation de dataset** prêt si le besoin arrive. C'est exactement le travail d'un dev senior : dire non au fine-tuning quand un prompt suffit.

---

## 6. Points clés

1. Cycle de vie d'un LLM : **pré-entraînement** (langue/faits, hors de portée), **SFT** (suivre des instructions), **RLHF/DPO** (aligner sur les préférences). Ton fine-tuning à toi = surtout du **SFT**.
2. Ordre de décision **prompting → RAG → fine-tuning**, du moins cher au plus cher. Le fine-tuning est le **dernier recours**.
3. **RAG pour les connaissances/faits, fine-tuning pour le format/comportement.** Les confondre est le piège n°1.
4. **LoRA** : poids de base gelés + petites matrices `A`/`B` de rang `r`, sortie `W·x + (B·A)·x × alpha/r`. On n'entraîne qu'une fraction des paramètres (lib **PEFT**).
5. **QLoRA** = LoRA + quantization 4-bit → fine-tuning d'un modèle ~7-8B sur un seul GPU grand public. LoRA ≠ quantization.
6. **Claude n'est pas fine-tunable via l'API** ; seul **Haiku** l'est, **via Bedrock**. OpenAI propose du fine-tuning managé ; les modèles ouverts se fine-tunent soi-même.
7. Données : **JSONL** conversationnel (`messages`/`role`/`content`), system prompt cohérent, **zéro PII**, split train/validation, ~50-100+ exemples variés minimum.
8. Risques : **overfitting** (récitation → peu d'epochs, set de validation) et **catastrophic forgetting** (oubli de compétences → LoRA l'atténue). Un fine-tune est un **snapshot figé** à ré-entraîner à chaque évolution.
9. Un **Modelfile Ollama** (SYSTEM figé) n'est **pas** un fine-tuning : aucun poids modifié.
10. Pour TribuZen : ton = **prompting**, connaissances = **RAG**, fine-tuning **parqué** (documenté en ADR).

---

## 7. Seeds Anki

```
Dans quel ordre envisager prompting, RAG et fine-tuning face à un modèle qui ne convient pas ?|Prompting d'abord (gratuit, immédiat), puis RAG si le besoin est un manque de connaissances, puis fine-tuning en dernier recours pour le format/comportement quand le prompt a vraiment échoué.
RAG ou fine-tuning pour donner à un modèle des connaissances internes à jour ?|RAG : on injecte les données en contexte, mises à jour sans ré-entraîner. Le fine-tuning apprend un comportement/style, pas des faits, et produit un snapshot figé qui hallucine dès que les données changent.
Comment fonctionne LoRA ?|On gèle la matrice de poids W et on entraîne deux petites matrices de faible rang A et B ; la sortie devient W·x + (B·A)·x × (alpha/r). Seules A et B sont entraînées, donc une infime fraction des paramètres. Librairie de référence : PEFT.
Différence entre LoRA et QLoRA ?|LoRA entraîne de petites matrices de faible rang à côté des poids gelés. QLoRA = LoRA + quantization 4-bit du modèle de base, ce qui permet de fine-tuner un modèle ~7-8B sur un seul GPU grand public. LoRA réduit les paramètres entraînés, la quantization réduit la mémoire.
Peut-on fine-tuner Claude Opus ou Sonnet ?|Non. L'API Anthropic n'expose pas de fine-tuning ; seul Claude Haiku est fine-tunable, uniquement via Amazon Bedrock (SFT). Opus/Sonnet ne sont pas fine-tunables — il faudrait changer de modèle (Haiku/Bedrock ou modèle ouvert).
Quel format de données pour un fine-tuning managé, et quelle règle de sécurité ?|JSONL conversationnel : une ligne = un objet {"messages":[{role, content}, ...]} avec un system prompt cohérent. Règle : zéro PII (RGPD), diversité des exemples, split train/validation, ~50-100+ exemples minimum.
Qu'est-ce que l'overfitting et le catastrophic forgetting en fine-tuning ?|Overfitting : le modèle récite le dataset et généralise mal (trop d'epochs / dataset trop petit) — défense : peu d'epochs + set de validation. Catastrophic forgetting : en s'adaptant, le modèle écrase des compétences pré-entraînées — LoRA l'atténue car les poids de base restent gelés.
Un Modelfile Ollama avec un SYSTEM figé, est-ce du fine-tuning ?|Non. C'est du prompting persistant : aucun poids n'est modifié. C'est une personnalisation de comportement sans ré-entraînement, à ne pas confondre avec un vrai SFT.
Pour le ton "famille" de l'assistant TribuZen, faut-il fine-tuner ?|Non d'abord : le ton est un problème de format/style → system prompt persona + few-shot (gratuit, immédiat). Les connaissances (catalogue) → RAG. Fine-tuning parqué, seulement si l'échelle l'exige et après échec mesuré du prompt.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-10-entrainement-et-fine-tuning/README.md`. Préparer un vrai dataset JSONL de fine-tuning (avec filtre PII) **et** rédiger la décision fine-tune vs RAG vs prompting pour un cas TribuZen — grille de critères, validation coach, variante J+30. Aucun harnais simulé : un fichier JSONL réel + un ADR.
