# Lab 02 — Prompting avancé contre un vrai modèle Claude

> **Outcome :** à la fin, tu sais transformer un méga-prompt fragile en un prompt industriel — balises XML, chain-of-thought structuré, thinking adaptatif, Structured Outputs et ordre « contexte long » — et le faire tourner contre le vrai modèle.
> **Vrai outil :** SDK officiel `@anthropic-ai/sdk` + Node/TypeScript, appels réels à l'API Messages (modèle `claude-opus-4-8`). Zéro harnais simulé.
> **Feedback :** le coach évalue en session avec la grille ci-dessous — pas de test-runner auto-correcteur.

---

## Prérequis techniques

- Node 20+, `pnpm`, un projet TypeScript avec `tsx` (ou `ts-node`).
- Une clé API Anthropic dans `.env` :
  ```dotenv
  # .env — NE JAMAIS COMMITTER (ajoute .env à .gitignore)
  ANTHROPIC_API_KEY=sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>
  ```
- Installe : `pnpm add @anthropic-ai/sdk zod dotenv`
- Le SDK lit `ANTHROPIC_API_KEY` automatiquement via `new Anthropic()`. Charge le `.env` avec `import 'dotenv/config'`.

> ⚠️ Si tu n'as pas de clé, le lab reste faisable en lisant les réponses attendues du corrigé — mais l'objectif est un **appel réel** : la valeur pédagogique vient de la variabilité du vrai modèle.

---

## Énoncé

Tu construis `suggestion.ts`, le cœur de l'assistant sorties de TribuZen. À partir d'une **fiche famille** et d'un **catalogue d'activités** (fourni ci-dessous, volontairement long), le programme doit renvoyer **exactement 3 sorties** sous forme d'objets typés et **validés**.

Cahier des charges **exact** :

1. Le **rôle** et le garde-fou « ne proposer que des activités présentes dans le catalogue » sont dans le `system`.
2. Le prompt `user` place le **catalogue en tête**, les **instructions en fin**, chaque bloc dans une **balise XML** (`<activites>`, `<famille>`, `<instructions>`).
3. Le modèle **raisonne dans `<reflexion>`** (filtre âge → budget → classement) puis livre le résultat dans **`<reponse>`**.
4. La `<reponse>` est un **tableau JSON de 3 objets** `{ titre, ageMin, ageMax, budgetEuros, pourquoi }`, **validé par Zod** ; toute déviation lève une erreur (et déclenche un retry).
5. Le raisonnement `<reflexion>` est **loggé** (console) mais **pas** renvoyé à l'app.
6. Active le **thinking adaptatif** (`thinking: { type: 'adaptive' }` + `output_config: { effort: 'high' }`).

**Données de départ (à copier dans ton script) :**

```ts
const famille =
  'Parents + 2 enfants (4 et 9 ans). Budget serré (max 25 € pour la sortie). ' +
  'Aiment le plein air et les activités calmes. Dimanche après-midi.'

const activites = `
- Accrobranche Parc de la Tête d'Or — dès 6 ans — 22 €/enfant — plein air
- Atelier poterie enfant — dès 4 ans — 18 €/enfant — intérieur, calme
- Escape game famille — dès 10 ans — 28 €/pers — intérieur
- Balade poneys — dès 3 ans — 12 €/enfant — plein air, calme
- Piscine à vagues — tout âge — 9 €/pers — intérieur
- Via ferrata — dès 12 ans — 35 €/pers — plein air, sportif
- Cueillette à la ferme — dès 2 ans — 6 €/enfant — plein air, calme
- Laser game — dès 8 ans — 15 €/pers — intérieur
`  // volontairement long : ce sera ton "contexte" à placer en tête
```

**Pas de gap-fill** — tu écris le script complet à partir du starter ci-dessous.

### Starter minimal

