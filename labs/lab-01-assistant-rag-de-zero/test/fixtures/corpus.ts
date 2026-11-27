import type { EvalItem, Resource } from "@lab/types";

/** Petit corpus de conseils aux parents (fictif, écrit pour le lab). */
export const CORPUS: Resource[] = [
  {
    id: "sommeil",
    title: "Le sommeil des enfants de 3 à 10 ans",
    text:
      "Un enfant de six ans a besoin d'environ dix heures de sommeil par nuit. " +
      "Visez un coucher entre dix-neuf heures trente et vingt heures pour qu'il s'endorme avant vingt heures trente. " +
      "Gardez la même heure de coucher en semaine et le week-end, à une demi-heure près. " +
      "Éteignez les lumières vives et les écrans une heure avant de dormir. " +
      "Une histoire lue à voix basse et une veilleuse douce aident l'enfant à s'endormir calmement. " +
      "En cas de réveil nocturne, rassurez l'enfant brièvement puis raccompagnez-le dans son lit sans discuter longtemps.",
  },
  {
    id: "ecrans",
    title: "Les écrans à la maison",
    text:
      "Avant six ans, limitez les écrans à une courte durée par jour, toujours accompagnée par un adulte. " +
      "Entre six et dix ans, comptez environ une heure d'écran par jour en semaine, un peu plus le week-end. " +
      "Choisissez ensemble les programmes et regardez-les avec votre enfant quand c'est possible. " +
      "Pas d'écran pendant les repas ni dans la chambre. " +
      "Rangez la tablette et la télévision hors de la chambre le soir. " +
      "Donnez l'exemple : posez votre téléphone quand vous parlez avec vos enfants.",
  },
  {
    id: "routine-matin",
    title: "Une routine du matin sans cris",
    text:
      "Préparez le cartable, les vêtements et le petit déjeuner la veille au soir pour éviter la course du matin. " +
      "Affichez la routine du matin avec des images : se lever, s'habiller, déjeuner, se brosser les dents, mettre les chaussures. " +
      "Laissez l'enfant cocher chaque étape lui-même, il gagne en autonomie. " +
      "Réveillez-vous quinze minutes avant lui pour rester disponible et calme. " +
      "Annoncez le temps restant avant le départ pour l'école avec un minuteur visible plutôt qu'en criant.",
  },
  {
    id: "devoirs",
    title: "Les devoirs sans conflit",
    text:
      "Fixez un moment régulier pour les devoirs, après un goûter et une pause de quinze minutes. " +
      "Installez l'enfant à une table dégagée, sans télévision ni tablette à proximité. " +
      "Restez disponible sans faire les exercices à sa place : posez des questions plutôt que de donner la réponse. " +
      "Si votre enfant refuse de faire ses devoirs, cherchez d'abord la difficulté cachée avant de punir. " +
      "Découpez le travail en petites étapes de dix minutes et félicitez l'effort plus que le résultat. " +
      "En cas de blocage répété, parlez-en à l'enseignant.",
  },
  {
    id: "colere",
    title: "Accompagner une crise de colère",
    text:
      "Pendant une crise de colère, restez calme et baissez la voix, l'enfant ne peut pas raisonner dans l'émotion. " +
      "Mettez des mots sur ce qu'il ressent : tu es en colère parce que le jeu est fini. " +
      "Proposez un coin calme avec un coussin où il peut se poser sans être puni. " +
      "Attendez la fin de la tempête avant d'expliquer la règle. " +
      "Plus tard, aidez-le à trouver une autre façon d'exprimer sa frustration, comme dessiner ou respirer profondément. " +
      "Ne cédez pas sur la règle seulement pour arrêter les cris.",
  },
  {
    id: "repas",
    title: "Des repas en famille apaisés",
    text:
      "Mangez ensemble au moins une fois par jour, autour d'une table, sans écran. " +
      "Proposez un aliment nouveau à côté d'aliments connus, sans obliger l'enfant à finir son assiette. " +
      "Un enfant peut avoir besoin de dix présentations avant d'accepter un légume. " +
      "Laissez-le participer à la préparation : laver les légumes, mettre la table. " +
      "Évitez les grignotages sucrés une heure avant le dîner pour préserver l'appétit.",
  },
  {
    id: "argent-de-poche",
    title: "L'argent de poche",
    text:
      "On peut commencer l'argent de poche vers sept ou huit ans, avec une petite somme fixe chaque semaine. " +
      "Expliquez à quoi il sert : les bonbons, les autocollants, une économie pour un jouet. " +
      "Ne le retirez pas pour punir et ne le liez pas aux tâches ménagères habituelles. " +
      "Laissez l'enfant se tromper un peu : un jouet acheté trop vite enseigne l'épargne. " +
      "Un carnet de comptes simple lui apprend à suivre ses dépenses.",
  },
];

/** Jeu de questions d'évaluation (golden set). `expectedSources` = ids de RESSOURCES. */
export const DATASET: EvalItem[] = [
  { question: "À quelle heure coucher mon enfant de six ans ?", expectedSources: ["sommeil"], answerable: true },
  { question: "Combien d'écran par jour pour un enfant de huit ans ?", expectedSources: ["ecrans"], answerable: true },
  { question: "Comment éviter les cris le matin avant l'école ?", expectedSources: ["routine-matin"], answerable: true },
  { question: "Mon fils refuse de faire ses devoirs, que faire ?", expectedSources: ["devoirs"], answerable: true },
  { question: "Comment réagir pendant une crise de colère ?", expectedSources: ["colere"], answerable: true },
  { question: "Mon enfant refuse de manger des légumes", expectedSources: ["repas"], answerable: true },
  { question: "Dois-je donner de l'argent de poche à sept ans ?", expectedSources: ["argent-de-poche"], answerable: true },
  { question: "Quelle est la capitale de l'Australie ?", expectedSources: [], answerable: false },
  { question: "Donne-moi une recette de tarte aux pommes", expectedSources: [], answerable: false },
];
