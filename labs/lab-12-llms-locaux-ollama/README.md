# Lab 12 — Un LLM local avec Ollama, appelé en TypeScript

> **Outcome :** à la fin, tu sais installer Ollama, faire tourner un **modèle ouvert en local**, et l'appeler en TypeScript via l'API REST (`/api/generate` ou `/api/chat`) pour une **tâche TribuZen** — le tout **100 % en local**, aucune donnée famille ne quitte la machine.
> **Vrai outil :** Ollama (runtime local réel) + Node 20+ (`fetch` natif, `tsx` pour lancer). Zéro harnais simulé, zéro mock.
> **Feedback :** le coach valide en session (exécution réelle observée : le modèle tourne, la réponse s'affiche) — pas de test-runner auto-correcteur.

---

## Énoncé

Tu construis `journal-local.ts`, la brique **privacy** de TribuZen : résumer et classer les notes du **journal de famille** (données santé/émotionnelles de mineurs) **sans jamais les envoyer à un cloud**. Tout passe par un LLM local servi par Ollama.

Cahier des charges **exact** :

1. **Installer Ollama** et **pull** un modèle ouvert adapté à ta machine (petit modèle si pas de GPU costaud, ex. `llama3.2:3b` ou `qwen2.5:7b` — vérifie le tag sur `ollama.com/library`).
2. Écrire une fonction `summarizeWeek(notes)` qui appelle **`/api/chat`** (system + user), `stream: false`, et renvoie `data.message.content`.
3. Écrire une fonction `classifyNote(text)` qui appelle **`/api/generate`** avec `format: 'json'` et `temperature: 0`, puis `JSON.parse` la réponse pour en tirer une catégorie (`sante` / `logistique` / `emotionnel`).
4. Vérifier qu'**aucune requête ne sort** vers Internet (tout est sur `localhost:11434`).
5. **Bonus arbitrage** : ajouter un commentaire `// LOCAL car ...` justifiant pourquoi cette tâche va au local plutôt que sur Claude.

**Pré-requis d'environnement :**

```bash
# 1. Installer Ollama (voir ollama.com/download selon l'OS)
curl -fsSL https://ollama.com/install.sh | sh   # Linux

# 2. Vérifier que le serveur tourne
curl http://localhost:11434                       # → "Ollama is running"

# 3. Télécharger un modèle (Q4_K_M par défaut). Choisis selon ta RAM/VRAM :
ollama pull llama3.2:3b     # léger, tourne même sans gros GPU
# ollama pull qwen2.5:7b    # meilleur si tu as ~8 Go de VRAM

# 4. Node 20+ (fetch natif). Lancer avec :  npx tsx journal-local.ts
```

**Pas de gap-fill** — tu écris le fichier complet à partir du starter minimal.

### Starter minimal

```ts
// journal-local.ts — starter
const OLLAMA = 'http://localhost:11434';
const MODEL = 'llama3.2:3b'; // adapte au modèle que tu as pull

interface JournalNote { date: string; author: string; text: string; }
type Categorie = 'sante' | 'logistique' | 'emotionnel';

// TODO 1 : summarizeWeek(notes) → POST /api/chat, stream:false, lire message.content
async function summarizeWeek(notes: JournalNote[]): Promise<string> {
  throw new Error('à implémenter');
}

// TODO 2 : classifyNote(text) → POST /api/generate, format:'json', temperature:0
async function classifyNote(text: string): Promise<Categorie> {
  throw new Error('à implémenter');
}

const notes: JournalNote[] = [
  { date: '2026-07-01', author: 'Léa', text: 'Rendez-vous allergologue pour Tom, ok.' },
  { date: '2026-07-03', author: 'Sam', text: 'Grosse dispute frères, réconciliés le soir.' },
];

async function main() {
  console.log('Résumé :', await summarizeWeek(notes));
  console.log('Catégorie note 1 :', await classifyNote(notes[0].text));
}
main().catch((e) => console.error(e));
```

Lance avec `npx tsx journal-local.ts` et observe la réponse générée **en local**.

---

## Étapes (en friction)

1. **Vérifie l'install** — `curl http://localhost:11434` doit répondre `Ollama is running` ; `ollama list` doit montrer ton modèle.
2. **Écris `summarizeWeek`** — construis le corpus (`notes.map(...).join('\n')`), un `system` cadrant (français, factuel, données privées), puis `POST /api/chat` avec `messages`, `stream: false`, `options: { temperature: 0.3, num_predict: 200 }`.
3. **Lis le bon champ** — pour `/api/chat`, c'est `data.message.content` (pas `data.response`, pas `data.text`).
4. **Écris `classifyNote`** — `POST /api/generate` avec un prompt qui impose 3 catégories, `format: 'json'`, `temperature: 0`, `stream: false`, puis `JSON.parse(data.response)`.
5. **Coupe le stream** — vérifie qu'avec `stream: false` tu reçois **un seul** objet JSON (sinon `res.json()` casse).
6. **Prouve la privacy** — coupe ta connexion Internet (Wi-Fi off) et relance : ça doit **toujours marcher**. C'est la démonstration que rien ne sort.
7. **Cas limites** — passe un tableau `notes` vide (le résumé doit rester propre) ; passe une note ambiguë à `classifyNote` (observe si le JSON reste valide grâce à `format: 'json'`).
8. **Justifie l'arbitrage** — ajoute le commentaire `// LOCAL car données santé de mineurs + tâche simple`.

---

## Corrigé complet commenté

```ts
// journal-local.ts — corrigé
const OLLAMA = 'http://localhost:11434';
const MODEL = 'llama3.2:3b'; // petit modèle : tâche simple, tourne sans gros GPU

interface JournalNote { date: string; author: string; text: string; }
type Categorie = 'sante' | 'logistique' | 'emotionnel';

const SYSTEM = `Tu es l'assistant privé d'une famille. Tu résumes la semaine en 3 phrases
bienveillantes, en français, sans jamais inventer de fait. Données strictement privées.`;

// --- Tâche 1 : résumé multi-notes → /api/chat -----------------------------
// LOCAL car : données santé/émotionnelles de mineurs → ne doivent JAMAIS
// partir vers un cloud (RGPD, confiance). Tâche de résumé simple : un petit
// modèle local suffit largement.
async function summarizeWeek(notes: JournalNote[]): Promise<string> {
  if (notes.length === 0) return 'Aucune note cette semaine.';

  const corpus = notes.map((n) => `[${n.date}] ${n.author} : ${n.text}`).join('\n');

  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Notes de la semaine :\n${corpus}\n\nRésume.` },
      ],
      stream: false, // sinon Ollama streame (JSON-lines) et res.json() casse
      options: { temperature: 0.3, num_predict: 200 }, // factuel et borné
    }),
  });

  if (!res.ok) throw new Error(`Ollama /api/chat a répondu ${res.status}`);
  const data = await res.json();
  return data.message.content; // /api/chat → message.content (PAS .response)
}

