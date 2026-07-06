import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'IA pour développeurs',
  description:
    'IA/LLM pour développeurs : prompting, API Claude, MCP, agents, maths & transformers, fine-tuning, embeddings, LLMs locaux, RAG, évaluation, sécurité, production (débutant → expert)',
  lang: 'fr-FR',
  srcDir: '.',
  ignoreDeadLinks: true,

  // NB : PAS d'override `vue.template.compilerOptions.delimiters` — il s'applique aussi
  // aux composants .vue du thème par défaut et casse leur `{{ }}` (menu/outline affichés
  // littéralement). Les moustaches du contenu restent dans des blocs de code (non interprétés).

  // Refonte v1 : le cours vit dans modules/ + labs/. Le reste (quizzes, demo-app, config,
  // screencasts, scripts) = outillage/archive, exclu du build markdown.
  srcExclude: [
    'quizzes/**',
    'screencasts/**',
    'demo-app/**',
    'config/**',
    'scripts/**',
  ],

  themeConfig: {
    nav: [
      { text: 'Modules', link: '/modules/00-prerequis-et-paysage-ia' },
      { text: 'Labs', link: '/labs/lab-00-prerequis-et-paysage-ia/README' },
    ],

    sidebar: {
      '/modules/': [
        {
          text: 'Partie 1 — Utiliser l\'IA',
          collapsed: false,
          items: [
            { text: '00 · Prérequis & paysage IA', link: '/modules/00-prerequis-et-paysage-ia' },
            { text: '01 · Prompting fondamental', link: '/modules/01-prompting-fondamental' },
            { text: '02 · Prompting avancé', link: '/modules/02-prompting-avance' },
            { text: '03 · Assistants de code', link: '/modules/03-assistants-code' },
            { text: '04 · API Claude', link: '/modules/04-api-claude' },
            { text: '05 · MCP (Model Context Protocol)', link: '/modules/05-mcp-model-context-protocol' },
            { text: '06 · Agents & orchestration', link: '/modules/06-agents-orchestration' },
          ],
        },
        {
          text: 'Partie 2 — Comprendre l\'IA',
          collapsed: false,
          items: [
            { text: '07 · Maths essentielles', link: '/modules/07-maths-essentielles' },
            { text: '08 · Réseau de neurones from scratch', link: '/modules/08-neural-network-from-scratch' },
            { text: '09 · Transformer & attention', link: '/modules/09-transformer-et-attention' },
            { text: '10 · Entraînement & fine-tuning', link: '/modules/10-entrainement-et-fine-tuning' },
            { text: '11 · Tokenization & embeddings', link: '/modules/11-tokenization-et-embeddings' },
            { text: '12 · LLMs locaux (Ollama)', link: '/modules/12-llms-locaux-ollama' },
          ],
        },
        {
          text: 'Partie 3 — RAG & applications',
          collapsed: false,
          items: [
            { text: '13 · RAG fondamental', link: '/modules/13-rag-fondamental' },
            { text: '14 · RAG avancé', link: '/modules/14-rag-avance' },
            { text: '15 · Chatbot RAG (projet)', link: '/modules/15-chatbot-rag-projet' },
          ],
        },
        {
          text: 'Partie 4 — Production',
          collapsed: false,
          items: [
            { text: '16 · Évaluation & observabilité LLM', link: '/modules/16-evaluation-et-observabilite-llm' },
            { text: '17 · Sécurité & éthique', link: '/modules/17-securite-et-ethique' },
            { text: '18 · Production & coûts', link: '/modules/18-production-et-couts' },
            { text: '19 · Frameworks agentiques', link: '/modules/19-agentic-frameworks' },
            { text: '20 · Projet final', link: '/modules/20-projet-final' },
          ],
        },
      ],

      '/labs/': [
        {
          text: 'Labs — pratique (vrais outils)',
          collapsed: false,
          items: [
            { text: 'Lab 00 · Prérequis & paysage IA', link: '/labs/lab-00-prerequis-et-paysage-ia/README' },
            { text: 'Lab 01 · Prompting fondamental', link: '/labs/lab-01-prompting-fondamental/README' },
            { text: 'Lab 02 · Prompting avancé', link: '/labs/lab-02-prompting-avance/README' },
            { text: 'Lab 03 · Assistants de code', link: '/labs/lab-03-assistants-code/README' },
            { text: 'Lab 04 · API Claude', link: '/labs/lab-04-api-claude/README' },
            { text: 'Lab 05 · MCP', link: '/labs/lab-05-mcp-model-context-protocol/README' },
            { text: 'Lab 06 · Agents & orchestration', link: '/labs/lab-06-agents-orchestration/README' },
            { text: 'Lab 07 · Maths essentielles', link: '/labs/lab-07-maths-essentielles/README' },
            { text: 'Lab 08 · Réseau de neurones from scratch', link: '/labs/lab-08-neural-network-from-scratch/README' },
            { text: 'Lab 09 · Transformer & attention', link: '/labs/lab-09-transformer-et-attention/README' },
            { text: 'Lab 10 · Entraînement & fine-tuning', link: '/labs/lab-10-entrainement-et-fine-tuning/README' },
            { text: 'Lab 11 · Tokenization & embeddings', link: '/labs/lab-11-tokenization-et-embeddings/README' },
            { text: 'Lab 12 · LLMs locaux (Ollama)', link: '/labs/lab-12-llms-locaux-ollama/README' },
            { text: 'Lab 13 · RAG fondamental', link: '/labs/lab-13-rag-fondamental/README' },
            { text: 'Lab 14 · RAG avancé', link: '/labs/lab-14-rag-avance/README' },
            { text: 'Lab 15 · Chatbot RAG (projet)', link: '/labs/lab-15-chatbot-rag-projet/README' },
            { text: 'Lab 16 · Évaluation & observabilité LLM', link: '/labs/lab-16-evaluation-et-observabilite-llm/README' },
            { text: 'Lab 17 · Sécurité & éthique', link: '/labs/lab-17-securite-et-ethique/README' },
            { text: 'Lab 18 · Production & coûts', link: '/labs/lab-18-production-et-couts/README' },
            { text: 'Lab 19 · Frameworks agentiques', link: '/labs/lab-19-agentic-frameworks/README' },
            { text: 'Lab 20 · Projet final', link: '/labs/lab-20-projet-final/README' },
          ],
        },
      ],
    },

    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'Sur cette page' },
    docFooter: { prev: 'Page précédente', next: 'Page suivante' },
  },
});
