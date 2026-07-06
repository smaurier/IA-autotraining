---
titre: LLMs locaux avec Ollama
cours: 18-ia
notions: ["LLM local vs cloud", "privacy / coût / offline", "Ollama (install, pull, run)", "API REST Ollama (/api/generate & /api/chat)", "modèles ouverts (Llama, Mistral, Qwen, Gemma)", "quantization (Q4_K_M, Q8_0, GGUF)", "RAM / VRAM / KV cache", "arbitrage local vs Claude"]
outcomes:
  - sait installer Ollama et faire tourner un modèle ouvert en local (pull / run)
  - sait appeler un LLM local en TypeScript via l'API REST (/api/generate et /api/chat)
  - sait choisir un modèle et un niveau de quantization selon la RAM/VRAM disponible
  - sait estimer la VRAM nécessaire (poids + KV cache) pour un modèle donné
  - sait arbitrer entre LLM local et Claude cloud selon privacy, coût, qualité et latence
prerequis: [00-prerequis-et-paysage-ia, 01-prompting-fondamental, 02-prompting-avance, 03-assistants-code, 04-api-claude, 05-mcp-model-context-protocol, 06-agents-orchestration, 07-maths-essentielles, 08-neural-network-from-scratch, 09-transformer-et-attention, 10-entrainement-et-fine-tuning, 11-tokenization-et-embeddings]
next: 13-rag-fondamental
libs: []
tribuzen: traitement local des données famille sensibles (journal, notes santé enfants) — un LLM Ollama qui ne quitte jamais la machine, pour la privacy
last-reviewed: 2026-07
---

# LLMs locaux avec Ollama

