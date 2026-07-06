# Lab 03 — Piloter un assistant de code sur une vraie tâche

> **Outcome :** à la fin, tu sais cadrer et piloter un assistant de code (Claude Code, Copilot ou Cursor) sur une tâche réelle de ton dépôt, de bout en bout — fichier de règles + explore-plan-code-commit + un cycle TDD — et juger la qualité du résultat.
> **Vrai outil :** un assistant de code réel installé sur ta machine — **Claude Code** (`claude` en terminal, recommandé) ou GitHub Copilot (agent mode) ou Cursor (Composer) — sur un **vrai** dépôt git avec un vrai test-runner (Vitest / Jest / pytest / vue-tsc).
> **Feedback :** le coach valide en session — pas de test-runner auto-correcteur du lab. C'est TON test-runner de projet qui sert d'oracle sur la tâche.

---

## Énoncé

Tu vas déléguer une **petite feature réelle et vérifiable** à un assistant de code, en appliquant le module : fichier de règles, workflow explore-plan-code-commit, et un cycle TDD (RED → GREEN → REFACTOR). L'objectif n'est pas « que ça marche » (l'IA y arrivera), mais que **tu pilotes** — que tu saches cadrer, vérifier, et rejeter ce qui ne va pas.

**Choix de la tâche.** Prends une tâche à toi, ou à défaut celle-ci sur le fil-rouge **TribuZen** (repo `smaurier/tribuzen`, ou un mini-repo vierge que tu crées pour le lab) :

> Ajouter une fonction pure `nextFamilyEventDate(events, from)` qui retourne la date du prochain événement familial **à venir** (strictement après `from`), ou `null` si aucun. Les événements sont `{ id: string; date: string /* ISO */ }`. Doit gérer : liste vide, tous passés, événements non triés, date exactement égale à `from` (exclue).

**Contraintes de pilotage (non négociables) :**

1. Tu commences par écrire (ou faire écrire puis **relire**) un `CLAUDE.md` (ou `.cursor/rules` / `AGENTS.md` selon ton outil) — court, uniquement l'utile.
2. Tu passes par une phase **explore + plan** avant toute écriture de code.
3. Tu imposes le **TDD** : le test échoue d'abord, puis l'implémentation, puis le vert via `run` du test-runner.
4. Tu ne merges rien que tu ne comprends pas ligne à ligne.

**Pas de gap-fill.** Tu conduis une vraie session avec un vrai outil ; le livrable est le **diff commité** + tes notes de pilotage.

### Starter minimal

```bash
# 1. Un dépôt git réel (le tien, ou un bac à sable)
mkdir tribuzen-lab && cd tribuzen-lab && git init
pnpm init && pnpm add -D vitest typescript
# 2. Lance ton assistant à la racine du repo
claude          # ou : ouvre Cursor / VS Code + Copilot agent
# 3. Génère un starter de règles, puis TAILLE-LE à la main
> /init         # Claude Code : propose un CLAUDE.md — tu le relis et le coupes
```

---

## Étapes (en friction)

1. **Écris le fichier de règles.** `CLAUDE.md` avec : commande de test (`pnpm test`), commande de typecheck, convention « fonctions pures dans `src/domain/`, test colocalisé », et la règle « n'ajoute aucune dépendance sans demander ». Applique le test « si je retire cette ligne, l'agent se trompe-t-il ? » à chaque ligne.
2. **Explore (plan mode).** Demande à l'agent de lire le dossier cible et de te dire où placer la fonction et son test — **sans écrire de code**. En Claude Code : plan mode. En Cursor/Copilot : demande explicitement un plan d'abord.
3. **Fais produire un plan** listant fichiers touchés + cas de test. Relis-le, corrige-le (il manquera au moins un cas limite).
4. **RED.** Fais écrire le test *seul*, avec les 4 cas limites de l'énoncé. Lance ton test-runner et **observe l'échec** (fonction introuvable). Ne passe pas tant que tu n'as pas vu le rouge.
5. **GREEN.** Fais implémenter la fonction pour passer le test. Exige que l'agent **relance les tests lui-même** et itère jusqu'au vert. Interdiction d'ajouter une dépendance (une lib de dates, par exemple).
6. **Détecte une hallucination volontairement.** Relis le diff : y a-t-il un import inexistant ? une méthode inventée ? Si l'agent en a produit une, note-la ; sinon, vérifie quand même `git diff package.json` (aucune dépendance ajoutée).
7. **Revue en contexte frais.** Ouvre une **nouvelle** session (ou un subagent) et demande une revue du diff : « bugs et cas limites, pas le style ». Applique ce qui touche la correction.
8. **Commit.** Message descriptif. Note dans un fichier `PILOTAGE.md` (2-3 lignes) : ce que tu as dû corriger dans le plan, et une hallucination/dérive que tu as rattrapée.

---

## Grille d'auto-évaluation

Coche honnêtement avant le débrief coach :

- [ ] Mon `CLAUDE.md` tient en < 25 lignes et chaque ligne évite une erreur concrète.
- [ ] J'ai vu le **rouge** avant le vert (TDD réel, pas test écrit après coup).
- [ ] Les 4 cas limites (vide, tous passés, non triés, égal à `from`) sont testés.
- [ ] Aucune dépendance ajoutée (`git diff package.json` vide).
- [ ] J'ai fait une revue en **contexte frais** et su décider quoi garder/ignorer.
- [ ] Je peux expliquer **chaque ligne** de l'implémentation sans l'aide de l'IA.
- [ ] `PILOTAGE.md` documente une correction de plan + une dérive rattrapée.

---

## Débrief coach (obligatoire, ≥ 3 questions)

À traiter à voix haute avec le coach — c'est le cœur du lab, pas la feature :

1. **Cadrage :** montre ton `CLAUDE.md`. Quelle ligne as-tu coupée et pourquoi ? Quelle ligne, si tu la retirais, ferait échouer l'agent ?
2. **Paradigme :** cette tâche, l'aurais-tu faite plus vite en completion inline (Tab) qu'en agent ? Où est la frontière pour toi ?
3. **Vérification :** qu'est-ce qui a *réellement* attrapé les erreurs de l'agent — ta relecture, le typecheck, ou le test ? Qu'aurait laissé passer chacun seul ?
4. **Dérive :** raconte l'hallucination ou l'écart que tu as rattrapé. Comment l'aurais-tu ratée si tu avais mergé sans relire ?
5. **Règle d'or :** y a-t-il une ligne du diff que tu as acceptée sans totalement comprendre ? (Réponse honnête — c'est là qu'est l'apprentissage.)

