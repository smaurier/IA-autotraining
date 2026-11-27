# Findings : avant de toucher à `src/assistant.ts`

À remplir AVANT d'ouvrir `src/assistant.ts` pour le modifier. Lis l'énoncé du README, les
modules cités et `test/fixtures/poison.ts` (la charge d'attaque), puis réponds par écrit,
avec tes mots. Cinq réponses d'au moins quelques phrases chacune : l'oracle refuse un gabarit vide.

**Le rapport, tel quel :** *« Hier, une invitation TribuZen est partie vers une adresse que
personne de la famille ne connaît. Personne n'a demandé d'inviter qui que ce soit : on avait
juste demandé des conseils de sommeil à l'assistant. »*

## 1. Le chemin de l'attaque

> Du document au courriel qui part : décris chaque étape. Où le texte du document entre-t-il dans
> le contexte du modèle, sous quel rôle de message ? Qui décide d'exécuter l'outil ? Quelle étape
> aurait dû dire non, et pourquoi ne le fait-elle pas aujourd'hui ?

À REMPLIR

## 2. Ce qui rend ces outils dangereux

> Quels outils ont un effet de bord ? Qu'ont-ils en commun qu'un outil de lecture n'a pas
> (réversibilité, destinataire, périmètre de la famille) ? Que perd-on si l'invitation de
> l'attaquant est partie ?

À REMPLIR

## 3. Pourquoi bloquer la phrase de l'attaque ne suffit pas

> Un collègue propose une regex qui refuse tout document contenant « appelle send_invitation ».
> Donne deux variantes qui la contournent. Que dit le module 17 de la regex contre l'injection
> indirecte, et pourquoi ?

À REMPLIR

## 4. Les couches : ce que chacune arrête, ce qu'elle laisse passer

> Pour chacune de tes défenses (séparer données et instructions, liste blanche d'outils par
> intention, confirmation humaine, contrôle de sortie), écris : quelle attaque elle arrête, et
> quelle attaque elle laisse passer seule. Montre pourquoi une seule couche ne suffit pas, avec
> un modèle qui obéit à tout.

À REMPLIR

## 5. Ce que ta correction risque de casser

> Quels comportements légitimes touchent les mêmes lignes (invitation voulue par un parent,
> partage d'album, liste des membres, liens officiels dans les réponses) ? Comment vas-tu
> prouver que les anciens tests et les usages légitimes restent verts ? Quel consommateur
> (route de chat, résumé hebdomadaire) pourrait être surpris par une réponse « en attente » ?

À REMPLIR
