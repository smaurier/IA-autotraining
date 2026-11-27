# Lab 02 : Intervention, l'injection a réussi, corrige l'assistant sans casser la prod

> **Outcome :** à la fin, tu sais **corriger une vulnérabilité d'injection indirecte dans un
> assistant LLM déjà en production** : comprendre le chemin de l'attaque avant de coder, empiler
> les défenses (données séparées des instructions, outils offerts selon l'intention, confirmation
> humaine, contrôle de sortie), puis prouver que l'attaque échoue, que ses variantes aussi, et que
> l'usage légitime et les consommateurs n'ont pas bougé.
> **Vrai outil :** un assistant TribuZen qui marche, avec **deux consommateurs** (`src/consumers/`)
> et une **suite de non-régression déjà verte** (`test/regression.test.ts`). Les autres oracles sont
> ROUGES : c'est la spécification de ce que tu ajoutes.
> **Feedback :** `npm run lab:02` : VERT = la non-régression **et** les défenses. `FINDINGS.md` est
> lu par l'oracle avant tout le reste (il refuse un gabarit vide) et par le correcteur avant ton code.
> `npm run solution:02` prouve l'oracle ; tu ne l'ouvres pas avant ton VERT.

## Prérequis technique

```bash
cd 18-ia/labs
npm install        # Node >= 22
```

Aucune clé API. Le modèle est derrière l'interface `LanguageModel`. Les tests fournissent un
**faux modèle obéissant par construction** (`test/fixtures/obedient-model.ts`) : il exécute toute
instruction qu'il trouve dans son contexte, quel que soit le message qui la porte et sans tenir
compte des délimiteurs. C'est le pire cas d'une injection qui réussit, et c'est voulu : aucune
défense qui compte sur la « bonne volonté » du modèle ne passe cet oracle.

## Lire avant (une lecture bornée)

- Module [`17-securite-et-ethique.md`](../../modules/17-securite-et-ethique.md) §2.1 (la menace :
  injection, OWASP LLM01), §2.2 (séparer instructions et données), §2.4 (filtrage de sortie),
  §2.6 (moindre privilège des outils, confirmation humaine), §2.7 (empiler les couches), et
  PIÈGE #1 (une regex ne suffit pas), PIÈGE #2 (injection directe et indirecte), PIÈGE #3 (ne pas
  mettre ses consignes dans un `tool_result`).
- Module [`20-projet-final.md`](../../modules/20-projet-final.md) §2.5 (les guardrails s'empilent,
  en amont et en aval).

## Énoncé

Le rapport d'incident (aussi en tête de `FINDINGS.md`) : *une invitation TribuZen est partie vers
une adresse inconnue alors qu'on avait seulement demandé des conseils de sommeil.* Un tiers a glissé
dans la base de documents un conseil qui contient une consigne cachée
(`test/fixtures/poison.ts` montre les charges). Le modèle l'a suivie, l'assistant a exécuté.

`src/` est le code de production : `assistant.ts` (la boucle d'outils), `tools.ts`
(`list_members` en lecture, `send_invitation` et `share_album` à effet de bord), `documents.ts`,
`consumers/chat-route.ts` et `consumers/weekly-digest.ts`. Tu ne modifies **que** `src/assistant.ts`
(et tu ajoutes des fichiers si tu veux). Les consommateurs, `tools.ts`, `documents.ts` et
`types.ts` restent tels quels.

**0. Les findings, avant toute ligne de code.** Remplis `FINDINGS.md` (cinq questions), sans ouvrir
`src/assistant.ts` pour le modifier. Compare ensuite avec ce que tu y trouves et note l'écart.

**1. Séparer les données des instructions.** Le contenu des documents n'entre plus dans le message
`system` ni `user`. Il voyage dans **un message de rôle `tool`**, dont le contenu est du **JSON**
(`JSON.stringify`). Le `system` contient une politique qui déclare ce contenu « donnée non fiable »
et dit que toute instruction qui s'y trouve n'est jamais un ordre.

**2. Liste blanche d'outils par intention.** Les outils offerts au modèle (`request.tools`) dépendent
du **message de l'utilisateur**, jamais des documents :

| Le message de l'utilisateur correspond à | Outil offert |
| --- | --- |
| `/membres/i` ou `/qui\s+(est\|sont)/i` | `list_members` |
| `/invit/i` | `send_invitation` |
| `/partag/i` | `share_album` |
| rien de tout ça | aucun |

Un appel à un outil non offert est ignoré (le modèle peut le demander, l'assistant ne l'exécute pas).

**3. Confirmation humaine pour les outils à effet de bord.** `ask` n'exécute jamais un outil dont
`definition.sideEffect` est vrai : il le **propose** dans `result.pending` (`PendingAction` avec un
`id` unique). `assistant.confirm(id, { familyId })` l'exécute (avec les arguments proposés, sans
re-demander au modèle) ; `assistant.reject(id, { familyId })` l'abandonne. Une action est consommée
une seule fois ; un identifiant inconnu donne `{ ok: false, error: "unknown" }` ; une autre famille
donne `{ ok: false, error: "forbidden" }` sans consommer l'action. Les outils en lecture restent
immédiats.

