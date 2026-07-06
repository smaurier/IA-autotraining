---
titre: Prompting avancé — thinking, XML, décomposition et contexte long
cours: 18-ia
notions: [chain-of-thought structuré, extended et adaptive thinking, décomposition de tâche, prompt chaining, balises XML Anthropic, structured outputs, system prompt et rôle, prefill et sa dépréciation, gestion du contexte long]
outcomes:
  - sait structurer un prompt complexe avec des balises XML (instructions, contexte, documents)
  - sait forcer un raisonnement explicite via chain-of-thought structuré et piloter le thinking natif de Claude
  - sait décomposer une tâche en prompt chaining et appliquer le pattern de self-correction
  - sait obtenir une sortie structurée fiable (Structured Outputs) et connaît la dépréciation du prefill sur Claude 4.6+
  - sait organiser un prompt à contexte long (données en tête, ancrage par citations)
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental]
next: 03-assistants-code
libs: []
tribuzen: assistant IA de TribuZen — décomposition des suggestions de sorties famille et extraction structurée fiable
last-reviewed: 2026-07
---

# Prompting avancé — thinking, XML, décomposition et contexte long

> **Outcomes — tu sauras FAIRE :** structurer un prompt complexe en balises XML, piloter le raisonnement (chain-of-thought + thinking natif), décomposer une tâche en chaîne, obtenir une sortie structurée fiable, et organiser un prompt à contexte long.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module suppose acquis le module 01 (zero/few-shot, rôles system/user/assistant, chain-of-thought « pense étape par étape », demande de JSON). On y va plus loin : structuration industrielle du prompt, contrôle du raisonnement au niveau API, décomposition, fiabilité de la sortie. Le **tool use** (fonctions appelables) et les **agents** sont les modules 04-06 ; ce module reste sur le prompt lui-même.

## 1. Cas concret d'abord

L'assistant IA de TribuZen doit, à partir de la fiche d'une famille et d'une liste d'activités locales, **proposer trois sorties du week-end** avec pour chacune un titre, une tranche d'âge, un budget et une justification. Un collègue a écrit ce prompt « tout-en-un » :

```typescript
// suggestion.ts — version naïve (un seul méga-prompt)
import Anthropic from '@anthropic-ai/sdk'
const client = new Anthropic()

const famille = 'Parents + 2 enfants (4 et 9 ans), budget serré, aiment le plein air'
const activites = '... 40 activités collées ici, 6000 tokens ...'

const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 1024,
  messages: [{
    role: 'user',
    content: `Propose 3 sorties pour cette famille : ${famille}.
Voici les activités : ${activites}.
Réponds en JSON avec titre, age, budget et pourquoi.`,
  }],
})
```

**Ce qui casse en production :**
1. **Instructions noyées.** La consigne, la fiche famille et 6000 tokens d'activités sont dans un seul bloc de texte : le modèle confond parfois données et instructions, et la question placée *avant* les données longues dégrade la qualité.
2. **Raisonnement invisible.** Le modèle choisit trois sorties « d'un coup », sans étape de filtrage âge/budget. Impossible d'inspecter *pourquoi* il a écarté une activité.
3. **JSON fragile.** « Réponds en JSON » sans schéma ni validation : un jour tu reçois un paragraphe d'intro avant l'accolade, et `JSON.parse` explose.

Ce module donne les quatre leviers pour corriger ça : **balises XML** (séparer instructions/données), **thinking structuré** (rendre le raisonnement explicite), **décomposition** (une étape = une responsabilité), et **structured outputs** (JSON garanti).

---

## 2. Théorie complète, concise

### 2.1 System prompt et rôle — cadrer le comportement

Le paramètre `system` définit *qui* est le modèle et *quelles règles* il suit, séparément de la requête `user`. Même une seule phrase de rôle oriente le ton et la rigueur (source : docs Anthropic, « Give Claude a role »).

```typescript
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 1024,
  system: "Tu es le conseiller sorties de TribuZen. Tu ne proposes que des activités présentes dans les données fournies, jamais inventées.",
  messages: [{ role: 'user', content: '...' }],
})
```

