---
titre: Assistants de code — piloter Claude Code, Copilot & Cursor
cours: 18-ia
notions:
  - "completion inline vs agent conversationnel"
  - "Claude Code (CLI agentique)"
  - "GitHub Copilot (Chat, agent mode, Next Edit)"
  - "Cursor (Tab, Composer, agents)"
  - "CLAUDE.md et règles projet"
  - "AGENTS.md (standard convergent)"
  - "workflow explore-plan-code-commit"
  - "TDD assisté par IA"
  - "revue et refactor assistés"
  - "hallucinations d'API et dépendances fantômes"
outcomes:
  - sait choisir entre completion inline et agent conversationnel selon la tâche
  - sait écrire un CLAUDE.md (ou .cursor/rules) qui cadre l'assistant sur un vrai projet
  - sait dérouler le workflow explore-plan-code-commit et un cycle TDD avec un agent
  - sait détecter hallucinations d'API, dépendances fantômes et code non-idiomatique
prerequis: [00, 01, 02-prompting-avance]
next: 04-api-claude
libs: []
tribuzen: outillage IA du dev TribuZen — piloter un assistant de code (CLAUDE.md, TDD, revue) sur les features du produit
last-reviewed: 2026-07
---

# Assistants de code — piloter Claude Code, Copilot & Cursor

> **Outcomes — tu sauras FAIRE :** choisir completion inline ou agent selon la tâche, écrire un fichier de règles projet (`CLAUDE.md` / `.cursor/rules`) qui cadre l'assistant, dérouler le workflow explore-plan-code-commit et un cycle TDD avec un agent, repérer les hallucinations d'API et dépendances fantômes.
> **Difficulté :** :star::star:
>
> **Portée :** ce module est **100 % outillage** — on apprend à *piloter* les assistants de code, pas à coder une IA. C'est le dernier module « outil » avant de programmer contre l'API Claude au **module 04**. Tout ce que tu as vu en prompting (modules 01-02) s'applique ici : le prompt de code est un prompt comme un autre, avec un contexte de fichiers en plus.

## 1. Cas concret d'abord

Tu développes TribuZen. Sprint du jour : ajouter la suppression d'un membre dans `FamilyMemberList.vue`, avec confirmation et appel API. Tu ouvres un assistant de code et tu tapes :

```txt
> ajoute la suppression d'un membre
```

L'agent lit trois fichiers, invente un composable `useDeleteMember` qui appelle `api.delete()` (une méthode qui **n'existe pas** dans ton wrapper HTTP), importe un package `vue-confirm-dialog` que tu n'as **jamais installé**, et te rend 60 lignes qui ne compilent pas. Tu passes 20 minutes à recoller les morceaux : plus lent que si tu l'avais écrit toi-même.

Rejoue la même tâche, cadrée :

```txt
> Contexte : @src/components/family/FamilyMemberList.vue et @src/lib/http.ts.
> Ajoute un bouton "Supprimer" par membre. Au clic, ouvre la <ConfirmDialog>
> existante (@src/components/ui/ConfirmDialog.vue). Sur confirmation, appelle
> http.request('DELETE', `/families/${famId}/members/${id}`) — n'utilise QUE
> l'API de http.ts, n'ajoute aucune dépendance. Écris d'abord un test Vitest
> qui échoue, puis implémente, puis lance `pnpm test` et corrige jusqu'au vert.
```

Là, l'agent lit les bons fichiers, réutilise `ConfirmDialog`, appelle la vraie signature `http.request(...)`, écrit un test rouge puis le fait passer. Différence de résultat : **le contexte, les contraintes et la boucle de vérification**, pas le modèle.

Ce module te donne le vocabulaire (inline vs agent), les fichiers de config (`CLAUDE.md`, `.cursor/rules`), et les workflows (explore-plan-code-commit, TDD) pour être dans le second cas par défaut.

---

## 2. Théorie complète, concise

### 2.1 Deux paradigmes : completion inline vs agent conversationnel

**Completion inline** — l'assistant suggère du code en grisé *pendant que tu tapes*. Tu gardes le clavier, l'IA anticipe la suite (fin de ligne, corps de fonction, prochaine édition). C'est du pair-programming passif, à haute fréquence, faible enjeu.
Exemples : Copilot Ghost Text, Cursor **Tab**.