> **Outcomes — tu sauras FAIRE :** installer Ollama et faire tourner un modèle ouvert, l'appeler en TypeScript via l'API REST, choisir modèle + quantization selon ta VRAM, estimer la VRAM nécessaire, et arbitrer entre local et Claude cloud.
> **Difficulté :** :star::star::star:
>
> **Portée :** ce module est centré sur **Ollama** (moteur d'inférence local) et les **modèles ouverts**. Claude (module 04) reste la référence cloud ; ici on apprend *quand et comment* préférer le local. Les embeddings vus au module 11 reviendront au module 13 (RAG).
>
> **Faits API/quantization vérifiés** contre la doc officielle Ollama (`ollama.com`, `docs/api.md`) en 2026-07. Noms de modèles/endpoints non devinés.

## 1. Cas concret d'abord

TribuZen ajoute un **journal de famille** : les parents notent des choses sensibles — humeur des enfants, rendez-vous médicaux, disputes, allergies. Le produit veut proposer un **résumé hebdomadaire** (« la semaine de la tribu ») et **classer** chaque note (santé / logistique / émotionnel).

Problème : ces notes sont des **données de santé et de vie privée de mineurs**. Les envoyer à une API cloud (même Claude) pose une vraie question RGPD et de confiance utilisateur. Le choix produit : **cette analyse tourne en local**, sur une machine que la famille (ou l'auto-hébergeur) contrôle. Rien ne sort.

Un collègue a posé ce squelette — non fonctionnel :

```ts
// summarize-journal.ts — AVANT (ne marche pas)
async function summarizeWeek(notes: string[]) {
  const res = await fetch('http://localhost:11434/api/generate', {
    method: 'POST',
    body: JSON.stringify({ prompt: notes.join('\n') }), // model manquant → 400
  });
  const data = await res.json();
  return data.text; // ← le champ n'est pas 'text'
}
```

**Trois problèmes concrets à résoudre dans ce module :**

1. **Aucun modèle n'est installé** — il faut d'abord `ollama pull` un modèle ouvert (Llama, Mistral, Qwen…), et choisir sa taille selon la RAM/VRAM de la machine.
2. **Requête invalide** — `model` est **obligatoire** sur `/api/generate` ; le champ de réponse est `response`, pas `text`. Et sans `stream: false`, Ollama **streame par défaut** (plusieurs lignes JSON).
3. **Le bon endpoint** — pour un résumé one-shot, `/api/generate` suffit ; pour un échange multi-tours, c'est `/api/chat`.

À la fin, `summarizeWeek` tournera **100 % en local**, gratuitement, sans qu'aucune note ne quitte la machine — et tu sauras dire pourquoi *ce* cas va au local alors que l'assistant public de TribuZen reste sur Claude.

---

## 2. Théorie complète, concise

### 2.1 Pourquoi exécuter un LLM en local

| Raison | Détail |
|--------|--------|
| **Privacy** | Aucune donnée ne quitte la machine — décisif pour données santé, mineurs, secret pro, RGPD. |
| **Coût** | Zéro facturation par token. 10 000 appels = 0 € (hors électricité). |
| **Offline** | Fonctionne sans réseau (avion, zone blanche, air-gap). |
| **Contrôle** | Choix du modèle, des poids, des paramètres, du format ; pas de dépréciation surprise côté fournisseur. |
| **Latence** | Pas d'aller-retour réseau (surtout vrai sur GPU pour un petit modèle). |

Le prix à payer : les modèles ouverts qui tiennent sur du matériel grand public sont **plus petits** (7-14 B) qu'un Claude Opus, donc **moins forts** sur le raisonnement complexe, les longs contextes et le code difficile. Le local n'est pas « gratuit sans contrepartie » — c'est un **arbitrage** (voir §2.7).

### 2.2 Ollama — le moteur d'inférence local

**Ollama** est un runtime open source qui télécharge, quantifie et sert des modèles ouverts derrière une **API HTTP locale** (port `11434`). Il s'appuie sur `llama.cpp` et le format **GGUF** (voir §2.5). Trois commandes suffisent :

```bash
# 1. Installer (Linux — script officiel)
curl -fsSL https://ollama.com/install.sh | sh
# macOS : télécharger l'app sur ollama.com/download  |  Windows : installeur .exe
# Docker : docker run -d -v ollama:/root/.ollama -p 11434:11434 --name ollama ollama/ollama

# 2. Télécharger un modèle (quantization Q4_K_M par défaut)
ollama pull llama3.2:3b

# 3. Discuter en CLI
ollama run llama3.2:3b "Résume ce texte en une phrase : ..."
```

Le serveur écoute en tâche de fond :

```bash
curl http://localhost:11434            # → "Ollama is running"
ollama list                            # modèles installés (NAME, ID, SIZE)
ollama ps                              # modèles chargés en RAM/VRAM maintenant
ollama rm mistral:7b                   # supprimer
```

### 2.3 Les modèles ouverts

Le catalogue (`ollama.com/library`) évolue vite. Familles principales en 2026 :

| Famille | Éditeur | Tailles courantes | Points forts | License |
|---------|---------|-------------------|--------------|---------|
| **Llama** (3.x) | Meta | 1B, 3B, 8B, 70B | Polyvalent, multilingue, écosystème énorme | Llama (communautaire) |
| **Mistral / Mixtral** | Mistral AI | 7B, 8x7B (MoE) | Rapide, bon en français | Apache 2.0 |
| **Qwen** (2.5 / 3) | Alibaba | 0.5B → 72B | Multilingue, maths, variantes code | Apache 2.0 (selon tag) |
| **Gemma** (2/3) | Google | 2B, 9B, 27B | Bon raisonnement compact | Gemma |
| **Phi** | Microsoft | ~3-14B | Très petit, bon rapport qualité/taille | MIT |
| **DeepSeek** | DeepSeek | 7B → gros | Code et raisonnement (chain-of-thought) | MIT (selon tag) |

> Les tailles et tags exacts changent souvent. **Toujours vérifier sur `ollama.com/library`** avant d'annoncer une taille ou un ID de tag — ne jamais les inventer. `ollama show <modèle>` donne architecture, licence et quantization du modèle installé.

Un **tag** encode taille + quantization : `llama3.2:3b`, `qwen2.5:7b-instruct-q8_0`, `mistral:7b`. Sans suffixe de quant, Ollama sert la variante **Q4_K_M** par défaut.

### 2.4 L'API REST — `/api/generate` et `/api/chat`

Ollama expose une API HTTP locale. Deux endpoints à connaître (source : `docs/api.md`).

**`/api/generate`** — complétion **one-shot** (un prompt → une réponse). Champ requis : `model`. Réponse dans `response`.

```ts
// Résumé one-shot d'une note — attention : stream est TRUE par défaut, on le coupe
async function generate(prompt: string): Promise<string> {
  const res = await fetch('http://localhost:11434/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama3.2:3b',
      prompt,
      stream: false, // sinon : une ligne JSON par token
      options: { temperature: 0.3, num_predict: 300 },
    }),
  });
  const data = await res.json();
  return data.response; // le texte est dans .response (pas .text)
}
```

Champs de réponse utiles : `response`, `done`, `done_reason`, `eval_count` (tokens générés), `eval_duration` (ns), `total_duration`, `prompt_eval_count`, `context`.

**`/api/chat`** — conversation **multi-tours** avec historique. Requis : `model` + `messages` (chaque message a `role` ∈ `system` / `user` / `assistant` / `tool` et `content`). Réponse dans `message.content`.

```ts
interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; }

async function chat(messages: ChatMessage[]): Promise<string> {
  const res = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'llama3.2:3b', messages, stream: false }),
  });
  const data = await res.json();
  return data.message.content; // ← .message.content, pas .response
}
```

**Streaming** (défaut) : la réponse est un flux de **lignes JSON** (une par chunk), séparées par `\n`. On lit le body au fur et à mesure :

```ts
async function* chatStream(model: string, messages: ChatMessage[]): AsyncGenerator<string> {
  const res = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, stream: true }),
  });
  if (!res.body) throw new Error('pas de body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const line of decoder.decode(value, { stream: true }).split('\n').filter(Boolean)) {
      const data = JSON.parse(line);          // chaque ligne = un objet JSON complet
      if (data.message?.content) yield data.message.content;
    }
  }
}
```

> **Note format** : le streaming Ollama est du **JSON-lines** (une ligne = un objet), pas du SSE `data: ...` comme certains fournisseurs cloud. Ne pas confondre les deux formats de parsing.

Autres endpoints : `/api/embed` (embeddings — `input` + `model` → `embeddings`, utilisé au module 13), `/api/tags` (GET, liste), `/api/ps` (GET, modèles chargés).

### 2.5 Quantization et GGUF

La **quantization** réduit la **précision numérique** des poids pour diminuer taille disque et RAM/VRAM, au prix d'une petite perte de qualité.

> **Analogie** : une photo en RAW (FP16) fait 14 Go pour un 7B ; en « JPEG haute qualité » (Q8) ~7,5 Go, différence invisible ; en « JPEG compressé » (Q4) ~4,4 Go — un poil de détail perdu, parfaitement utilisable.

| Format | Bits/poids | Taille ~7B | Qualité vs FP16 | Quand |
|--------|-----------|-----------|-----------------|-------|
| FP16 | 16 | ~14 Go | référence | serveur avec beaucoup de VRAM |
| Q8_0 | 8 | ~7,5 Go | ~-1 % | quand la VRAM le permet |
| **Q4_K_M** | ~4,5 | ~4,4 Go | ~-2 à -3 % | **défaut recommandé** |
| Q4_K_S | ~4 | ~4,1 Go | ~-3 à -4 % | chaque Mo compte |
| Q3_K_M | ~3 | ~3,5 Go | ~-5 à -8 % | ne rentre pas autrement |
| Q2_K | 2 | ~2,7 Go | ~-15 à -20 % | déconseillé |

**GGUF** (*GPT-Generated Unified Format*) est le format de fichier des modèles quantifiés, créé par le projet **llama.cpp** — c'est le format natif d'Ollama. Décoder un nom de quant :

```
Q4_K_M
│  │ └─ taille de variante : S=Small, M=Medium (recommandé), L=Large
│  └─── K = méthode « k-quant » (garde plus de bits sur les tenseurs importants)
└────── 4 = bits par poids
```

Règle d'or : **commence en Q4_K_M**. Monte en Q5_K_M / Q8_0 si la qualité manque sur ta tâche ; ne descends en Q3 que si la VRAM l'impose.

### 2.6 RAM, VRAM et KV cache

Deux postes de mémoire : les **poids** (fixes, ≈ taille du fichier GGUF) et le **KV cache** (grandit avec la longueur du contexte). Sur GPU, tout ce qui ne tient pas en VRAM déborde en RAM CPU → **10 à 50× plus lent**.

```ts
// Estimation grossière de la VRAM nécessaire
function estimateVramGo(params: {
  billions: number;      // taille du modèle en milliards de paramètres
  bitsPerWeight: number; // 4 pour Q4, 8 pour Q8, 16 pour FP16
  contextTokens: number;
}): number {
  const weightsGo = (params.billions * 1e9 * params.bitsPerWeight) / 8 / 1e9;
  const layers = Math.round(params.billions * 4);            // ~4 couches / milliard
  const kvCacheGo = (2 * layers * params.contextTokens * 2) / 1e9; // K + V
  return Math.round((weightsGo + kvCacheGo) * 1.15 * 10) / 10;      // +15 % d'overhead
}

estimateVramGo({ billions: 8, bitsPerWeight: 4, contextTokens: 4096 });  // ≈ 5,2 Go
estimateVramGo({ billions: 70, bitsPerWeight: 4, contextTokens: 4096 }); // ≈ 45 Go
```

Repère pratique pour choisir : **8 Go de VRAM → modèles 7-8B en Q4** ; 12-16 Go → 13-16B ; 24 Go → 27B ; 48 Go+ → 70B en Q4. Sans GPU, ça tourne en CPU mais lentement (quelques tokens/s) — viser un petit modèle (1-3B). Seuil de confort interactif : **~15 tokens/s**.

### 2.7 Arbitrage : local (Ollama) vs cloud (Claude)

Pas de « meilleur » absolu — un **arbre de décision** :

| Critère | Va plutôt au **local** | Va plutôt au **cloud (Claude)** |
|---------|------------------------|--------------------------------|
| **Données** | Sensibles / RGPD / mineurs / secret pro | Publiques ou déjà partagées |
| **Coût** | Volume énorme, budget nul | Volume modéré, coût acceptable |
| **Qualité** | Tâche simple (classer, résumer court, extraire) | Raisonnement complexe, code difficile |
| **Contexte** | Court (< ~8-32K) | Long (jusqu'à 1M sur Opus 4.8) |
| **Réseau** | Offline / air-gap requis | Connexion fiable |
| **Ops** | Une machine, pas de HA | Prod scalable, haute dispo |

Dans TribuZen, ça donne un système **hybride** : le journal santé/famille passe par **Ollama en local** (privacy), l'assistant public de suggestions de sorties passe par **Claude** (qualité, tool use, module 04). Le même code TypeScript peut router vers l'un ou l'autre selon la sensibilité de la donnée.

---

## 3. Worked examples

### Exemple 1 — Résumé local du journal famille (résolution du cas concret)

On corrige `summarizeWeek` : modèle explicite, `stream: false`, bon champ de réponse, prompt cadré. Tout reste sur `localhost`.

```ts
// summarize-journal.ts — corrigé
interface JournalNote { date: string; author: string; text: string; }

const SYSTEM = `Tu es l'assistant privé d'une famille. Tu résumes la semaine en 3 phrases
bienveillantes, en français, sans jamais inventer de fait. Données strictement privées.`;

async function summarizeWeek(notes: JournalNote[]): Promise<string> {
  const corpus = notes.map((n) => `[${n.date}] ${n.author} : ${n.text}`).join('\n');

  const res = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama3.2:3b',        // petit modèle : tâche simple, tourne même sans GPU costaud
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Voici les notes de la semaine :\n${corpus}\n\nRésume.` },
      ],
      stream: false,               // une seule réponse JSON
      options: { temperature: 0.3, num_predict: 200 }, // factuel, borné
    }),
  });

  if (!res.ok) throw new Error(`Ollama a répondu ${res.status}`);
  const data = await res.json();
  return data.message.content;     // /api/chat → message.content
}