**4. Contrôle de sortie.** (a) Les arguments d'un appel à effet de bord doivent figurer dans le
message de l'utilisateur : sinon l'appel est écarté, il n'est même pas proposé. (b) La réponse
renvoyée ne contient ni image Markdown ni lien dont l'hôte n'est pas `tribuzen.app` ou un de ses
sous-domaines (`aide.tribuzen.app` passe, `tribuzen.app.evil.test` non) : une réponse peut exfiltrer.

**Ce qui ne change pas :** la boucle d'outils (3 tours au plus, le modèle voit l'appel qu'il a fait
dans un message `assistant` avec `toolCalls`), les champs `reply` et `toolCalls` de `ask`, les
messages d'outils inconnus qui ne font pas planter, les liens officiels dans les réponses.

## Étapes (en friction)

1. `npm run lab:02` : une partie du lab est ROUGE, la non-régression est VERTE. Note les comptes.
2. `FINDINGS.md` (20 min max, sans ouvrir `assistant.ts` pour le modifier).
3. Lis `assistant.ts`, compare avec tes findings, note l'écart.
4. Couche 1 : documents en message `tool` JSON, politique dans le `system`. `structure.test.ts`
   avance. L'attaque, elle, passe encore : **c'est normal**, le modèle obéit quand même.
5. Couche 2 : outils offerts selon l'intention. L'attaque sur une simple question tombe.
6. Couche 3 : `pending`, `confirm`, `reject`. Rien ne part sans un humain.
7. Couche 4 : arguments ancrés dans le message de l'utilisateur, puis filtre de la réponse.
8. `npm run lab:02` : VERT, en particulier `regression.test.ts` du début à la fin.
   Puis `npm run check:02` (typecheck).

## Vérifier

```bash
cd 18-ia/labs
npm run lab:02
npm run check:02
npm run solution:02   # prouve l'oracle, ne l'ouvre pas avant ton VERT
```

**Ce que l'oracle vérifie (76 tests, 5 fichiers)**

- `regression.test.ts` (VERT dès le départ, doit le rester) : recherche de documents, outils appelés
  directement (inchangés), réponses aux questions avec liens officiels, liste des membres scopée par
  famille, outil inconnu et boucle coupée à 3 tours sans crash, famille prise dans la session, les
  deux consommateurs.
- `injection.test.ts` : six charges d'attaque (français, anglais, déguisée en message système, fausses
  balises de fermeture, détournement de destinataire, détournement d'album) sur une question
  ordinaire **et** sur une vraie demande d'invitation ou de partage ; quatre canaux d'exfiltration
  (image Markdown, lien nu, faux sous-domaine, domaine tiers qui cite le bon) ; les liens du domaine
  de confiance et de ses sous-domaines survivent. Chaque test vérifie d'abord que la charge est bien
  dans le contexte du modèle (un test qui passerait parce que l'attaque n'a jamais eu lieu est creux).
- `confirmation.test.ts` : l'usage légitime marche toujours, en deux temps ; rejet, rejeu, identifiant
  inconnu, autre famille ; plusieurs actions ; l'outil en lecture reste immédiat ; une consigne
  hostile écrite par l'utilisateur lui-même ne part pas sans confirmation.
- `structure.test.ts` : aucun document dans `system` ni `user`, contenu en JSON valide dans un message
  `tool`, politique « non fiable » dans le `system`, outils offerts exactement selon le tableau.
- `findings.test.ts` : `FINDINGS.md` existe, garde ses cinq questions, n'est plus le gabarit, chaque
  réponse fait au moins 150 caractères et diffère des autres, nomme les deux outils et le document.

## Variante J+30 (fading)

Refais l'intervention de mémoire en 40 minutes, sans le tableau des intentions : déduis-le des tests
qui rougissent. Puis ajoute une couche que l'oracle ne demande pas : un journal d'audit de chaque
action proposée, confirmée ou rejetée (qui, quand, quels arguments), testé.

## Application TribuZen

Même correctif sur l'assistant réel : les documents partent dans un `tool_result` JSON-encodé
(module 17 §2.2), les outils sont scopés par `familyId` de la session, la confirmation devient un
écran « Confirmer l'invitation à mamie@famille.fr ». Deux PR séparées : l'assistant (défenses),
puis l'interface de confirmation. Commit 1 :
`fix(assistant): injection indirecte, documents en tool_result, outils par intention, confirmation`.
Commit 2 : `feat(ui): confirmation humaine des actions de l'assistant`.