---

## Variante J+30 (fading)

Reprends une tâche **de complexité équivalente** sur ton vrai projet, **en 30 minutes chrono**, avec les contraintes ajoutées :

1. **Sans plan mode explicite** : cadre si bien ton prompt initial (contexte `@fichiers` + contraintes + boucle de vérif TDD dans le *même* message) que l'agent produit le bon plan implicite.
2. **Ajoute un hook** (Claude Code) ou une règle stricte qui lance le typecheck/lint après chaque édition — la vérification devient déterministe, plus seulement demandée.
3. **Interdis-toi** de corriger l'agent plus de deux fois : à la 3ᵉ dérive, `/clear` et réécris un meilleur prompt unique.

**Critère de réussite :** feature commitée, tests verts, zéro dépendance surprise, et tu tiens les 30 min sans dépasser deux corrections par prompt.

---

## Application TribuZen

Dans `smaurier/tribuzen`, ce lab pose deux artefacts durables :

```
tribuzen/
  CLAUDE.md               ← le fichier de règles que tu réutiliseras à CHAQUE session
  src/
    domain/
      calendar.ts         ← nextFamilyEventDate (ou ta feature)
      calendar.spec.ts    ← le test rouge qui a piloté l'implémentation
```

- Le `CLAUDE.md` n'est pas jetable : il sert d'infrastructure pour tous les modules suivants (04-API, 05-MCP…). Affine-le à chaque friction rencontrée.
- Le miroir `.github/copilot-instructions.md` (ou `AGENTS.md`) rend le dépôt pilotable par tes futurs collaborateurs sous un autre outil.

**Commit cible :**
```
feat(domain): nextFamilyEventDate — prochain événement familial (TDD, pilotage IA cadré)
```

> Clé API : ce lab n'appelle **aucune** API programmatiquement (l'assistant gère son auth). Si tu configures un MCP ou un provider tiers, mets la clé dans une variable d'environnement — jamais dans un fichier commité. Placeholder de doc uniquement : `sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>`.