// --- Tâche 2 : classification → /api/generate + format json ---------------
async function classifyNote(text: string): Promise<Categorie> {
  const res = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      prompt: `Classe cette note dans UNE catégorie et réponds en JSON {"categorie": ...}.
Catégories possibles : sante, logistique, emotionnel.
Note : "${text}"`,
      stream: false,
      format: 'json',              // contraint une sortie JSON parsable
      options: { temperature: 0 }, // déterministe pour une classification
    }),
  });

  if (!res.ok) throw new Error(`Ollama /api/generate a répondu ${res.status}`);
  const data = await res.json();
  const parsed = JSON.parse(data.response) as { categorie: Categorie }; // /api/generate → .response
  return parsed.categorie;
}

const notes: JournalNote[] = [
  { date: '2026-07-01', author: 'Léa', text: 'Rendez-vous allergologue pour Tom, ok.' },
  { date: '2026-07-03', author: 'Sam', text: 'Grosse dispute frères, réconciliés le soir.' },
];

async function main() {
  console.log('Résumé :\n', await summarizeWeek(notes));
  for (const n of notes) {
    console.log(`"${n.text}" → ${await classifyNote(n.text)}`);
  }
}
main().catch((e) => console.error(e));
```

**Pourquoi ce corrigé est correct :**
- `/api/chat` sert le multi-message (system + user) et renvoie le texte dans **`message.content`** ; `/api/generate` sert le one-shot et renvoie **`response`**. Ne pas confondre les deux champs.
- `stream: false` est **indispensable** : chez Ollama le streaming est actif par défaut (JSON-lines), et `res.json()` ne parserait que la première ligne.
- `format: 'json'` + `temperature: 0` rend la classification fiable et parsable — on n'espère pas que le modèle « réponde en JSON », on le contraint.
- Tout va vers `localhost:11434` : coupée du réseau, l'appli tourne encore → **privacy prouvée**, c'est l'argument produit du volet journal famille.
- Le commentaire `// LOCAL car ...` matérialise l'arbitrage du module : donnée sensible + tâche simple → local ; on ne mettrait pas ça sur Claude.

---

## Variante J+30 (fading)

**Même objectif, contraintes ajoutées** — sans rouvrir ce corrigé ni le module 12, **en 30 minutes** :

1. Fais `summarizeWeek` en **streaming** : `stream: true`, lis le body ligne par ligne (JSON-lines), écris chaque `message.content` au terminal au fil de l'eau.
2. Ajoute un **routeur** `routeLLM(task: { sensitive: boolean })` : si `sensitive` → Ollama local ; sinon → un stub `askClaude()` (juste un `console.log('→ Claude cloud')`, on ne code pas l'appel ici). Montre que le journal part au local et une question publique au cloud.
3. **Mesure la vitesse** : après un appel `stream: false`, calcule `eval_count / (eval_duration / 1e9)` (tokens/seconde) et affiche-la.

**Critère de réussite :** le résumé s'affiche en streaming, le routeur envoie bien le sensible en local, et tu sais lire les tokens/s depuis la réponse Ollama.

---

## Application TribuZen

Dans le repo `smaurier/tribuzen`, ce lab devient le volet privacy du back-office :

```
tribuzen/
  src/
    server/
      privacy/
        ollama.client.ts     ← wrapper /api/chat & /api/generate (ce lab)
        journal.summary.ts    ← résumé hebdo 100 % local
        note.classify.ts      ← classification JSON locale
      llm-router.ts           ← arbitrage local (Ollama) vs cloud (Claude, module 04)
```

**Différences par rapport au lab :**

- Les notes viendront d'une vraie table Prisma (journal chiffré) au lieu du tableau en dur.
- Le choix du modèle sera **configurable** (env : `OLLAMA_MODEL`) pour s'adapter au matériel de l'hôte.
- L'appli **détectera** si Ollama tourne (`GET /api/tags`) et basculera sur un message clair sinon, plutôt que de crasher.
- Ce client local resservira au **module 13 (RAG)** comme moteur d'**embeddings** (`/api/embed`) pour indexer le journal sans fuite de données.

**Commit cible :**
```
feat(privacy): résumé et classification du journal famille en local via Ollama
```