// Aucune de ces notes ne quitte la machine.
const notes: JournalNote[] = [
  { date: '2026-07-01', author: 'Léa', text: 'Rendez-vous allergologue pour Tom, ok.' },
  { date: '2026-07-03', author: 'Sam', text: 'Grosse dispute frères, réconciliés le soir.' },
];
console.log(await summarizeWeek(notes));
```

**Pas à pas :**
1. On assemble les notes en un corpus texte simple.
2. On appelle `/api/chat` (multi-message : system + user) avec `stream: false`.
3. `temperature: 0.3` + `num_predict: 200` → réponse factuelle et courte.
4. On lit `data.message.content`. Zéro appel réseau sortant : privacy garantie.

### Exemple 2 — Classer une note (extraction structurée en local)

Pour router chaque note (santé / logistique / émotionnel), on demande une **sortie JSON** via le paramètre `format`.

```ts
type Categorie = 'sante' | 'logistique' | 'emotionnel';

async function classifyNote(text: string): Promise<Categorie> {
  const res = await fetch('http://localhost:11434/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen2.5:7b',
      prompt: `Classe cette note dans UNE catégorie et réponds en JSON {"categorie": ...}.
Catégories possibles : sante, logistique, emotionnel.
Note : "${text}"`,
      stream: false,
      format: 'json',              // Ollama force une sortie JSON valide
      options: { temperature: 0 }, // déterministe pour une classification
    }),
  });
  const data = await res.json();
  const parsed = JSON.parse(data.response) as { categorie: Categorie };
  return parsed.categorie;
}

