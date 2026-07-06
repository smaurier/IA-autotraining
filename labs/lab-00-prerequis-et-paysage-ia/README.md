# Lab 00 — Prérequis et paysage IA : audit et cartographie

> **Outcome :** à la fin, tu sais classer des fonctionnalités produit en « LLM direct / embeddings-RAG / pas d'IA », choisir une famille de modèle Claude par cas, et vérifier IDs et prix à la source officielle.
> **Vrai outil :** la doc Anthropic officielle (models overview + pricing) + un tableau d'audit versionné dans le repo. Optionnel : un vrai appel `@anthropic-ai/sdk` pour confirmer que l'environnement répond.
> **Feedback :** le coach valide en session — pas de test-runner auto-correcteur. Un audit se juge sur le **raisonnement**, pas sur un code qui passe.

---

## Énoncé

C'est un lab d'**audit et de cartographie**, pas de code lourd. Le product owner de **TribuZen** te donne le backlog IA ci-dessous. Ta mission : produire un tableau de décision défendable, modèle par modèle, chiffres vérifiés.

### Le backlog à auditer

| # | Fonctionnalité demandée |
| --- | --- |
| F1 | Assistant qui répond en langage naturel : « quelles sorties gratuites ce week-end près de chez nous ? » |
| F2 | Recherche d'activités par le sens : « activité calme pour un enfant de 3 ans » trouve les bonnes fiches sans mot-clé exact |
| F3 | Calcul du budget mensuel de la famille à partir des dépenses saisies |
| F4 | Classer automatiquement 10 000 activités importées dans 8 catégories (sport, culture, nature…) |
| F5 | Rédiger un résumé hebdo personnalisé « votre semaine en famille » à partir des événements du calendrier |
| F6 | Détecter les doublons exacts dans la liste des membres (même e-mail saisi deux fois) |
| F7 | Suggérer proactivement un plan de week-end multi-contraintes (budget, météo, âges des enfants, distance) |

### Livrable attendu

Un fichier `audit.md` dans le dossier du lab, contenant un tableau à **5 colonnes** :

`# | Catégorie | Justification (1 phrase) | Modèle proposé | Coût/latence estimés`

où **Catégorie** ∈ { `LLM direct`, `Embeddings / RAG`, `Pas d'IA` } et **Modèle proposé** est une famille Claude réelle (avec son ID API vérifié) — ou « — » pour « pas d'IA ».

**Contrainte de vérification :** les IDs, prix et fenêtres de contexte que tu cites doivent être **vérifiés à la source** (voir étapes). Pas de chiffre de mémoire.

---

## Étapes (en friction)

1. **Vérifie la source, d'abord.** Ouvre la doc Anthropic « models overview » (`platform.claude.com/docs` → About Claude → Models → Overview) et la page Pricing. Relève, dans un bloc de notes, pour chaque famille actuelle : nom, **ID API exact**, context window, prix input/output par Mtok. Note la **date** de consultation — ces chiffres périment.
2. **Classe chaque ligne F1-F7** avec l'arbre de décision du module (§2.6) : *déterministe/calculable ?* → si oui, `Pas d'IA`. Sinon, *langage naturel ?* puis *faut-il de la proximité de sens (recherche sans mot-clé) ?* → `Embeddings / RAG`, sinon `LLM direct`.
3. **Pour chaque ligne « IA », choisis un modèle** par le triplet **précision / latence / coût**. Un assistant temps réel ≠ un batch de classification ≠ un agent multi-contraintes.
4. **Écris la justification en UNE phrase** par ligne. Si tu ne peux pas justifier en une phrase, le classement est probablement flou.
5. **Piège volontaire :** au moins deux lignes ne sont **pas** des problèmes d'IA. Trouve-les et dis *pourquoi le code déterministe est supérieur* (exact, gratuit, testable).
6. **(Optionnel, si clé dispo)** Fais un appel `hello` réel avec `claude-opus-4-8` (cf. module §3, Exemple 2) pour confirmer que ton environnement répond, et lis le décompte `usage` de tokens.
7. **Auto-critique J+0 :** relis ton tableau et demande-toi pour chaque ligne « IA » : *qu'est-ce qui casse si le modèle hallucine ici ?* Ajoute une colonne mentale « risque ».

---

## Corrigé complet commenté

Corrigé de référence (les chiffres sont ceux vérifiés en **juillet 2026** ; re-vérifie-les à ta date).

```md
<!-- audit.md — corrigé de référence, TribuZen backlog IA -->
<!-- Sources : doc Anthropic models overview + pricing, consultées le 2026-07 -->