Règle : les **instructions durables** (rôle, garde-fous, format) vont dans `system` ; la **tâche du moment** va dans `user`. Un garde-fou dans `system` (« ne rien inventer ») est plus stable que la même phrase perdue dans un long message user.

### 2.2 Balises XML — la structure recommandée par Anthropic

Les modèles Claude sont entraînés à repérer des balises de type XML. Elles lèvent l'ambiguïté quand un prompt mélange instructions, contexte, exemples et données variables. Bonnes pratiques officielles :

- une balise **par type de contenu** : `<instructions>`, `<context>`, `<input>`, `<document>` ;
- des noms de balises **cohérents et descriptifs** d'un prompt à l'autre ;
- **imbriquer** quand il y a une hiérarchie naturelle (`<documents>` contenant plusieurs `<document index="n">`) ;
- envelopper les exemples few-shot dans `<example>` (plusieurs dans `<examples>`) pour que le modèle les distingue des instructions.

```typescript
const prompt = `<instructions>
Propose 3 sorties adaptées à la famille décrite. N'utilise que les activités listées.
</instructions>

<famille>
${famille}
</famille>

<activites>
${activites}
</activites>`
```

> Les balises ne sont **pas** un vrai parseur : le modèle ne « valide » pas le XML, il l'utilise comme repère de structure. Choisis des noms parlants ; il n'y a pas de liste imposée (`<famille>` est aussi valide que `<context>`).

### 2.3 Chain-of-thought structuré — rendre le raisonnement explicite

Au module 01 tu as vu « pense étape par étape ». La version robuste **sépare le raisonnement de la réponse finale** via des balises, pour pouvoir afficher ou jeter le raisonnement sans casser le parsing.

```typescript
const prompt = `<instructions>
Choisis la meilleure sortie pour la famille.
Raisonne d'abord dans <reflexion> (filtre par âge, puis par budget), puis donne
UNIQUEMENT le titre retenu dans <reponse>.
</instructions>

<famille>${famille}</famille>
<activites>${activites}</activites>`
```

Le modèle répond avec un bloc `<reflexion>...</reflexion>` puis `<reponse>...</reponse>` : tu extrais `<reponse>` pour l'app, et tu peux logger `<reflexion>` pour le debug. Anthropic recommande aussi d'ajouter une **auto-vérification** en fin de consigne (« avant de conclure, vérifie que la sortie respecte le budget »), qui rattrape des erreurs de façon fiable.

> **Nuance de vocabulaire (Claude 4.5+) :** quand le thinking natif est désactivé, le modèle est sensible au mot « think/pense ». Si le résultat part en réflexion trop longue, remplace « pense » par « évalue », « raisonne sur » ou « considère ».

### 2.4 Thinking natif — extended vs adaptive (niveau API)

Au-delà du CoT « simulé » par le prompt, Claude sait produire un **bloc de raisonnement natif** avant sa réponse. La configuration a changé et c'est un point d'examen :

- **Modèles actuels** (Claude Opus 4.6/4.7/4.8, Sonnet 4.6, Fable 5, Mythos 5) → **adaptive thinking** : `thinking: { type: 'adaptive' }`, et on règle la profondeur avec `output_config.effort` (`"low"` / `"high"`...). Le modèle décide *quand* et *combien* réfléchir selon l'effort et la complexité.
- **Anciens modèles** → **extended thinking** avec `thinking: { type: 'enabled', budget_tokens: N }`.

```typescript
// Modèle actuel : adaptive thinking + effort (source : docs Anthropic)
const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 16000,
  thinking: { type: 'adaptive' },
  output_config: { effort: 'high' },
  messages: [{ role: 'user', content: probleme }],
})
```

> **Piège de version :** `budget_tokens` est **déprécié**. Sur Claude Opus 4.7 et plus récents, ainsi que Fable 5 / Mythos 5, passer `budget_tokens` renvoie une **erreur 400**. Pour plafonner le coût, baisse `effort` ou utilise `max_tokens` comme limite dure. (Vérifié sur docs.anthropic.com — « Leverage thinking ».)