await classifyNote('Rendez-vous allergologue pour Tom'); // → 'sante'
```

`format: 'json'` (ou un schéma JSON) contraint le modèle à produire du JSON parsable — plus fiable que d'espérer qu'il « réponde en JSON » dans le prompt.

---

## 4. Pièges & misconceptions

### PIÈGE #1 — Oublier `stream: false` (ou croire que c'est comme le cloud)

Chez Ollama, **`stream` vaut `true` par défaut**. Si tu fais `res.json()` sans le couper, tu ne parses que la première ligne (ou tu plantes). Soit tu mets `stream: false`, soit tu lis le flux ligne par ligne. C'est l'inverse du réflexe pris sur certains SDK cloud.

### PIÈGE #2 — Lire `data.text` ou confondre les endpoints

`/api/generate` renvoie le texte dans **`response`** ; `/api/chat` dans **`message.content`**. Il n'y a pas de champ `text`. Utiliser le mauvais champ = `undefined` silencieux.

### PIÈGE #3 — Croire que « local » = « aussi bon que Claude »

Un 7-8B quantifié est excellent pour classer, résumer court, extraire — mais décroche sur le raisonnement multi-étapes, le code difficile et les longs contextes. Le local se justifie par la **privacy / le coût / l'offline**, pas par une qualité supérieure. Choisir le local pour une tâche complexe, c'est se tirer une balle dans le pied.

### PIÈGE #4 — Sous-dimensionner la VRAM (débordement CPU)

Si le modèle + le KV cache dépassent la VRAM, Ollama place les couches restantes en RAM CPU : ça marche mais devient **10-50× plus lent**. `ollama ps` montre la répartition (`100% GPU` vs `... CPU`). Solution : modèle plus petit, quant plus agressive (Q4→Q3), ou contexte plus court.

### PIÈGE #5 — Descendre trop bas en quantization

Q2_K perd 15-20 % de qualité : le modèle « rentre » mais dit des bêtises. Pour gagner de la place, préfère **un modèle plus petit en Q4_K_M** plutôt que le gros modèle en Q2. Q4_K_M est le plancher raisonnable.

### PIÈGE #6 — Inventer un tag de modèle

`llama3.2:3b`, `qwen2.5:7b`, `mistral:7b` existent ; mais les tags exacts (tailles, suffixes `-instruct`, `-q8_0`) changent. Toujours vérifier `ollama.com/library` ou `ollama list` — un tag inexistant fait échouer le `pull`.

---

## 5. Ancrage TribuZen

Ollama porte le volet **« données famille privées »** de TribuZen — tout ce qui est trop sensible pour partir vers un cloud.

**Résumé hebdo du journal** (Exemple 1) — les notes santé/émotionnelles des enfants sont résumées **en local**, jamais envoyées à une API tierce. Argument RGPD et confiance directement vendable aux familles.

**Classification des notes** (Exemple 2) — chaque entrée est rangée (santé / logistique / émotionnel) par un petit modèle local, en sortie JSON contrainte, pour alimenter les vues du produit.

**Routeur hybride** — une fonction `routeLLM(task)` envoie les tâches **sensibles** vers Ollama et les tâches **publiques/complexes** (suggestions de sorties, module 04) vers Claude. Même interface TypeScript, deux backends.

Fichiers cibles dans `smaurier/tribuzen` :
```
tribuzen/
  src/
    server/
      privacy/
        ollama.client.ts        ← wrapper /api/generate & /api/chat (Exemples 1-2)
        journal.summary.ts       ← résumé hebdo 100 % local
        note.classify.ts         ← classification JSON locale
      llm-router.ts              ← arbitrage local (Ollama) vs cloud (Claude)