**Agent conversationnel** — tu décris une intention en langage naturel ; l'assistant lit des fichiers, écrit du code sur plusieurs fichiers, lance des commandes, lit la sortie et **itère** jusqu'à ce que ce soit fait. C'est de la délégation active, à basse fréquence, fort enjeu.
Exemples : Claude Code, Copilot agent mode, Cursor Composer/Agents.

> **Analogie :** la completion inline finit tes phrases ; l'agent est un collègue à qui tu donnes un brief et qui revient avec un diff. Tu utilises les deux dans la même journée, à des moments différents.

Règle de sélection rapide :

| Tâche | Bon outil |
|---|---|
| Écrire une fonction dont tu connais déjà la forme | inline (Tab) |
| Boilerplate répétitif, prochaine édition évidente | inline |
| Feature multi-fichiers, refactor, migration | agent |
| « Explique-moi ce module », onboarding | agent (chat) |
| Tu ne sais pas encore *quoi* écrire | agent en mode plan |

### 2.2 Les trois assistants majeurs (2026)

**Claude Code** — outil **agentique en ligne de commande** (aussi en extension VS Code / JetBrains, app desktop, web). Il lit le codebase, édite des fichiers, lance des commandes, commit. Pilier de ce module. Se configure par `CLAUDE.md`, étend par *skills*, *hooks*, *subagents*, et se connecte à des serveurs **MCP** (module 05). Modèle par défaut : **Claude Opus 4.8** (`claude-opus-4-8`).

**GitHub Copilot** — historiquement la **completion inline**, aujourd'hui aussi **Copilot Chat** (`/explain`, `/fix`, `/tests`, `@workspace`, `#file`), **agent mode** (autonome, s'auto-corrige, *Next Edit Suggestions*) et **Copilot Edits** (multi-fichiers). Disponible dans VS Code, Visual Studio, JetBrains, Eclipse, Xcode. Se configure par `.github/copilot-instructions.md` et fichiers `AGENTS.md`.

**Cursor** — fork de VS Code centré IA. **Tab** (completion prédictive multi-fichiers), **Composer** (refactor multi-fichiers en une boucle agentique), **Agents** (plusieurs agents en parallèle), `@codebase` (indexation du repo). Se configure par `.cursor/rules/` (règles versionnées, scopables par fichier) — l'ancien `.cursorrules` reste supporté.

<!-- FLAG-DOC: features vérifiées 2026-07 via docs.anthropic.com/code.claude.com (Claude Code) + WebSearch (Copilot, Cursor). Le détail des versions Cursor/Copilot bouge vite — revalider avant diffusion. -->