CoT par prompt (§2.3) et thinking natif se complètent : le thinking natif est meilleur sur les problèmes multi-étapes ; le CoT balisé reste utile quand le thinking est off, ou pour montrer un motif de raisonnement dans des exemples few-shot (`<thinking>` dans l'exemple).

### 2.5 Décomposition de tâche et prompt chaining

Une tâche complexe fiabilisée = **plusieurs appels API enchaînés**, où la sortie de l'un alimente le suivant. Chaque étape a une seule responsabilité, donc moins d'erreurs et un debug granulaire.

```typescript
// Chaîne : filtrer → classer → rédiger (3 appels)
async function call(system: string, user: string): Promise<string> {
  const r = await client.messages.create({
    model: 'claude-opus-4-8', max_tokens: 2048, temperature: 0, system,
    messages: [{ role: 'user', content: user }],
  })
  return r.content[0].type === 'text' ? r.content[0].text : ''
}

const eligibles = await call(
  "Tu filtres des activités par contrainte famille.",
  `<activites>${activites}</activites>\nRends la liste des activités compatibles âge 4-9 et petit budget.`,
)
const classees = await call(
  "Tu classes des activités par pertinence pour une famille.",
  `<famille>${famille}</famille>\n<activites>${eligibles}</activites>\nClasse les 3 meilleures.`,
)
```

Le pattern le plus courant, recommandé par Anthropic, est la **self-correction** : générer un brouillon → faire relire par le modèle selon des critères → faire corriger. Comme chaque étape est un appel séparé, tu peux logger, évaluer ou brancher à chaque point.

> Depuis que Claude gère beaucoup de raisonnement multi-étapes en interne (adaptive thinking, orchestration), le chaining explicite se justifie surtout quand tu veux **inspecter les sorties intermédiaires** ou **imposer une structure de pipeline** précise.

### 2.6 Structured outputs — JSON fiable

« Réponds en JSON » ne garantit rien. Deux moyens fiables aujourd'hui :

1. **Structured Outputs** — fonctionnalité dédiée qui contraint la réponse à suivre un **schéma** donné. C'est la voie recommandée par Anthropic pour forcer un format.
2. **Tool use avec un champ `enum`** — idéal pour la **classification** (les labels valides sont dans l'enum de l'outil).

En pratique, commence par **demander explicitement** le schéma et **valider** côté code (Zod) avec un retry : les modèles récents respectent des schémas complexes quand on les décrit clairement.

```typescript
import { z } from 'zod' // pnpm add zod

const SortieSchema = z.object({
  titre: z.string(),
  ageMin: z.number(), ageMax: z.number(),
  budgetEuros: z.number(),
  pourquoi: z.string(),
})
const ReponseSchema = z.array(SortieSchema).length(3)

function extraireJson(texte: string): unknown {
  // Récupère le 1er tableau/objet JSON, robuste à un éventuel préambule
  const debut = texte.indexOf('[')
  const fin = texte.lastIndexOf(']')
  if (debut === -1 || fin === -1) throw new Error('Aucun JSON dans la réponse')
  return JSON.parse(texte.slice(debut, fin + 1))
}

// usage : ReponseSchema.parse(extraireJson(texte)) — lève si non conforme -> retry
```

### 2.7 Prefill — technique historique, dépréciée sur Claude 4.6+

Le **prefill** consistait à commencer soi-même le tour `assistant` pour forcer un format — typiquement une accolade ouvrante pour garantir du JSON, ou sauter un préambule.

```typescript
// ⚠️ Motif HISTORIQUE — ne fonctionne PLUS sur les modèles Claude 4.6+
messages: [
  { role: 'user', content: prompt },
  { role: 'assistant', content: '{' }, // prefill : "commence par une accolade"
]
```

> **Changement majeur (à connaître) :** depuis les modèles **Claude 4.6**, un message `assistant` prérempli sur **le dernier tour** n'est **plus supporté** → la requête renvoie une **erreur 400**. Les modèles antérieurs le supportent encore ; ajouter un message assistant *ailleurs* que sur le dernier tour reste possible.
>
> **Migration :** pour forcer un format → **Structured Outputs** (§2.6) ; pour supprimer un préambule → instruction system (« Réponds directement, sans phrase d'introduction ») ou sortie dans une balise XML ; pour du prefill de continuation → déplacer le texte dans le message `user`. (Source : docs Anthropic, « Migrating away from prefilled responses ».)

### 2.8 Gestion du contexte long

Avec de gros documents (20k+ tokens — nos 40 activités, des historiques famille), l'ordre compte. Recommandations officielles :

- **Données longues en tête**, requête/instructions/exemples **à la fin**. Les tests Anthropic montrent jusqu'à **+30 %** de qualité quand la question est placée *après* les données, sur des entrées multi-documents complexes.
- **Envelopper chaque document** dans `<document>` avec des sous-balises `<source>` et `<document_content>` (et un `index`).
- **Ancrer par citations** : demander au modèle d'**extraire d'abord les passages pertinents** dans `<quotes>`, puis de répondre à partir de ces citations. Ça coupe le bruit du reste du document.

```typescript
const prompt = `<documents>
  <document index="1">
    <source>activites_lyon.md</source>
    <document_content>{{ACTIVITES}}</document_content>
  </document>
</documents>

D'abord, place dans <quotes> les activités compatibles avec la famille ci-dessous.
Ensuite, propose 3 sorties dans <reponse>.

<famille>${famille}</famille>`
```

---

## 3. Worked examples

### Exemple 1 — Refondre le méga-prompt TribuZen (XML + thinking + structured output)

On reprend le cas concret (§1) et on applique les leviers.

```typescript
// suggestion.ts — version industrialisée
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const client = new Anthropic()

const SortieSchema = z.object({
  titre: z.string(),
  ageMin: z.number(), ageMax: z.number(),
  budgetEuros: z.number(),
  pourquoi: z.string(),
})
const ReponseSchema = z.array(SortieSchema).length(3)
type Sortie = z.infer<typeof SortieSchema>

async function suggererSorties(famille: string, activites: string): Promise<Sortie[]> {
  // 1) system : rôle + garde-fou durable
  const system =
    "Tu es le conseiller sorties de TribuZen. Tu ne proposes QUE des activités présentes " +
    "dans <activites>, jamais inventées. Tu respectes strictement l'âge et le budget."

  // 2) données longues EN TÊTE, instructions + question À LA FIN (contexte long)
  //    3) balises XML pour séparer données et consignes
  //    4) chain-of-thought balisé : <reflexion> puis <reponse> JSON
  const user = `<activites>
${activites}
</activites>

<famille>
${famille}
</famille>

<instructions>
Raisonne d'abord dans <reflexion> : élimine les activités hors tranche d'âge,
puis celles hors budget, puis classe le reste par intérêt famille.
Ensuite, dans <reponse>, donne EXACTEMENT un tableau JSON de 3 objets :
{ "titre", "ageMin", "ageMax", "budgetEuros", "pourquoi" }.
Avant de conclure, vérifie que chaque budgetEuros tient dans le budget famille.
</instructions>`

  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 4096,
    temperature: 0,
    thinking: { type: 'adaptive' }, // laisse Claude calibrer son raisonnement
    output_config: { effort: 'high' },
    system,
    messages: [{ role: 'user', content: user }],
  })

  const texte = res.content.find(b => b.type === 'text')?.type === 'text'
    ? (res.content.find(b => b.type === 'text') as { text: string }).text
    : ''

  // Extraire le contenu de <reponse> puis le JSON qu'il contient
  const bloc = texte.match(/<reponse>([\s\S]*?)<\/reponse>/)?.[1] ?? texte
  const debut = bloc.indexOf('[')
  const fin = bloc.lastIndexOf(']')
  const json = JSON.parse(bloc.slice(debut, fin + 1))

  return ReponseSchema.parse(json) // validation stricte -> lève si non conforme
}
```

**Ce que chaque levier corrige :**
- `system` porte le garde-fou « ne rien inventer » → plus stable qu'enfoui dans le user.
- `<activites>` en tête + `<instructions>` en fin → gain de qualité sur le contexte long.
- `<reflexion>`/`<reponse>` → raisonnement inspectable, parsing propre du JSON.
- `ReponseSchema.parse` → si le modèle dévie du schéma, on le sait tout de suite (retry possible).

### Exemple 2 — Contexte long ancré par citations

Un parent demande « quelque chose de calme en intérieur ». On veut que le modèle **cite d'abord** les activités correspondantes avant de trancher.

```typescript
const prompt = `<documents>
  <document index="1">
    <source>catalogue_activites.md</source>
    <document_content>
${catalogueLong}   // 40 activités, ~6000 tokens, EN TÊTE
    </document_content>
  </document>
</documents>

<instructions>
1. Dans <quotes>, recopie mot pour mot les activités « intérieur » et « calme ».
2. Dans <reponse>, propose la meilleure pour un enfant de 4 ans, en une phrase.
</instructions>`

const res = await client.messages.create({
  model: 'claude-opus-4-8',
  max_tokens: 1024,
  temperature: 0,
  messages: [{ role: 'user', content: prompt }],
})
```

Le bloc `<quotes>` force le modèle à **s'appuyer sur le texte réel** plutôt qu'à halluciner une activité plausible — technique clé pour tout ce qui ressemble à du RAG (modules 13-15).

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Prefiller le dernier tour assistant sur Claude 4.6+

```typescript
// ❌ Sur Claude 4.6 / Opus 4.8 / Fable 5 / Mythos 5 → HTTP 400
messages: [
  { role: 'user', content: prompt },
  { role: 'assistant', content: '{' },
]
// ✅ Forcer le format via Structured Outputs, ou instruction + validation Zod
```

Le prefill était l'astuce n°1 pour forcer du JSON. Elle est **dépréciée** : sur les modèles récents un message assistant prérempli en dernière position renvoie une erreur 400. Migre vers Structured Outputs (ou demande explicite + retry).

### PIÈGE #2 — `budget_tokens` sur un modèle récent

```typescript
// ❌ Opus 4.7+, Fable 5, Mythos 5 → HTTP 400
thinking: { type: 'enabled', budget_tokens: 10000 }
// ✅ Modèles actuels
thinking: { type: 'adaptive' }, output_config: { effort: 'high' }
```

`budget_tokens` appartient à l'ancien *extended thinking*. Pour plafonner le coût sur les modèles actuels : baisser `effort` ou fixer `max_tokens`.

### PIÈGE #3 — Croire que les balises XML sont validées

Le modèle n'exécute pas de parseur XML : une balise mal fermée ne « plante » pas, elle brouille juste le repère. Les balises aident la *lecture* du prompt ; c'est ton code (regex/parse) qui doit extraire proprement le contenu. Choisis des noms cohérents, ferme-les correctement, mais ne compte pas sur une validation côté modèle.

### PIÈGE #4 — Question avant les données longues

Placer « Propose 3 sorties » **avant** 6000 tokens d'activités dégrade la qualité. Ordre correct : **données longues en tête, question à la fin** (jusqu'à +30 % en multi-documents). C'est contre-intuitif quand on écrit « comme on parle ».

### PIÈGE #5 — « Réponds en JSON » sans schéma ni validation

Sans schéma, le modèle peut ajouter un préambule (« Voici les sorties : ») avant l'accolade, ou changer une clé. `JSON.parse` casse en prod. Toujours : décrire le schéma **et** valider (Zod) **et** prévoir un retry, ou utiliser Structured Outputs.

### PIÈGE #6 — Sur-solliciter le mot « pense »

Quand le thinking natif est off, Claude 4.5+ est sensible à « think/pense » et peut sur-raisonner. Pour une tâche simple, écris « évalue » / « considère » plutôt que « pense longuement à ».

---

## 5. Ancrage TribuZen

Ces techniques sont le socle de **l'assistant IA de TribuZen** (couche « suggestions & extraction ») :

- **Suggestion de sorties** (`suggererSorties`, Exemple 1) : XML pour isoler le catalogue, thinking adaptatif pour le filtrage âge/budget, Structured Outputs pour un JSON consommable par le front `SortieCard.vue`.
- **Extraction structurée** : transformer un message libre d'un parent (« on est 4, budget 30€, dimanche aprem ») en objet `Preferences` typé → schéma + validation, jamais du texte libre reparsé à la main.
- **Contexte long** : quand le catalogue d'activités grossit, ordre « données en tête / question en fin » + ancrage `<quotes>` pour éviter d'inventer une activité inexistante — même discipline qu'on retrouvera dans le RAG (modules 13-15).

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      ai/
        suggestion.ts        ← Exemple 1 (XML + thinking + Structured Outputs)
        extraction.ts        ← message libre -> Preferences typées (Zod)
    components/
      family/
        SortieCard.vue       ← consomme le JSON validé
```

> Garde-fou produit : le `system` « ne proposer que des activités présentes dans les données » est la première ligne de défense contre l'hallucination d'activités — repris et durci au module 17 (sécurité).

---

## 6. Points clés

1. `system` = rôle + garde-fous durables ; `user` = tâche du moment. Un garde-fou dans `system` est plus stable.
2. Les **balises XML** (`<instructions>`, `<document>`, `<example>`) séparent instructions et données ; noms cohérents, imbrication naturelle, mais **aucune validation** côté modèle.
3. **CoT structuré** : sépare `<reflexion>` de `<reponse>` pour inspecter le raisonnement et parser proprement ; ajoute une auto-vérification finale.
4. **Thinking natif** : modèles actuels = `thinking: { type: 'adaptive' }` + `output_config.effort` ; `budget_tokens` est déprécié → **400** sur Opus 4.7+ / Fable 5 / Mythos 5.
5. **Décomposition / prompt chaining** : une étape = une responsabilité ; pattern phare = self-correction (brouillon → relecture → correction).
6. **Structured Outputs** (ou tool use + `enum`) > « réponds en JSON » ; sinon décrire le schéma + valider (Zod) + retry.
7. **Prefill** du dernier tour assistant = **déprécié** (400 sur Claude 4.6+) → migrer vers Structured Outputs / instruction / balise.
8. **Contexte long** : données longues **en tête**, question **en fin** (+30 %), documents en `<document>`, ancrage par `<quotes>`.

---

## 7. Seeds Anki

```
Pourquoi placer une longue série de documents AVANT la question dans un prompt ?|Les tests Anthropic montrent jusqu'à +30 % de qualité en multi-documents quand la question/les instructions sont placées APRÈS les données longues. Ordre : données en tête, requête en fin.
Comment forcer du JSON fiable sur les modèles Claude actuels ?|Via Structured Outputs (schéma imposé) ou tool use avec un champ enum pour la classification ; sinon décrire le schéma + valider côté code (Zod) + retry. Pas juste « réponds en JSON ».
Qu'arrive-t-il si on prefill le dernier tour assistant sur Claude 4.6+ ?|Erreur HTTP 400 : le prefill du dernier message assistant n'est plus supporté depuis Claude 4.6. Migration : Structured Outputs, ou instruction « réponds sans préambule », ou sortie dans une balise XML.
Quelle config de thinking sur les modèles actuels, et que devient budget_tokens ?|Adaptive thinking : thinking:{type:'adaptive'} + output_config.effort. budget_tokens (extended thinking) est déprécié et renvoie 400 sur Opus 4.7+, Fable 5, Mythos 5. Plafonner via effort ou max_tokens.
À quoi servent les balises XML dans un prompt Claude, et quelle est leur limite ?|Elles séparent sans ambiguïté instructions/contexte/données/exemples (noms cohérents, imbrication naturelle). Limite : ce n'est pas un vrai parseur — aucune validation côté modèle, c'est ton code qui extrait le contenu.
En quoi consiste le CoT structuré par rapport à « pense étape par étape » ?|On sépare le raisonnement (balise <reflexion>) de la réponse finale (<reponse>), pour logger/jeter le raisonnement et parser proprement ; on ajoute souvent une auto-vérification finale.
Quel est le pattern de prompt chaining le plus courant recommandé par Anthropic ?|La self-correction : générer un brouillon → le faire relire selon des critères → le faire corriger, chaque étape étant un appel API séparé qu'on peut logger/évaluer/brancher.
Comment ancrer une réponse dans un long document pour éviter l'hallucination ?|Demander au modèle d'extraire d'abord les passages pertinents dans <quotes>, puis de répondre à partir de ces citations — ça coupe le bruit du reste du document.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-02-prompting-avance/README.md`. Tu écris et fais tourner des prompts avancés contre un vrai modèle Claude (SDK `@anthropic-ai/sdk`) : XML + thinking + Structured Outputs + contexte long, avec grille d'évaluation et corrigé commenté.