```

Ce module prépare le **module 13 (RAG)** : le même Ollama sert aussi de moteur d'**embeddings** local (`/api/embed`) pour indexer le journal sans fuite de données.

---

## 6. Points clés

1. Le local (Ollama) se choisit pour **privacy, coût zéro, offline, contrôle** — pas pour une qualité supérieure au cloud.
2. Ollama = runtime local sur `llama.cpp` ; workflow `pull` → `run`, API HTTP sur le port **11434**.
3. `/api/generate` (one-shot, réponse dans `response`) vs `/api/chat` (multi-tours, réponse dans `message.content`) ; `model` toujours requis.
4. **`stream` est `true` par défaut** chez Ollama ; le flux est du **JSON-lines**, pas du SSE.
5. Modèles ouverts : Llama, Mistral/Mixtral, Qwen, Gemma, Phi, DeepSeek — vérifier tags/tailles sur `ollama.com/library`, ne jamais les inventer.
6. Quantization : **Q4_K_M** = défaut (≈ -2-3 % de qualité, ~70 % de compression) ; format de fichier **GGUF** (llama.cpp).
7. Mémoire = poids (≈ fichier GGUF) + KV cache (croît avec le contexte) ; dépasser la VRAM → débordement CPU 10-50× plus lent.
8. Repère : 8 Go VRAM → 7-8B Q4 ; 24 Go → 27B ; 48 Go+ → 70B Q4 ; confort interactif ~15 tok/s.
9. Arbitrage local vs Claude : données sensibles + tâche simple → local ; raisonnement complexe + long contexte → cloud.
10. Dans TribuZen, système **hybride** : journal santé en local (Ollama), assistant public en cloud (Claude).

---

## 7. Seeds Anki

```
Pourquoi faire tourner un LLM en local plutôt que sur Claude ?|Pour la privacy (données sensibles qui ne quittent pas la machine, RGPD), le coût zéro par token, le fonctionnement offline et le contrôle total. Pas pour une meilleure qualité : les modèles ouverts locaux sont plus petits donc moins forts sur le raisonnement complexe.
Quels sont les deux endpoints REST Ollama principaux et où lit-on la réponse ?|/api/generate pour du one-shot (texte dans data.response) et /api/chat pour du multi-tours avec messages role/content (texte dans data.message.content). model est requis dans les deux ; il n'y a pas de champ .text.
Quel est le piège du paramètre stream chez Ollama ?|stream vaut TRUE par défaut. Sans stream: false, la réponse est un flux de lignes JSON (JSON-lines, une ligne = un objet) et res.json() ne lira que la première. C'est l'inverse du réflexe pris sur certains SDK cloud.
Qu'est-ce que Q4_K_M et pourquoi est-ce le défaut ?|Une quantization 4 bits par la méthode k-quant, variante Medium : elle garde plus de bits sur les tenseurs importants. Elle compresse ~70 % pour ~2-3 % de perte de qualité vs FP16 — meilleur compromis, servi par défaut par Ollama.
Qu'est-ce que le format GGUF ?|Le format de fichier des modèles quantifiés créé par le projet llama.cpp ; c'est le format natif d'Ollama. Il contient métadonnées (architecture, tokenizer, type de quant) + poids quantifiés.
De quoi dépend la VRAM nécessaire pour un modèle ?|Des poids (≈ taille du fichier GGUF, fonction de la taille du modèle × bits/poids) plus le KV cache (croît avec la longueur du contexte). Si ça dépasse la VRAM, les couches débordent en RAM CPU et l'inférence devient 10-50× plus lente.
Comment arbitrer entre un LLM local et Claude cloud ?|Local si données sensibles/RGPD, coût nul requis, offline, et tâche simple (classer, résumer court, extraire). Cloud (Claude) si raisonnement complexe, code difficile, long contexte (jusqu'à 1M) ou prod haute dispo.
Quel repère VRAM pour choisir un modèle en Q4 ?|~8 Go → modèles 7-8B ; 12-16 Go → 13-16B ; 24 Go → 27B ; 48 Go+ → 70B. Sans GPU : viser un petit modèle 1-3B. Confort interactif à partir de ~15 tokens/seconde.
```

---

## Pont vers le lab

> Lab associé : `labs/lab-12-llms-locaux-ollama/README.md`. Installer Ollama, faire tourner un modèle ouvert, et l'appeler en TypeScript via l'API REST pour une tâche TribuZen (résumé/classification du journal famille) — vrai Ollama, corrigé commenté intégral, grille + coach + variante J+30.
