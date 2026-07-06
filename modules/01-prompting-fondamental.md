---
titre: Prompting fondamental
cours: 18-ia
notions: [anatomie d'un prompt, rôle system, contexte, instruction, exemples, "zero-shot vs few-shot", "clarté (golden rule Anthropic)", spécificité, "itération empirique", délimiteurs, pièges de prompt]
outcomes:
  - sait décomposer un prompt en rôle, contexte, instruction, exemples et format de sortie
  - sait choisir entre zero-shot et few-shot selon la tâche
  - sait transformer un prompt vague en prompt clair, spécifique et contextualisé
  - sait itérer un prompt en observant les écarts entre sortie attendue et obtenue
  - connaît 6 pièges de prompting courants et sait les corriger
prerequis: [00-prerequis-et-paysage-ia]
next: 02-prompting-avance
libs: []
tribuzen: assistant TribuZen — prompt qui suggère une sortie famille à partir du contexte (âges, budget, météo, ville)
last-reviewed: 2026-07
---

# Prompting fondamental

> **Outcomes — tu sauras FAIRE :** décomposer un prompt en rôle/contexte/instruction/exemples/format, choisir zero-shot ou few-shot, transformer un prompt vague en prompt clair, itérer un prompt en mesurant l'écart attendu/obtenu.
> **Difficulté :** :star::star:
>
> **Portée :** ce module couvre les **fondations** du prompting — anatomie, zero/few-shot, clarté, itération, pièges. Le chain-of-thought, la sortie structurée (JSON/prefill), la température et le prompt caching sont vus au **module 02 (prompting avancé)**. L'appel API complet (SDK, streaming, coûts) est le **module 04**.

## 1. Cas concret d'abord

Tu construis l'assistant TribuZen : l'utilisateur clique « Propose-moi une sortie ce week-end » et l'app interroge un LLM. Un collègue a écrit ce premier prompt :

```text
Propose une sortie.
```

Le modèle répond quelque chose de générique : « Vous pourriez aller au cinéma, au restaurant ou faire une promenade. » Inutilisable : il ne connaît ni la famille, ni le budget, ni la météo, ni la ville.

Voici le **même besoin**, exprimé comme un vrai prompt structuré :

```text
Tu es un conseiller en sorties familiales. Tu connais les activités adaptées aux
enfants selon leur âge et la météo.

Contexte de la famille :
- 2 adultes, 2 enfants (4 ans et 7 ans)
- Ville : Lyon
- Budget : 40 € maximum
- Météo prévue samedi : pluvieux, 12 °C

Propose UNE sortie pour samedi après-midi. Réponds en 3 lignes maximum :
1. Le nom de l'activité
2. Pourquoi elle convient à cette famille (âges + météo + budget)
3. Une astuce pratique (horaire, réservation, matériel)

Si aucune sortie ne rentre dans le budget, dis-le clairement au lieu d'inventer.
```

Le résultat devient exploitable et adapté. La différence n'est pas le modèle : c'est le prompt. Ce module te donne la grille pour passer systématiquement du premier au second.

**Ce qui a changé, ligne par ligne :** un *rôle* (« conseiller en sorties familiales »), du *contexte* (âges, ville, budget, météo), une *instruction* précise (une sortie, 3 lignes numérotées), un *format* de sortie, et un *garde-fou* contre l'invention. Ce sont les cinq briques que la théorie ci-dessous détaille.

---

## 2. Théorie complète, concise

### 2.1 Qu'est-ce qu'un prompt ?

Un prompt est l'ensemble du texte que tu envoies au modèle pour obtenir une réponse. C'est ton unique interface avec le LLM : il ne « connaît » ni ton projet, ni ton utilisateur, ni tes conventions. Tout ce qu'il sait de ta tâche, tu dois le lui écrire.

> **Analogie officielle Anthropic :** traite Claude comme *un employé brillant mais nouveau*, qui ne connaît rien de tes normes ni de ton workflow. Plus tu expliques précisément ce que tu veux, meilleur est le résultat. (source : docs.anthropic.com, « Be clear and direct »)

### 2.2 L'anatomie d'un prompt : cinq briques

Un prompt efficace se décompose presque toujours en cinq éléments. Ils ne sont pas tous obligatoires, mais les nommer t'aide à diagnostiquer ce qui manque.

| Brique | Rôle | Exemple (TribuZen) |
|--------|------|--------------------|
| **Rôle** | Qui parle, quelle expertise, quel ton | « Tu es un conseiller en sorties familiales » |
| **Contexte** | Les faits dont dépend la réponse | âges des enfants, budget, météo, ville |
| **Instruction** | La tâche exacte à accomplir | « Propose UNE sortie pour samedi après-midi » |
| **Exemples** | Des cas résolus qui montrent le comportement attendu | *(optionnel — voir few-shot §2.4)* |
| **Format** | La forme de la sortie | « Réponds en 3 lignes numérotées » |

### 2.3 Le rôle : le message `system`

Dans l'API des LLM conversationnels, on sépare le **rôle/comportement global** (message `system`) des **demandes ponctuelles** (messages `user`). Le `system` définit *qui* est le modèle et *quelles règles* il suit pendant toute la conversation.

```text
system : Tu es un conseiller en sorties familiales pour l'app TribuZen.
         - Tu réponds en français, ton chaleureux mais concis.
         - Tu ne proposes que des activités adaptées à l'âge indiqué.
         - Si tu manques d'information, tu poses UNE question au lieu de deviner.

user   : Propose une sortie samedi. Famille : 2 enfants (4 et 7 ans), Lyon, budget 40 €.
```

Le `system` est ta **fondation** : il vaut la peine d'y investir du temps, car il s'applique à chaque échange sans être répété dans chaque message `user`.

### 2.4 Zero-shot vs few-shot

**Zero-shot** : tu donnes l'instruction sans aucun exemple. Le modèle s'appuie uniquement sur son entraînement. Idéal pour les tâches simples et non ambiguës.

```text
Classe le sentiment de cet avis comme "positif", "négatif" ou "neutre" :
"L'accueil au parc était horrible, on a perdu notre après-midi."
```

**Few-shot (ou multishot)** : tu fournis quelques exemples résolus *avant* la vraie question. Le modèle imite le format et les nuances que tu montres. Utile quand la sortie doit suivre un format précis ou capter des cas subtils.

```text
Classe le sentiment. Exemples :

<exemple>
Avis : "Super parc, les enfants ont adoré !"
Sentiment : positif
</exemple>

<exemple>
Avis : "Bof, sans plus, il pleuvait."
Sentiment : neutre
</exemple>

<exemple>
Avis : "Pas mal du tout, agréablement surpris par les tarifs."
Sentiment : positif
</exemple>

Avis : "L'accueil était horrible, on a perdu notre après-midi."
Sentiment :
```

La doc Anthropic recommande d'**envelopper chaque exemple dans une balise `<exemple>`** (plusieurs dans `<exemples>`) pour que le modèle les distingue des instructions, et d'inclure **3 à 5 exemples** pour un résultat optimal. Trois critères font un bon jeu d'exemples :

- **Pertinents** : ils reflètent ton cas d'usage réel.
- **Diversifiés** : ils couvrent les cas limites, pour que le modèle ne capte pas un motif involontaire (ex. « tout est positif »).
- **Structurés** : balisés, pour être séparés des consignes.

**Règle empirique :** commence en zero-shot. Si le résultat n'est pas satisfaisant, ajoute 2-3 exemples diversifiés. Si ça ne suffit toujours pas, améliore le `system`.

### 2.5 La clarté : la règle d'or

> **Golden rule (Anthropic) :** montre ton prompt à un collègue qui a peu de contexte sur la tâche, et demande-lui de l'exécuter. S'il est perdu, le modèle le sera aussi.

Trois leviers concrets de clarté :

1. **Être spécifique sur la sortie et les contraintes.** « Fais un résumé » → « Résume en 3 puces de 15 mots maximum, sans introduction ».
2. **Donner la *motivation* derrière une consigne.** Le modèle généralise mieux quand il comprend *pourquoi*. Exemple de la doc : au lieu de « N'utilise JAMAIS de points de suspension », écrire « Ta réponse sera lue par une synthèse vocale qui ne sait pas prononcer les points de suspension, donc n'en utilise jamais. »
3. **Donner les étapes en liste numérotée** quand l'ordre ou la complétude compte.

### 2.6 Les délimiteurs

Quand un prompt mélange instructions, données et exemples, des **délimiteurs** évitent que le modèle confonde tout. La doc Anthropic recommande les balises façon XML (`<contexte>`, `<instructions>`, `<donnees>`), avec des noms cohérents.

```text
Tu es un traducteur technique.

<texte_source>
Family outings should match the kids' age and the weather.
</texte_source>

<consignes>
- Traduis en français.
- Garde un ton naturel, pas mot à mot.
</consignes>
```

### 2.7 L'itération : le prompting est empirique

Un prompt ne se « pense » pas parfait du premier coup : il se **mesure et s'ajuste**. La boucle :

1. Écris une première version (zero-shot, la plus simple).
2. Exécute sur 3-5 entrées réelles et variées.
3. Compare la sortie *obtenue* à la sortie *attendue* : qu'est-ce qui cloche (format ? ton ? oubli ? invention ?).
4. Ajoute **une seule** modification qui cible l'écart observé (une contrainte, un exemple, une règle `system`).
5. Recommence jusqu'à ce que ce soit fiable sur toutes les entrées de test.

Changer plusieurs choses à la fois t'empêche de savoir *laquelle* a aidé. Une modification = une hypothèse testée.

---

## 3. Worked examples

### Exemple 1 — Transformer un prompt vague en prompt structuré (TribuZen)

**Point de départ (vague) :**

```text
Propose une activité pour ma famille.
```

**Diagnostic avec la grille §2.2 :** pas de rôle, pas de contexte (âges ? budget ? ville ?), instruction floue (combien ? quand ?), pas de format, aucun garde-fou.

**Itération 1 — ajouter contexte + instruction précise :**

```text
Ma famille : 2 enfants de 4 et 7 ans, à Lyon, budget 40 €.
Propose UNE activité pour samedi après-midi.
```

Mieux, mais le format varie d'un appel à l'autre (parfois un paragraphe, parfois une liste).

**Itération 2 — ajouter rôle + format + garde-fou :**

```text
Tu es un conseiller en sorties familiales.

Contexte :
- 2 enfants (4 et 7 ans), Lyon
- Budget : 40 € maximum
- Météo samedi : pluvieux, 12 °C

Propose UNE sortie pour samedi après-midi, en 3 lignes numérotées :
1. Nom de l'activité
2. Pourquoi elle convient (âges + météo + budget)
3. Une astuce pratique

Si rien ne rentre dans le budget, dis-le au lieu d'inventer.
```

Chaque itération corrige **un** écart observé : d'abord le manque de contexte, puis l'instabilité du format. C'est la boucle §2.7 appliquée.

### Exemple 2 — Zero-shot puis few-shot pour un format stable

Tâche : extraire, d'un message libre d'un parent, l'activité souhaitée et l'âge concerné.

**Zero-shot :**

```text
Extrais l'activité souhaitée et l'âge de l'enfant de ce message :
"On aimerait trouver un atelier poterie pour notre fille de 6 ans."
```

Le modèle répond correctement, mais dans une forme imprévisible (« L'activité est la poterie, l'enfant a 6 ans »). Difficile à parser dans le code.

**Few-shot — on impose le format par l'exemple :**

```text
Extrais l'activité et l'âge. Réponds au format "activité | âge".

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

Les deux exemples sont **diversifiés** (une demande directe, une demande floue avec nuance) : le modèle apprend à normaliser sans sur-apprendre un motif unique. La sortie devient `poterie | 6`, directement exploitable.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Le prompt vague

```text
❌ Aide-moi avec ma sortie.
```

Le modèle ne sait ni où, ni pour qui, ni avec quel budget. Correctif : appliquer la grille §2.2 (rôle + contexte + instruction + format).

### PIÈGE #2 — Le prompt contradictoire

```text
❌ Explique en détail les activités Montessori.
   Sois très bref, 2 phrases maximum.
   Donne 5 exemples détaillés.
```

« En détail » + « 2 phrases » + « 5 exemples détaillés » est impossible à satisfaire. Le modèle tranche arbitrairement. Correctif : choisir une direction cohérente (« Donne 3 exemples, une phrase chacun »).

### PIÈGE #3 — Le prompt gonflé (prompt bloat)

```text
❌ Tu es un expert. Réponds en expert. En tant qu'expert, tu dois...
   N'oublie pas que tu es un expert.
```

Répéter la même consigne ne la renforce pas et gaspille des tokens. Correctif : dire la chose **une fois**, clairement (« Tu es un conseiller senior en activités familiales. Réponds de façon concise. »).

### PIÈGE #4 — Menacer ou supplier le modèle

```text
❌ Si tu te trompes, je vais me faire virer !!!
```

Le modèle n'a pas de notion de conséquence : la menace n'améliore rien. Correctif : exprimer l'attente factuellement (« Si tu n'es pas sûr à 90 %, dis-le explicitement »).

### PIÈGE #5 — Demander des faits sans autoriser le « je ne sais pas »

```text
❌ Quel est le tarif exact du parc Tête d'Or pour un enfant de 6 ans ?
```

Si le modèle ignore ce fait, il risque d'**inventer** un chiffre plausible (hallucination). Correctif : ouvrir explicitement la porte de sortie.

```text
✅ Quel est le tarif du parc Tête d'Or pour un enfant de 6 ans ?
   Si tu n'as pas cette information à jour, dis-le clairement plutôt que d'estimer.
```

### PIÈGE #6 — Few-shot non diversifié

```text
❌ Exemples : "Génial !" → positif  /  "Super !" → positif  /  "Top !" → positif
```

Tous les exemples pointent dans la même direction : le modèle en déduit que *tout* est positif et se trompe sur un avis négatif. Correctif : varier les classes et inclure un cas limite (négation, sentiment mitigé). Un exemple ambigu bien choisi vaut plus que trois exemples redondants.

---

## 5. Ancrage TribuZen

Le premier usage IA de TribuZen est l'**assistant de suggestion de sorties**. Il repose entièrement sur un prompt bien construit, avant même toute logique d'API avancée.

```text
system :
Tu es le conseiller sorties de TribuZen. Tu proposes des activités familiales
adaptées à l'âge des enfants, à la météo, au budget et à la ville.
Règles :
- Français, ton chaleureux et concis.
- Une seule suggestion par réponse, sauf demande explicite de plusieurs.
- Jamais d'activité inadaptée à l'âge le plus jeune indiqué.
- Si une info manque (budget, ville, âges), pose UNE question au lieu de deviner.
- Ne jamais inventer un tarif ou un horaire précis : rester sur des fourchettes prudentes.

user :
Contexte : 2 enfants (4 et 7 ans), Lyon, budget 40 €, samedi pluvieux 12 °C.
Propose une sortie pour samedi après-midi (3 lignes : activité / pourquoi / astuce).
```

Ce prompt vit dans le code TribuZen comme une **constante versionnée**, pas une chaîne noyée dans un composant — parce qu'on l'itère (§2.7) au fil des retours utilisateurs.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      ai/
        prompts/
          suggest-outing.ts     ← system + template du prompt de suggestion
        client.ts               ← appel LLM (module 04)
```

> La clé d'API se lit depuis une variable d'environnement, **jamais** en dur : placeholder de doc `sk-ant-<CLE-EXEMPLE-NE-JAMAIS-COMMITTER>`. On voit l'appel réel au module 04.

---

## 6. Points clés

1. Un prompt se décompose en cinq briques : **rôle, contexte, instruction, exemples, format** — nommer la brique manquante = diagnostiquer le prompt.
2. Le message **`system`** porte le rôle et les règles globales ; les messages **`user`** portent les demandes ponctuelles.
3. **Zero-shot d'abord** ; passer au **few-shot** (3-5 exemples pertinents, diversifiés, balisés) seulement si le format ou les nuances l'exigent.
4. **Golden rule de la clarté** : si un collègue peu informé serait perdu, le modèle le sera aussi.
5. Donner la **motivation** derrière une consigne : le modèle généralise mieux quand il comprend le *pourquoi*.
6. Le prompting est **empirique** : itérer une modification à la fois en mesurant l'écart attendu/obtenu.
7. Autoriser explicitement le « je ne sais pas » réduit les **hallucinations** sur les faits incertains.
8. Les exemples few-shot doivent être **diversifiés** : des exemples redondants apprennent un mauvais motif au modèle.

---

## 7. Seeds Anki

```
Quelles sont les cinq briques d'un prompt bien construit ?|Rôle (qui/expertise), Contexte (les faits utiles), Instruction (la tâche exacte), Exemples (optionnels, few-shot), Format (la forme de la sortie).
À quoi sert le message system par rapport au message user ?|Le system porte le rôle et les règles globales valables toute la conversation ; le user porte les demandes ponctuelles. Le system est la fondation, on n'a pas à le répéter dans chaque message.
Quand préférer le few-shot au zero-shot ?|Zero-shot d'abord (simple, moins de tokens). Few-shot quand la sortie doit suivre un format précis ou capter des nuances subtiles : 3-5 exemples pertinents, diversifiés, balisés (<exemple>).
Quelle est la "golden rule" de la clarté selon Anthropic ?|Montre ton prompt à un collègue peu informé et demande-lui de l'exécuter. S'il est perdu, le modèle le sera aussi. Traite le modèle comme un employé brillant mais nouveau.
Pourquoi donner la motivation derrière une consigne améliore la réponse ?|Le modèle généralise mieux quand il comprend le pourquoi. Ex : "n'utilise pas de points de suspension CAR une synthèse vocale ne sait pas les prononcer" marche mieux que l'interdiction sèche.
En quoi le prompting est-il empirique ?|On n'écrit pas un prompt parfait du premier coup : on l'exécute sur des entrées réelles, on compare obtenu vs attendu, et on modifie UNE chose à la fois pour isoler ce qui aide.
Comment réduire le risque d'hallucination sur un fait incertain ?|Autoriser explicitement le modèle à dire qu'il ne sait pas ("si tu n'as pas cette info, dis-le au lieu d'estimer") plutôt que de le forcer à produire une réponse.
Pourquoi un jeu d'exemples few-shot non diversifié est-il dangereux ?|Si tous les exemples pointent dans la même direction, le modèle apprend un motif involontaire (ex : "tout est positif") et se trompe. Il faut varier les classes et inclure un cas limite.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-01-prompting-fondamental/README.md`. Tu écris et itères de vrais prompts contre un LLM réel (console web ou API), tu notes chaque version avec une grille, et le coach valide en session. Pas de harnais auto-correcteur — le feedback est humain.