| #  | Catégorie          | Justification (1 phrase)                                                                 | Modèle proposé              | Coût/latence estimés |
|----|--------------------|------------------------------------------------------------------------------------------|-----------------------------|----------------------|
| F1 | LLM direct         | Langage naturel en E/S, mais faits récents → LLM + contexte fourni (liste des sorties).  | claude-sonnet-5             | 3 $/15 $ Mtok, latence faible |
| F2 | Embeddings / RAG   | L'utilisateur ne tape pas les mots-clés exacts → recherche par proximité de sens.        | modèle d'embeddings + LLM   | coût embeddings faible, index à héberger |
| F3 | Pas d'IA           | Total déterministe sur des montants saisis : un reduce est exact, gratuit, testable.     | —                           | 0 $, instantané       |
| F4 | LLM direct (batch) | Classification de langage à gros volume → le moins cher/plus rapide suffit.              | claude-haiku-4-5            | 1 $/5 $ Mtok, le plus rapide |
| F5 | LLM direct         | Génération de langage à partir de données fournies (le calendrier) → transformation.     | claude-sonnet-5             | 3 $/15 $ Mtok         |
| F6 | Pas d'IA           | « Même e-mail saisi deux fois » = égalité stricte → un Set/dédoublonnage, pas un LLM.    | —                           | 0 $, instantané       |
| F7 | LLM direct (agent) | Planification multi-contraintes avec outils/étapes → cas agentique complexe.             | claude-opus-4-8             | 5 $/25 $ Mtok, plus lent |
```

**Pourquoi ce corrigé est correct :**

- **F3 et F6 ne sont pas de l'IA.** F3 est une somme (`reduce`), F6 une égalité stricte (`Set` sur les e-mails). Un LLM y serait plus lent, plus cher, et *parfois faux* — le pire des cas car le bug est intermittent. Repérer ces deux lignes est le cœur du lab.
- **F2 est le seul cas embeddings.** « calme pour un enfant de 3 ans » ne matche aucun mot-clé exact des fiches ; il faut comparer le **sens** → vecteurs (base du RAG, modules 13-15). Le LLM seul ne suffit pas.
- **F1 vs F4 vs F7 : même catégorie, modèles différents.** F1 est conversationnel temps réel (Sonnet 5, équilibre). F4 est un batch massif de classification (Haiku 4.5, le moins cher et le plus rapide). F7 est agentique multi-contraintes (Opus 4.8, capacité maximale justifiée). Le choix vient du **triplet précision/latence/coût**, pas d'un « meilleur modèle » absolu.
- **F1 et F5 fournissent les faits au LLM** (sorties, calendrier) au lieu de lui faire confiance de mémoire — c'est la parade anti-hallucination du module.

> Note : les IDs et prix ci-dessus sont **datés**. Un corrigé qui recopie ces chiffres sans les re-vérifier à la source aurait échoué le critère de vérification de ce lab.

---

## Variante J+30 (fading)

**Même exercice, contraintes ajoutées, sans rouvrir ce corrigé ni le module :**

1. On te donne un **budget mensuel plafonné à 50 $ d'API** pour F1 + F4 + F5 combinés. Refais les choix de modèle en **justifiant par une estimation de volume** (nb d'appels × tokens moyens × prix). Certains choix « idéaux » deviennent-ils trop chers ?
2. Ajoute une colonne **« que se passe-t-il si le modèle hallucine ? »** pour chaque ligne IA, et propose une **parade** (contexte fourni, validation déterministe en aval, `temperature: 0`…).
3. **En 20 minutes**, chiffres re-vérifiés à la source du jour.

**Critère de réussite :** F3 et F6 restent hors IA, F2 reste le seul embeddings, et chaque choix de modèle est justifié par un chiffre (pas par une intuition).

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, cet audit devient le **document d'architecture IA** qui pilote les modules suivants :

```text
tribuzen/
  docs/
    ai-architecture.md   ← ce tableau d'audit, tenu à jour
  src/
    ai/client.ts          ← modèle par défaut décidé ici (Opus 4.8)
    budget/budget.ts       ← F3 : code déterministe, PAS d'IA
    members/dedupe.ts      ← F6 : Set, PAS d'IA
```

**Différences par rapport au lab :** en vrai produit, l'audit est **vivant** — il est relu à chaque nouveau modèle publié par Anthropic et à chaque changement de prix, car un choix optimal aujourd'hui peut devenir sous-optimal dans 3 mois.

**Commit cible :**

```text
docs(ai): cartographie des usages IA TribuZen (LLM / embeddings / hors-IA) + choix modèles
```