```ts
// suggestion.ts — starter
import 'dotenv/config'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const client = new Anthropic()

// TODO 1 : SortieSchema (Zod) + ReponseSchema = tableau de longueur 3
// TODO 2 : system (rôle + garde-fou)
// TODO 3 : user = <activites> EN TÊTE, <famille>, <instructions> EN FIN
//          instructions : raisonner dans <reflexion>, répondre en JSON dans <reponse>
// TODO 4 : appel messages.create avec thinking adaptatif + effort
// TODO 5 : extraire <reflexion> (log) et <reponse> (JSON), valider avec Zod, retry x1

async function main() {
  // ... appelle ta fonction et affiche les 3 sorties validées
}
main().catch(console.error)
```

Lance : `pnpm tsx suggestion.ts`.

---

## Étapes (en friction)

1. **Schéma d'abord.** Écris `SortieSchema` (`titre` string, `ageMin`/`ageMax`/`budgetEuros` number, `pourquoi` string) puis `ReponseSchema = z.array(SortieSchema).length(3)`. Le schéma est ton contrat : écris-le **avant** le prompt.
2. **System.** Une à deux phrases : rôle « conseiller sorties TribuZen » + garde-fou « uniquement des activités présentes dans `<activites>`, respect strict âge et budget ».
3. **Prompt user, dans le bon ordre.** `<activites>` en premier (contexte long en tête), puis `<famille>`, puis `<instructions>` en dernier. Dans les instructions : raisonner dans `<reflexion>` (âge → budget → classement), répondre par un tableau JSON de 3 objets dans `<reponse>`, et **auto-vérifier** que chaque `budgetEuros ≤ 25`.
4. **Appel API.** `model: 'claude-opus-4-8'`, `temperature: 0`, `thinking: { type: 'adaptive' }`, `output_config: { effort: 'high' }`, `max_tokens: 4096`.
5. **Extraction.** Récupère le bloc texte, extrais `<reflexion>` (log console), puis le contenu de `<reponse>`, puis le JSON (`indexOf('[')` … `lastIndexOf(']')`).
6. **Validation + retry.** `ReponseSchema.parse(...)`. Si ça lève, relance **une fois** l'appel avant d'abandonner.
7. **Cas limites à observer.** Le modèle doit **écarter** l'accrobranche (dès 6 ans → le plus jeune a 4 ans), la via ferrata (dès 12 ans), l'escape game (28 € > 25 €). Vérifie que la `<reflexion>` justifie ces exclusions.

---

## Corrigé complet commenté

```ts
// suggestion.ts — corrigé
import 'dotenv/config'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const client = new Anthropic() // lit ANTHROPIC_API_KEY depuis l'env

// ── 1. Le schéma est le CONTRAT : écrit avant le prompt ───────────────
const SortieSchema = z.object({
  titre: z.string(),
  ageMin: z.number(),
  ageMax: z.number(),
  budgetEuros: z.number(),
  pourquoi: z.string(),
})
const ReponseSchema = z.array(SortieSchema).length(3)
type Sortie = z.infer<typeof SortieSchema>

const famille =
  'Parents + 2 enfants (4 et 9 ans). Budget serré (max 25 € pour la sortie). ' +
  'Aiment le plein air et les activités calmes. Dimanche après-midi.'

const activites = `
- Accrobranche Parc de la Tête d'Or — dès 6 ans — 22 €/enfant — plein air
- Atelier poterie enfant — dès 4 ans — 18 €/enfant — intérieur, calme
- Escape game famille — dès 10 ans — 28 €/pers — intérieur
- Balade poneys — dès 3 ans — 12 €/enfant — plein air, calme
- Piscine à vagues — tout âge — 9 €/pers — intérieur
- Via ferrata — dès 12 ans — 35 €/pers — plein air, sportif
- Cueillette à la ferme — dès 2 ans — 6 €/enfant — plein air, calme
- Laser game — dès 8 ans — 15 €/pers — intérieur
`

// ── 2 + 3 + 4. Construire le prompt et appeler ───────────────────────
async function appel(): Promise<string> {
  // system : rôle + garde-fou DURABLES (plus stables qu'enfouis dans le user)
  const system =
    "Tu es le conseiller sorties de TribuZen. Tu ne proposes QUE des activités " +
    "présentes dans <activites>, jamais inventées. Tu respectes strictement l'âge " +
    "de chaque enfant et le budget maximum de la famille."

  // Ordre "contexte long" : <activites> EN TÊTE, <instructions> EN FIN.
  const user = `<activites>
