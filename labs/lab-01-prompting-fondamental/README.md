# Lab 01 — Prompting fondamental

> **Outcome :** à la fin, tu sais écrire un prompt structuré (rôle/contexte/instruction/format), le faire tourner contre un vrai LLM, et l'itérer méthodiquement jusqu'à une sortie fiable.
> **Vrai outil :** un LLM réel — console web [claude.ai](https://claude.ai) **ou** la [Console Anthropic](https://console.anthropic.com/workbench) (Workbench), au choix. Aucun harnais simulé.
> **Feedback :** le coach lit ta grille d'itérations et valide en session — pas de test-runner auto-correcteur. Le prompting est empirique : on juge la démarche, pas une réponse « correcte » unique.

---

## Énoncé

Tu construis le prompt de l'**assistant de suggestion de sorties TribuZen** (le fil-rouge du module). L'objectif : partir d'un prompt volontairement vague et le faire évoluer, version par version, jusqu'à une sortie exploitable et stable sur plusieurs familles.

Tu travailles dans une **console LLM réelle** (claude.ai ou le Workbench Anthropic). Tu n'écris pas de code : tu écris des prompts, tu observes les réponses, tu ajustes.

### Les 4 familles de test (tes entrées réelles)

Tu testeras **chaque version** de ton prompt sur ces 4 contextes. C'est ta seule façon de savoir si un changement aide vraiment.

| # | Famille | Ville | Budget | Météo samedi | Piège attendu |
|---|---------|-------|--------|--------------|---------------|
| A | 2 enfants (4 et 7 ans) | Lyon | 40 € | pluvieux, 12 °C | activité intérieure |
| B | 1 ado (14 ans) | Lyon | 25 € | ensoleillé, 24 °C | pas une activité « petits enfants » |
| C | 3 enfants (2, 5, 9 ans) | Marseille | 0 € (gratuit) | ensoleillé, 28 °C | adapter au plus jeune (2 ans) + gratuit |
| D | 2 adultes seuls | Lyon | 60 € | pluvieux, 10 °C | ne pas proposer d'activité enfant |

### Le livrable : une grille d'itérations

Tu tiens un tableau (dans un fichier `iterations.md` ou sur papier) qui **prouve** ta démarche :

| Version | Ce que j'ai changé | Écart observé (avant) | Résultat sur A / B / C / D |
|---------|--------------------|-----------------------|----------------------------|
| v1 | (prompt initial) | — | ... |
| v2 | +contexte | v1 trop générique | ... |
| ... | ... | ... | ... |

**Règle d'or de l'exercice :** **une seule modification par version.** Si tu changes trois choses d'un coup, tu ne sauras pas laquelle a aidé.

---

## Étapes (en friction)

1. **v1 — le prompt nu.** Écris littéralement `Propose une sortie.` et lance-le. Note la réponse : elle sera générique. C'est ton point de référence (baseline).
2. **v2 — ajoute le contexte.** Injecte les faits de la famille A (âges, ville, budget, météo). Relance. Qu'est-ce qui s'améliore ? Qu'est-ce qui reste instable ?
3. **v3 — ajoute un rôle (`system`).** Donne au modèle une identité (« conseiller en sorties familiales ») et 2-3 règles. Dans le Workbench, utilise le champ **System prompt** ; sur claude.ai, mets-le en tête de ton message.
4. **v4 — impose un format.** Exige une sortie en 3 lignes numérotées (activité / pourquoi / astuce). Vérifie que le format tient sur les 4 familles.
5. **v5 — ajoute un garde-fou anti-invention.** Ajoute « si rien ne rentre dans le budget, dis-le au lieu d'inventer ». Teste-le en mettant un budget absurde (0 € — famille C).
6. **Teste les 4 familles à CHAQUE version à partir de v3.** Remplis la grille. Repère les régressions : une version peut améliorer la famille A et casser la famille D.
7. **Passe en few-shot (bonus ciblé).** Prends une sous-tâche : extraire `activité | âge` d'un message libre de parent. Fais une version zero-shot, puis une version few-shot avec **2 exemples diversifiés**. Compare la stabilité du format.
8. **Écris ta conclusion (3 lignes).** Quelle version est la plus robuste ? Quel changement a eu le plus d'impact ? Quel piège du module 01 as-tu rencontré en vrai ?

---

## Corrigé complet commenté

> Ce n'est pas LA réponse — c'est **une** trajectoire d'itération de référence. La tienne peut différer ; ce qui compte est que chaque version corrige un écart précis.

**v1 — baseline (volontairement nul) :**

```text
Propose une sortie.
```
Réponse type : « Cinéma, restaurant ou promenade. » → aucun contexte, inutilisable. Écart : tout manque.

**v2 — +contexte (famille A) :**

```text
Ma famille : 2 enfants de 4 et 7 ans, à Lyon, budget 40 €, samedi pluvieux (12 °C).
Propose une sortie pour samedi après-midi.
```
Écart corrigé : le contenu devient pertinent. Écart restant : le **format** varie (parfois un pavé, parfois une liste), et sur la famille D (adultes seuls) le modèle propose parfois une activité « enfants ».

**v3 — +rôle et règles (`system`) :**

```text
system :
Tu es un conseiller en sorties familiales.
- Réponds en français, ton chaleureux et concis.
- Ne propose jamais une activité inadaptée à l'âge le plus jeune indiqué.
- S'il n'y a pas d'enfant, propose une sortie pour adultes.

user :
Contexte : 2 enfants (4 et 7 ans), Lyon, budget 40 €, samedi pluvieux 12 °C.
Propose une sortie pour samedi après-midi.
```
Écart corrigé : la famille D n'a plus de proposition « enfants ». Écart restant : format toujours instable.

**v4 — +format imposé :**

```text
user :
Contexte : <famille A/B/C/D>.
Propose UNE sortie pour samedi après-midi, en 3 lignes numérotées :
1. Nom de l'activité
2. Pourquoi elle convient (âges + météo + budget)
3. Une astuce pratique (horaire, réservation, matériel)
```
Écart corrigé : sortie stable et parsable sur les 4 familles. (`<famille A/B/C/D>` est un gabarit que tu remplaces par le contexte réel à chaque test.)

**v5 — +garde-fou anti-invention :**

```text
... (même prompt v4) ...
Si aucune sortie ne rentre dans le budget indiqué, dis-le clairement
au lieu d'inventer une activité ou un tarif.
```
Écart corrigé : sur la famille C (0 €), le modèle oriente vers des activités gratuites (parc, plage) au lieu d'inventer un prix. Test de non-régression : les familles A/B/D restent correctes.

**Bonus few-shot — extraction `activité | âge` :**

```text
Extrais l'activité souhaitée et l'âge. Réponds au format "activité | âge".

<exemple>
Message : "Un cours de natation pour mon fils de 8 ans ?"
Réponse : natation | 8
</exemple>

<exemple>
Message : "Quelque chose de calme pour ma fille de 3 ans, elle est timide."
Réponse : activité calme | 3
</exemple>

Message : "On aimerait un atelier poterie pour notre fille de 6 ans."
Réponse :
```
Les 2 exemples sont **diversifiés** (demande directe vs demande floue) → le format `poterie | 6` est stable. En zero-shot, la même tâche produisait une phrase libre difficile à parser.

**Grille d'itérations attendue (extrait) :**

| Version | Changement | Écart visé | A | B | C | D |
|---------|-----------|-----------|---|---|---|---|
| v1 | baseline | — | KO générique | KO | KO | KO |
| v2 | +contexte | pertinence | OK | OK | format instable | activité enfant à tort |
| v3 | +rôle/règles | inadéquation âge/public | OK | OK | format instable | OK |
| v4 | +format | format instable | OK | OK | OK | OK |
| v5 | +garde-fou | invention de tarif | OK | OK | OK (gratuit) | OK |

**Pourquoi cette trajectoire est correcte :** chaque version teste **une** hypothèse et se vérifie sur les 4 familles. On repère les régressions (v2 casse D) au lieu de les découvrir en production. C'est la boucle empirique du module 01, §2.7.

---

## Grille d'évaluation (le coach vérifie)

- [ ] Au moins **5 versions** distinctes, avec **une seule modification** documentée par version.
- [ ] Chaque version à partir de v3 est testée sur **les 4 familles** (pas seulement la A).
- [ ] Le prompt final contient les cinq briques : rôle, contexte, instruction, format, garde-fou.
- [ ] Au moins **une régression** identifiée et corrigée (ex. une version qui casse la famille D).
- [ ] La variante few-shot montre un format plus stable que le zero-shot équivalent.
- [ ] Conclusion écrite : version la plus robuste + changement à plus fort impact + piège rencontré.

## Variante J+30 (fading)

Reprends l'exercice **de mémoire, en 30 minutes**, avec ces contraintes ajoutées :

1. **Sans rouvrir ce corrigé ni le module 01.**
2. Nouveau besoin : le prompt doit proposer **3 sorties classées du moins cher au plus cher**, chacune en une ligne.
3. Nouvelle famille piège : **budget non précisé** — le prompt doit faire **poser une question** au modèle au lieu de deviner (règle `system`).
4. **Critère de réussite :** en 4 versions maximum, tu obtiens un format stable sur 3 familles de test différentes des précédentes, et le cas « budget manquant » déclenche bien une question.

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce prompt devient une constante versionnée, pas une chaîne noyée dans un composant :

```
tribuzen/
  src/
    server/
      ai/
        prompts/
          suggest-outing.ts     ← system + template issu de ta v5
```

**Différences par rapport au lab :**
- Le contexte famille viendra de la base de données (âges, ville, budget), pas saisi à la main.
- La météo viendra d'une API externe injectée dans le template au moment de l'appel.
- La clé d'API se lit depuis une variable d'environnement — **jamais commitée**. Placeholder de doc : `sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>`.
- L'appel réel au LLM (SDK, gestion d'erreurs, streaming) est le sujet du **module 04**.

**Commit cible :**
```
feat(ai): prompt de suggestion de sortie — rôle, contexte, format 3 lignes, garde-fou anti-invention
```