> **Convergence à connaître :** un standard de fichier de règles partagé, **`AGENTS.md`**, émerge et est lu par Copilot et Cursor (et via un `CLAUDE.md` qui l'importe côté Claude Code). L'idée est unique : *un fichier texte, versionné, qui donne à l'agent le contexte que le code seul ne révèle pas.*

### 2.3 Le fichier de règles projet : `CLAUDE.md` / `.cursor/rules` / `AGENTS.md`

C'est **le** levier de qualité. Un fichier markdown, à la racine du repo, lu au début de chaque session, qui donne à l'agent le contexte permanent : commandes, conventions, pièges. Sans lui, l'agent redécouvre (mal) ton projet à chaque fois.

```markdown
<!-- CLAUDE.md à la racine de tribuzen/ -->
# Commandes
- `pnpm dev` — dev server Vite
- `pnpm test` — Vitest (unit) ; `pnpm test:e2e` — Playwright
- `pnpm typecheck` — vue-tsc --noEmit (lancer avant de dire "fini")

# Style de code
- Vue 3 `<script setup lang="ts">` uniquement, jamais Options API
- Validation avec Zod, jamais class-validator
- Tests colocalisés (Component.spec.ts à côté du composant)

# Gotchas
- Le wrapper HTTP est src/lib/http.ts — n'utilise QUE http.request(...)
- N'ajoute JAMAIS de dépendance sans me demander
```

**Doctrine du fichier de règles** (docs Claude Code) :
- **Court et lisible.** Pour chaque ligne, demande-toi : *« si je la retire, est-ce que l'agent se trompe ? »* Sinon, coupe. Un fichier trop long **dilue** les vraies règles — l'agent en ignore la moitié.
- **Inclure** ce que l'agent ne peut PAS deviner : commandes de build/test, conventions qui diffèrent des défauts, gotchas, étiquette de repo (nommage de branches). **Exclure** ce qu'il lit dans le code, la doc d'API (mets un lien), les évidences (« écris du code propre »).
- **Le versionner** (`git`) pour que l'équipe y contribue. Sa valeur se cumule.
- **Emplacements** : `./CLAUDE.md` (projet, commité), `~/.claude/CLAUDE.md` (global à toutes tes sessions), `./CLAUDE.local.md` (perso, dans `.gitignore`), parents/enfants en monorepo. `/init` en génère un starter.

### 2.4 Le workflow de référence : explore → plan → code → commit

Laisser un agent coder tête baissée produit souvent une solution au **mauvais problème**. Le workflow recommandé sépare la réflexion de l'exécution :

1. **Explore** — en *plan mode*, l'agent lit les fichiers et répond à tes questions **sans rien modifier**. « Lis `@src/families/` et explique comment on gère la suppression aujourd'hui. »
2. **Plan** — « Propose un plan détaillé pour ajouter la suppression de membre. Quels fichiers changent ? » Tu relis/édites le plan.
3. **Code** — tu sors du plan mode, l'agent implémente en se vérifiant contre son plan.
4. **Commit** — « commit avec un message descriptif et ouvre une PR. »

> **Quand sauter le plan :** si tu peux décrire le diff en une phrase (renommer une variable, corriger un typo), demande directement. Le plan sert quand l'approche est incertaine, que le changement touche plusieurs fichiers, ou que tu ne connais pas le code.

### 2.5 Donne une boucle de vérification à l'agent

Un agent s'arrête quand le travail *« a l'air fini »*. Sans un check qu'il peut lancer lui-même, **tu** deviens la boucle de vérification. Donne-lui un signal pass/fail — suite de tests, exit code de build, linter, screenshot comparé à une maquette — et la boucle se referme seule : il code, lance le check, lit le résultat, itère jusqu'au vert.

C'est le fondement du **TDD assisté** :
1. Écris (ou fais écrire) un test qui échoue — **RED**. Le test est la spec vérifiable.
2. « Implémente pour faire passer ce test, lance `pnpm test`, corrige jusqu'au vert » — **GREEN**.
3. Refactor toi-même ou fais refactorer, tests toujours verts — **REFACTOR**.

Le TDD est le meilleur cadre avec un agent : le test contraint l'IA mieux que n'importe quelle consigne en prose, et détecte tout de suite les hallucinations.

### 2.6 Revue et refactor assistés

**Revue** — un modèle en **contexte frais** (une autre session, ou un *subagent*) fait une meilleure revue que celui qui vient d'écrire le code : il n'est pas biaisé par son propre raisonnement.

```txt
> Relis le diff git staged. Signale bugs de correction, race conditions,
> et écarts avec les patterns de src/. Ignore le style. Ne remonte que les
> problèmes de correction, pas les préférences.
```

**Refactor** — cadre précisément la cible et l'invariant :

```txt
> Extrais la logique de filtrage de FamilyMemberList.vue dans un composable
> useFamilyFilters (src/composables/). Garde les mêmes types et le même
> comportement. Les tests existants doivent rester verts.
```

> **Piège de la revue par IA :** un relecteur à qui tu demandes « trouve les problèmes » en trouvera *toujours*, même sur du code sain. Chasser chaque remarque mène au sur-engineering. Demande-lui de ne flaguer que ce qui touche la **correction** ou les exigences.

### 2.7 Contexte, permissions, gestion de session

- **Réfère les fichiers avec `@`** plutôt que de décrire où vit le code : `@src/lib/http.ts`. L'agent lit avant de répondre.
- **Le contexte est ta ressource rare.** La fenêtre se remplit vite (chaque fichier lu, chaque sortie de commande) et la performance se dégrade quand elle sature. `/clear` entre deux tâches sans rapport ; délègue les explorations larges à des *subagents* (contexte séparé).
- **Corrige tôt.** Deux corrections ratées sur le même point = contexte pollué : `/clear` et réécris un meilleur prompt.
- **Permissions** — par défaut l'agent demande avant d'écrire/exécuter. Allowlist des commandes sûres (`pnpm test`), ou sandbox, pour réduire les interruptions sans perdre le contrôle.

---

## 3. Worked examples

### Exemple 1 — Un `CLAUDE.md` efficace pour TribuZen, ligne par ligne

On part d'un mauvais `CLAUDE.md` (trop long, redondant) et on le taille.

```markdown
<!-- ❌ AVANT — bloated : l'agent va ignorer la moitié -->
# TribuZen
TribuZen est une super application pour les familles. Elle est écrite en
Vue 3, qui est un framework JavaScript réactif basé sur un DOM virtuel...
(3 paragraphes d'histoire du projet)

# Règles
- Écris du code propre et bien testé
- Utilise TypeScript
- Les composants Vue vont dans src/components/
- src/components/family/ contient les composants de famille
- src/components/ui/ contient les composants UI
- (40 lignes décrivant chaque dossier)
```

Problèmes : narration inutile, évidences (« code propre », « utilise TypeScript » — l'agent le voit dans `tsconfig`), et une carte du repo que l'agent lit tout seul.

```markdown
<!-- ✅ APRÈS — chaque ligne évite une erreur concrète -->
# Commandes
- `pnpm dev` / `pnpm test` (Vitest) / `pnpm test:e2e` (Playwright)
- `pnpm typecheck` — vue-tsc --noEmit : LANCE-LE avant d'annoncer "fini"

# Conventions non-évidentes
- SFC en `<script setup lang="ts">` UNIQUEMENT (pas d'Options API)
- Validation = Zod (le repo a du class-validator legacy : ne le propage pas)
- Test colocalisé : Foo.vue -> Foo.spec.ts dans le même dossier

# Gotchas
- HTTP : src/lib/http.ts, API = http.request(method, url, body?). Rien d'autre.
- N'AJOUTE aucune dépendance npm sans demander (IMPORTANT)
- Les IDs de famille sont des UUID string, jamais des number
```

**Test de chaque ligne :** « si je la retire, l'agent se trompe-t-il ? » Le legacy class-validator, la signature de `http.request`, l'interdiction d'ajouter des deps → oui, on garde. « Écris du code propre » → non, on coupe.

### Exemple 2 — Cycle TDD complet piloté sur une feature TribuZen

Objectif : un helper `canRemoveMember(family, memberId)` — on ne peut pas retirer le **dernier admin** d'une famille.

**Étape RED** — on demande d'abord le test, on le lance, on le voit échouer :

```txt
> Écris src/domain/family.spec.ts pour une fonction canRemoveMember(family, id)
> pas encore écrite. Cas : (1) retirer un membre normal -> true ;
> (2) retirer un admin quand il reste un autre admin -> true ;
> (3) retirer le SEUL admin -> false ; (4) id absent -> false.
> Lance `pnpm test` et montre-moi l'échec (fonction introuvable).
```

```ts
// src/domain/family.spec.ts — produit par l'agent (RED)
import { describe, it, expect } from 'vitest'
import { canRemoveMember } from './family'

const fam = {
  id: 'fam-1',
  members: [
    { id: 'm1', isAdmin: true },
    { id: 'm2', isAdmin: true },
    { id: 'm3', isAdmin: false },
  ],
}

describe('canRemoveMember', () => {
  it('autorise le retrait d’un membre normal', () => {
    expect(canRemoveMember(fam, 'm3')).toBe(true)
  })
  it('autorise le retrait d’un admin s’il en reste un autre', () => {
    expect(canRemoveMember(fam, 'm1')).toBe(true)
  })
  it('refuse le retrait du dernier admin', () => {
    const solo = { ...fam, members: [{ id: 'm1', isAdmin: true }] }
    expect(canRemoveMember(solo, 'm1')).toBe(false)
  })
  it('refuse un id absent', () => {
    expect(canRemoveMember(fam, 'zzz')).toBe(false)
  })
})
```

**Étape GREEN** — on demande l'implémentation minimale, avec la boucle :

```txt
> Implémente canRemoveMember dans src/domain/family.ts pour faire passer
> family.spec.ts. Relance `pnpm test` et itère jusqu'au vert. Ne touche
> à rien d'autre.
```

```ts
// src/domain/family.ts — produit par l'agent (GREEN)
interface Member { id: string; isAdmin: boolean }
interface Family { id: string; members: Member[] }

export function canRemoveMember(family: Family, memberId: string): boolean {
  const target = family.members.find((m) => m.id === memberId)
  if (!target) return false                      // cas 4 : id absent
  if (!target.isAdmin) return true               // cas 1 : membre normal
  const adminCount = family.members.filter((m) => m.isAdmin).length
  return adminCount > 1                           // cas 2/3 : dernier admin ?
}
```

**Ce que le TDD a apporté ici :** la règle métier « dernier admin » est *vérifiée*, pas supposée. Si l'agent avait halluciné `family.adminCount` (propriété inexistante), le test aurait cassé immédiatement — l'erreur ne serait pas partie en prod.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Hallucination d'API

L'agent invente des méthodes ou des imports plausibles mais inexistants.

```ts
import { useOptimistic } from 'vue'   // ❌ n'existe pas dans Vue (c'est du React)
await http.delete(url)                // ❌ si ton wrapper n'expose que http.request(...)
await prisma.user.softDelete(id)      // ❌ méthode inventée
```

**Défense :** cadre l'API réelle dans le fichier de règles (« HTTP = `http.request(...)`, rien d'autre »), réfère les fichiers avec `@`, et **lance les tests/typecheck** — une hallucination casse la compilation.

### PIÈGE #2 — Dépendance fantôme

L'agent `import`e un package non installé ou déprécié, et l'ajoute parfois au `package.json`.

**Défense :** règle explicite « n'ajoute aucune dépendance sans demander », et relis `git diff package.json` après chaque session.

### PIÈGE #3 — Confondre completion inline et agent

Attendre d'une completion Tab qu'elle refactore trois fichiers, ou lancer un agent pour finir une ligne triviale, c'est le mauvais outil. Inline = haute fréquence, forme connue ; agent = basse fréquence, multi-fichiers, incertain.

### PIÈGE #4 — Le `CLAUDE.md` obèse

Si l'agent continue d'enfreindre une règle **écrite**, le fichier est probablement trop long et la règle se noie. La solution n'est pas d'ajouter « IMPORTANT » partout, mais de **tailler**. Pour les règles absolues (formatage, blocage d'un dossier), un **hook** (déterministe) bat une consigne (indicative).

### PIÈGE #5 — La session-fourre-tout

Une tâche, puis une autre sans rapport, puis retour à la première : le contexte se remplit d'infos parasites et la qualité chute. **`/clear` entre tâches indépendantes.** De même, après deux corrections ratées, `/clear` + meilleur prompt bat une longue session polluée.

### PIÈGE #6 — Confondre « ça compile » et « je comprends »

> **La règle d'or : l'IA est un copilote, pas un pilote.** Tu dois comprendre chaque ligne rendue. Si tu ne sais pas *pourquoi* le code marche, tu ne pourras pas le débugger quand il cassera. Accepter un diff qu'on ne relit pas, c'est emprunter une dette qu'on remboursera en incident de prod.

---

## 5. Ancrage TribuZen

L'assistant de code est ton **outil de production** pour tout le reste du parcours TribuZen. Concrètement, à la racine de `smaurier/tribuzen` :

```
tribuzen/
  CLAUDE.md                 ← règles projet (Exemple 1) : commandes, conventions, gotchas
  .github/
    copilot-instructions.md ← miroir pour les contributeurs sous Copilot
  src/
    domain/
      family.ts             ← canRemoveMember (Exemple 2, écrit en TDD assisté)
      family.spec.ts        ← le test rouge qui a piloté l'implémentation
    lib/http.ts             ← l'API que le CLAUDE.md impose à l'agent
```

Boucle de travail type sur une feature TribuZen :
1. `CLAUDE.md` commité → tout agent démarre cadré (Vue script-setup, Zod, `http.request`, zéro dépendance surprise).
2. **Explore** en plan mode le module concerné, fais produire un **plan**, relis-le.
3. **TDD** : test rouge d'abord (la règle métier), puis implémentation jusqu'au vert.
4. **Revue** dans une session fraîche ou un subagent (« bugs et écarts avec `src/`, pas le style »).
5. **Commit** descriptif + PR.

> L'assistant sert *aussi* à construire les features **IA** de TribuZen des modules suivants (agent de suggestion de sorties, RAG sur les activités) — mais l'appel programmatique à Claude, lui, arrive au **module 04**. Ici, l'IA t'aide à écrire le code ; là-bas, ton code appellera l'IA.

---

## 6. Points clés

1. Deux paradigmes : **completion inline** (Tab/Ghost Text, forme connue, haute fréquence) vs **agent conversationnel** (Claude Code, Copilot agent, Cursor Composer, multi-fichiers, délégation).
2. **Claude Code** = agent CLI, configuré par `CLAUDE.md`, étendu par skills/hooks/subagents/MCP, modèle par défaut Claude Opus 4.8.
3. Le **fichier de règles** (`CLAUDE.md` / `.cursor/rules` / `AGENTS.md`) est le principal levier de qualité : court, versionné, uniquement ce que l'agent ne peut pas deviner.
4. Un fichier de règles **trop long dilue** les vraies règles — tailler, pas empiler des « IMPORTANT ».
5. Workflow de référence : **explore → plan → code → commit** ; sauter le plan si le diff tient en une phrase.
6. **Donne une boucle de vérification** (tests, build, screenshot) : c'est ce qui ferme la boucle agentique et détecte les hallucinations. Fondement du **TDD assisté**.
7. La **revue en contexte frais** (session/subagent séparé) surpasse l'auto-revue ; ne flaguer que les problèmes de correction.
8. Pièges : **hallucination d'API**, **dépendance fantôme**, mauvais paradigme, `CLAUDE.md` obèse, session-fourre-tout. Défense commune : cadrer + vérifier + `/clear`.
9. Règle d'or : **copilote, pas pilote** — comprendre chaque ligne acceptée.

---

## 7. Seeds Anki

```
Quelle est la différence entre completion inline et agent conversationnel ?|Inline (Tab, Ghost Text) : l'IA suggère du code pendant que tu tapes, forme connue, haute fréquence. Agent (Claude Code, Copilot agent, Cursor Composer) : tu délègues une intention, il lit/édite plusieurs fichiers, lance des commandes et itère.
À quoi sert un CLAUDE.md et où le placer ?|Fichier markdown lu au début de chaque session, qui donne le contexte permanent (commandes, conventions, gotchas). Emplacements : ./CLAUDE.md (projet, commité), ~/.claude/CLAUDE.md (global), ./CLAUDE.local.md (perso gitignoré), parents/enfants en monorepo.
Quel est le test à appliquer à chaque ligne d'un fichier de règles projet ?|"Si je retire cette ligne, l'agent se trompe-t-il ?" Sinon, la couper. Un fichier trop long dilue les vraies règles et l'agent en ignore la moitié.
Quelles sont les 4 phases du workflow recommandé avec un agent de code ?|Explore (plan mode, lecture sans modifier) -> Plan (plan détaillé relu) -> Code (implémentation) -> Commit (message + PR). On saute le plan si le diff tient en une phrase.
Pourquoi donner une boucle de vérification (tests) à un agent est-il crucial ?|L'agent s'arrête quand ça "a l'air fini" ; sans check qu'il lance lui-même, c'est toi la boucle de vérification. Un signal pass/fail (tests, build, screenshot) referme la boucle : il code, vérifie, itère jusqu'au vert. Base du TDD assisté.
Qu'est-ce qu'une hallucination d'API et comment s'en défendre ?|L'agent invente une méthode ou un import plausible mais inexistant (ex. http.delete alors que seul http.request existe). Défense : cadrer l'API réelle dans le fichier de règles, référer les fichiers avec @, lancer tests/typecheck.
Pourquoi une revue de code par un agent est-elle meilleure en contexte frais ?|Un modèle qui vient d'écrire le code est biaisé vers sa propre solution. Une session/subagent séparé ne voit que le diff et les critères, donc évalue le résultat sur ses propres termes. Consigne : ne flaguer que la correction, pas le style.
Que dit la "règle d'or" des assistants de code ?|L'IA est un copilote, pas un pilote : il faut comprendre chaque ligne acceptée. Si on ne sait pas pourquoi le code marche, on ne pourra pas le débugger quand il cassera.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-03-assistants-code/README.md`. Piloter un vrai assistant de code (Claude Code, Copilot ou Cursor) sur une tâche réelle de ton dépôt, de bout en bout : `CLAUDE.md` + explore-plan-code-commit + un cycle TDD, avec grille d'auto-évaluation, débrief coach et variante J+30.