${activites}
</activites>

<famille>
${famille}
</famille>

<instructions>
Raisonne d'abord dans <reflexion> :
1) élimine les activités dont l'âge minimum dépasse l'âge du plus jeune enfant (4 ans) ;
2) élimine celles dont le prix dépasse le budget max (25 €) ;
3) classe le reste par intérêt pour cette famille (plein air / calme).
Ensuite, dans <reponse>, donne EXACTEMENT un tableau JSON de 3 objets :
{ "titre": string, "ageMin": number, "ageMax": number, "budgetEuros": number, "pourquoi": string }.
Avant de conclure, vérifie que chaque budgetEuros est <= 25 et que ageMin <= 4.
Aucun texte hors des balises <reflexion> et <reponse>.
</instructions>`

  const res = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 4096,
    temperature: 0,
    thinking: { type: 'adaptive' },   // Claude calibre sa profondeur de raisonnement
    output_config: { effort: 'high' },
    system,
    messages: [{ role: 'user', content: user }],
  })

  // On récupère le premier bloc "text" (le thinking natif est dans un bloc séparé)
  const bloc = res.content.find(b => b.type === 'text')
  return bloc && bloc.type === 'text' ? bloc.text : ''
}

// ── 5 + 6. Extraire, logger la réflexion, valider, retry x1 ──────────
function parseReponse(texte: string): Sortie[] {
  // Log de la réflexion (debug) — NON renvoyée à l'app
  const reflexion = texte.match(/<reflexion>([\s\S]*?)<\/reflexion>/)?.[1]
  if (reflexion) console.log('--- Réflexion du modèle ---\n' + reflexion.trim() + '\n')

  // Contenu de <reponse>, sinon le texte entier en secours
  const bloc = texte.match(/<reponse>([\s\S]*?)<\/reponse>/)?.[1] ?? texte
  const debut = bloc.indexOf('[')
  const fin = bloc.lastIndexOf(']')
  if (debut === -1 || fin === -1) throw new Error('Aucun tableau JSON dans <reponse>')

  const json = JSON.parse(bloc.slice(debut, fin + 1))
  return ReponseSchema.parse(json) // lève ZodError si le schéma n'est pas respecté
}

async function suggererSorties(): Promise<Sortie[]> {
  for (let essai = 1; essai <= 2; essai++) {
    try {
      return parseReponse(await appel())
    } catch (e) {
      // e est unknown en TS strict — on rétrécit avant d'accéder à .message
      const msg = e instanceof Error ? e.message : String(e)
      console.warn(`Essai ${essai} échoué : ${msg}`)
    }
  }
  throw new Error('Échec après 2 tentatives — le modèle ne respecte pas le schéma')
}

async function main() {
  const sorties = await suggererSorties()
  console.log('--- 3 sorties validées ---')
  for (const s of sorties) {
    console.log(`• ${s.titre} (${s.ageMin}-${s.ageMax} ans, ${s.budgetEuros} €) — ${s.pourquoi}`)
  }
}
main().catch(console.error)
```

**Pourquoi ce corrigé est correct :**
- Le **schéma Zod** est le contrat : si le modèle rend 2 objets, une mauvaise clé ou un budget en string, `ReponseSchema.parse` lève et le retry se déclenche. On ne fait jamais confiance au texte brut.
- L'**ordre** (`<activites>` en tête, `<instructions>` en fin) suit la reco contexte long d'Anthropic (question après les données → meilleure qualité).
- Le **CoT structuré** (`<reflexion>` / `<reponse>`) rend le filtrage inspectable *et* garde le JSON parsable — les deux d'un coup.
- Le **thinking adaptatif** remplace `budget_tokens` (déprécié → 400 sur les modèles récents) ; on plafonne par `max_tokens`.
- Le garde-fou « uniquement des activités présentes » vit dans le `system`, pas dans le user : première défense contre l'hallucination d'activités.

> **Résultat attendu :** 3 sorties parmi {poterie, poneys, piscine, cueillette, laser game (≈8 ans, à discuter)}. Doivent être exclues : accrobranche (âge), via ferrata (âge), escape game (âge + 28 € > budget). La `<reflexion>` doit nommer ces exclusions.

---

## Grille d'évaluation (coach)

| Critère | 0 | 1 | 2 |
|---|---|---|---|
| **Balises XML** | prompt en bloc unique | balises présentes mais désordre | `<activites>`/`<famille>`/`<instructions>`, ordre contexte long respecté |
| **CoT structuré** | pas de séparation | réflexion mais mêlée à la réponse | `<reflexion>` loggée + `<reponse>` parsée séparément |
| **Thinking** | pas de thinking / `budget_tokens` | thinking activé sans effort | `adaptive` + `output_config.effort` |
| **Structured output** | `JSON.parse` sans schéma | schéma mais pas de retry | Zod + `.length(3)` + retry x1 |
| **Garde-fou** | absent | dans le user | dans le `system`, exclusions justifiées dans la réflexion |

**Seuil de réussite : ≥ 8/10**, et l'appel réel renvoie 3 sorties validées et cohérentes (exclusions âge/budget correctes).

## Coaching — 3 relances minimum

1. **« Inverse l'ordre du prompt : mets les instructions AVANT le catalogue, relance. »** Observe la dégradation (ou l'instabilité) → ancre la reco « données en tête, question en fin ».
2. **« Remplace `thinking: adaptive` par `budget_tokens: 10000` et relance. »** Tu dois obtenir une **erreur 400** → grave la dépréciation dans la mémoire, pas juste dans les notes.
3. **« Casse volontairement le schéma : demande 4 objets au lieu de 3 dans les instructions, garde `.length(3)`. »** Le retry doit se déclencher puis échouer proprement → montre que le schéma est un vrai contrat, pas une décoration.
4. *(bonus)* **« Ajoute une activité inventée dans ta demande et vérifie que le `system` empêche le modèle de la proposer. »**

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées, sans rouvrir ce corrigé ni le module 02 :**

1. Reproduis `suggestion.ts` **de mémoire, en 30 minutes**.
2. Ajoute une **étape de self-correction** (prompt chaining) : après avoir obtenu les 3 sorties, fais un **second appel** qui relit le JSON et vérifie « chaque sortie respecte-t-elle vraiment âge ≤ 4 et budget ≤ 25 ? », et corrige si besoin.
3. Bascule l'extraction JSON vers **Structured Outputs** (schéma imposé) au lieu de la regex `<reponse>` + `JSON.parse`.

**Critère de réussite :** l'appel réel renvoie 3 sorties validées, l'étape de self-correction s'exécute en appel séparé, et aucune activité hors contraintes ne passe.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce code vit côté serveur (la clé API ne doit jamais atteindre le front) :

```
tribuzen/
  src/
    server/
      ai/
        suggestion.ts        ← ce lab
        extraction.ts        ← variante : message parent libre -> Preferences typées (Zod)
    components/
      family/
        SortieCard.vue       ← consomme le tableau JSON validé
```

**Différences par rapport au lab :**
- Le catalogue viendra de la base (activités partenaires), pas d'une constante — l'ordre « données en tête » reste identique.
- La fiche famille viendra du profil utilisateur (`Family` typée), injectée dans `<famille>`.
- La clé API vit dans les variables d'environnement du serveur (jamais dans le bundle client) — le placeholder `sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>` ne sert qu'en local.

**Commit cible :**
```
feat(ai): suggestion sorties — prompt XML + thinking adaptatif + Structured Outputs validé Zod
```
