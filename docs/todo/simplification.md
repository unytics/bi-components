---
title: Simplification de la documentation et des exemples (9 décembre 2026)
search:
  exclude: true
robots: noindex, nofollow
---

# Simplifier : exemples, guides, comparaisons

*9 décembre 2026. Proposition, pas encore décidée. Elle applique l'axe 4 « Réduire » de la [stratégie](strategy.md) et l'item 10 de la [feuille de route](index.md). Faite sur `origin/main` (e6efe05), en lecture seule. Le mainteneur décide ; un agent appliquera ensuite, PR par PR (§5).*

Positionnement servi : *la couche d'affichage, écrite par un LLM, des moteurs de métriques que les entreprises possèdent déjà ; votre moteur répond, avec les droits de la personne qui regarde*. Cas central : une conversation sur ses chiffres, dans une app existante, avec un moteur maison. Tout ce qui suit est jugé contre ce cas.

---

## Décisions du mainteneur, et pourquoi

Prises le 9 décembre 2026, après relecture de cette proposition. Elles priment sur toute autre ligne du document. **Une PR ne retire ni ne réduit rien de ce qui suit.**

- **Les requêtes SQL directes sont une force du projet**, pas un mode de second rang : interroger les données sans avoir prédéfini de mesures. L'exemple « A model-written dashboard, with direct SQL » reste en ligne et dans le menu, à égalité avec la version sur mesures nommées. Les guides ne présentent pas le SQL direct comme une exception.
- **Supabase reste** : sa démo en ligne est vérifiée sur un vrai projet (#115), contrôlée chaque semaine, et il fait venir du monde.
- **Docusaurus reste**, pour la même raison, sans lockfile pour limiter son coût.
- **Open WebUI reste** : un grand réseau de distribution en a besoin (chat auto-hébergé, modèle au choix). L'exemple MCP App ne le remplace pas.
- **Svelte reste** : de plus en plus utilisé, et il montre que les balises marchent sans enveloppe.
- **GitHub stars et Conference proposals deviennent « Data from any API »**, au lieu d'être retirés : ce sont les seuls exemples sur n'importe quelle API JSON, sans moteur ni backend.
- **Un exemple, une façon de faire, un dossier copiable seul** (§3.0) : une seule version en ligne, deux sources liées (statique, bac à sable), toutes testées en CI. Les deux exemples de bac à sable (mesures nommées, SQL direct) restent deux apps, pas deux onglets.
- **Les exemples se présentent selon trois axes indépendants** (front, mode, moteur ; §3.0 bis), DuckDB-WASM compté comme un moteur à part entière : une page « Assemble yours », un tableau moteurs × modes, un menu par groupes.
- **« Host » sort des titres d'exemples** (jargon) ; il reste dans les guides, pour le rôle technique.

## Pour l'agent qui fait une PR de ce plan

1. Lire `docs/todo/strategy.md`, puis **tout** ce document, en commençant par les décisions ci-dessus et le §3.0.
2. Faire **une seule ligne du plan** (§5), sans toucher à ce qui relève d'une autre. Un défaut trouvé ailleurs va dans le rapport, pas dans la PR.
3. **Aucune adresse publiée ne casse** : chaque page ou app retirée, renommée ou fusionnée a sa redirection (`mkdocs-redirects` pour les pages Markdown, liste `MOVED` du Worker et `tests/router_worker.test.mjs` pour les apps), vérifiée après la publication.
4. **Avant et après** : captures (Playwright, `deviceScaleFactor` 1) des pages touchées, dans le rapport.
5. Garder ce que dit chaque page fusionnée ou raccourcie quand c'est vrai et utile ; couper les doublons, pas l'information. Les exemples restent copiables seuls.
6. Tout passe : `npm test`, `npm run build`, `mkdocs build --strict`, les tests Python, les tests e2e touchés (Chromium en local, trois navigateurs en CI).
7. Ajouter sa ligne au `## Unreleased` de `CHANGELOG.md` (section Documentation, §5), et cocher la ligne du plan dans ce document.
8. Ne jamais nommer le premier client : écrire « un grand réseau de distribution ». Aucun nom de modèle dans les commits ni les PR.
9. Ouvrir la PR. **Le mainteneur a approuvé la fusion sur main de chaque PR de ce plan, dès que la CI est verte** ; ne jamais désactiver ni affaiblir un test pour y arriver.

## 1. En dix lignes

| | Aujourd'hui | Proposé |
|---|---|---|
| Exemples | 24 (23 dans le menu, plus Supabase) | 19 (Supabase, Open WebUI, Svelte, Docusaurus et les deux exemples de bac à sable compris) |
| Services Cloud Run | **8**, pas 4 comme le dit la stratégie (`deploy-playground.yml` : 4, `deploy-example-apps.yml` : 4) | 5 |
| Guides | 30 pages, environ 60 000 mots | 21 pages, environ 30 000 mots |
| Comparaisons | 16 pages, environ 33 000 mots | 7 pages, environ 9 000 mots |
| Entrées du menu | 73 pages, 18 sections | 42 pages, 8 sections |
| Frameworks d'exemple à suivre | 17 (Next.js, AI SDK, CopilotKit, SDK MCP, Cube, React/Vite, Vue, SvelteKit, Docusaurus, Open WebUI, Streamlit, FastAPI, dbt/MetricFlow, PostgREST, A2UI/Lit, json-render, Markdoc) | 16 (sans CopilotKit) ; 20 000 lignes de fichiers de verrouillage en moins |
| CI, `tests.yml` | environ 36 minutes-machine par exécution, plus de 200 exécutions la semaine passée | environ 31 (estimation : jobs `apps`, `example-apps`, `docs` et `python` plus courts) |
| Déploiements | exemples 5 min, playground 4 min | exemples environ 3 min, playground environ 3,5 min |

---

## 2. Le menu cible

Ordre décidé par le mainteneur : **Examples en premier**, pour montrer avant d'expliquer ; le menu des exemples passe de 25 à une vingtaine d'entrées à plat, et « All examples » renvoie vers « Get started » pour qui veut commencer.

```text
Home
Examples
  All examples                                   examples/README.md (réécrit, deux fois plus court)
  Assemble yours                                 nouvelle page : trois questions, le morceau qui change (§3.0 bis)
  Start
    Playground                                   (lien absolu)
    Sales dashboard                              (lien absolu ; DuckDB-WASM)
    Metrics explorer                             (lien absolu)
  By engine
    DuckDB-WASM, in the browser                  Sales dashboard (renvoi) ; Data from any API
    A model-written dashboard, on named measures sandbox-semantic-layer (lien absolu ; était « Host with a semantic layer »)
    A model-written dashboard, with direct SQL   sandbox-direct-queries (lien absolu ; était « Host with direct queries »)
    FastAPI, your backend                        fastapi-direct
    Cube: from the browser, or through your backend   cube.md
    Supabase from the browser                    (lien absolu)
  By front
    A React app                                  en ligne : la version bac à sable ; sources : statique et bac à sable
    A Vue app                                    en ligne : la version statique ; sources : statique et bac à sable
    A Svelte app                                 en ligne : la version statique ; sources : statique et bac à sable
    Metrics documentation in Docusaurus          gardé, sans lockfile (§3.1)
    In a Streamlit app                           (lien absolu)
  In a chat
    A chat on the Vercel AI SDK
    A dashboard in Open WebUI
    An MCP App                                   page fusionnée dans le guide MCP Apps (lien)
    Conversations in A2UI, json-render, Markdoc  generative-ui/README.md (une entrée au lieu de quatre)
Guides
  Get started                                    guides/index.md (raccourci)
  The three setups
    1 · Static page                              + « Charts in your docs » (fusion)
    2 · Your backend
    3 · Sandbox                                  sans la section « look » (renvoi)
  Your metrics engine
    Your metrics engine                          + The contract + Test your engine (fusion)
    Measures and SQL                             + A file of measures (fusion)
    Cube, MetricFlow, dbt Semantic Layer         3 pages en une
    Supabase                                     démo en ligne vérifiée sur un vrai projet, contrôlée chaque semaine
    Write a connector for your engine            + « Another engine » de api.md
  Generative AI
    Generative AI                                + The conversation loop (fusion)
    Evaluations and observability                2 pages en une
    A2UI, json-render and Markdoc
    MCP Apps                                     + la page d'exemple MCP App (fusion)
  In your apps
    React, Vue, Svelte
    Python, FastAPI, Streamlit                   + « Streamlit seul ou avec BI Components » (de compare/streamlit.md)
    Theme, layout, formats, language             + Layout (fusion)
    Custom charts and scripts
    Many apps, one engine                        sans la section « Versions » (renvoi vers Install)
  Run it
    Install and versions
    Security model
    JavaScript API
Components
Compare
  When to use something else                     un seul tableau de tous les produits
  Building it yourself, or a chart from the model   build-it-yourself + llm-charts
  Assistants and data agents                     assistants + nao
  Generative UI frameworks                       generative-ui (raccourci)
  BI tools                                       lightdash + rill
  Reports as code                                evidence + dbt-charts + mosaic
  Embedded analytics                             luzmo + embeddable + metabase + cube
```

Hors menu mais gardés et liés depuis leur guide : les pages `a2ui.html`, `json-render.html`, `markdoc.html` (depuis leur README).

---

## 3. Décisions, par domaine

Effort : S, environ une demi-journée d'agent ; M, une à deux journées.

### 3.0 Principe : une version en ligne, deux sources

Quelqu'un qui copie un exemple veut un point de départ qui marche seul. Un exemple qui mélange le mode statique et le bac à sable lui fait emporter du code qui ne lui sert pas (un Host, un `resolveQuery`, un serveur), sans savoir ce qu'il peut enlever. Règle :

- **Le site fait tourner une seule version de chaque exemple.**
- **La page donne deux liens : « Source : statique · bac à sable »**, vers deux dossiers GitHub séparés, chacun complet et copiable seul. En comparant les deux, on voit ce que le bac à sable ajoute : le même `dashboard.html`, un Host avec le `resolveQuery` du moteur, et `embedDashboard`.
- **Toute source liée est testée en CI**, même si elle ne tourne pas sur le site : un test e2e court par version (le tableau de bord s'affiche, une requête passe). Une source jamais lancée casse en silence, et c'est celle qu'on copiera.
- **Le `dashboard.html` est le même dans les deux dossiers** : chacun garde sa copie, pour rester copiable seul, et un test vérifie qu'elles sont identiques. C'est ce qui prouve « même tableau de bord, autre emballage ».

Où l'appliquer, et quelle version tourne sur le site :

| Exemple | En ligne | Sources |
|---|---|---|
| Sales dashboard (DuckDB-WASM) | statique | statique ; bac à sable (DuckDB-WASM dans le Host) |
| React app | **bac à sable** (le changement de lecteur montre les droits appliqués par le serveur) | statique ; bac à sable. L'app actuelle, qui a les deux onglets, est décomposée en deux apps |
| Vue app | statique | statique ; bac à sable. Même décomposition |
| Svelte app | statique (Svelte n'a besoin d'aucune enveloppe : les balises telles quelles) | statique ; bac à sable. Les deux routes actuelles (`/` et `/sandbox/`) deviennent deux apps |
| Supabase | statique | statique ; bac à sable (le Host appelle `bi.bi_query` avec le jeton de l'utilisateur connecté, le cadre n'a pas de réseau) |
| Cube | statique (depuis le navigateur) | statique ; bac à sable (l'actuel `dashboard.html`) |
| Dashboard on a FastAPI backend | statique | statique ; bac à sable (le Host transmet au même serveur) |

Pas de deuxième version pour le playground (son but est de générer des tableaux de bord), les bibliothèques d'agents et les conversations (toujours en bac à sable), Open WebUI et Streamlit (leur propre façon d'afficher), les deux exemples « A model-written dashboard » (déjà en bac à sable) et Data from any API.

### 3.0 bis Trois axes : front, mode, moteur

Nos exemples combinent trois axes indépendants :

| Axe | Question pour le lecteur | Valeurs |
|---|---|---|
| **Front** | Où s'affiche le tableau de bord ? | HTML, React, Vue, Svelte, Docusaurus, Streamlit ; dans un chat : AI SDK, Open WebUI, MCP App, A2UI, json-render, Markdoc |
| **Mode** | Qui écrit le tableau de bord ? | Vous : **statique**. Un modèle : **bac à sable** |
| **Moteur** | Qui répond aux requêtes ? | **DuckDB-WASM dans le navigateur** (fichier de mesures ou SQL direct), FastAPI (fichier de mesures, MetricFlow, dbt Semantic Layer, vues), Cube, Supabase |

Plus de cent combinaisons : un exemple par combinaison est impossible, et des combinaisons prises au hasard donnent l'impression d'un catalogue sans logique. Or les axes sont indépendants **par construction**, et c'est le message du produit : **un tableau de bord, n'importe quel front, n'importe quel moteur**. Changer d'axe ne change qu'un morceau :

- **front** : l'enveloppe (rien pour HTML et Svelte, un composant pour React et Vue, un outil pour un chat) ;
- **mode** : le HTML posé dans la page, ou passé à `embedDashboard` ;
- **moteur** : en statique, la balise source (`<source-table>` pour DuckDB-WASM, `<source-api>`, `<source-cube>`, `<source-supabase>`) ; en bac à sable, le `resolveQuery` du Host.

Présentation :

1. **Une page « Assemble yours »** en tête des exemples, en trois questions (où, qui écrit, qui répond). Chaque réponse montre le seul morceau qui change, en quelques lignes tirées d'un exemple testé (inclusion `--8<--`, jamais recopiées), et renvoie vers l'exemple qui tourne le plus proche.
2. **Un tableau moteurs × modes** (DuckDB-WASM, FastAPI, Cube, Supabase × statique, bac à sable) : dans chaque case, la balise source ou le `resolveQuery`, tirés des sources testées des PR 6 à 8. C'est la page de référence des moteurs (PR 11), reprise en bref par « Assemble yours ».
3. **Les exemples couvrent chaque valeur de chaque axe au moins une fois**, pas toutes les combinaisons. Couverture actuelle : DuckDB-WASM (HTML statique et bac à sable, Vue, Svelte, les deux exemples de bac à sable), FastAPI (React, les chats), Cube et Supabase (HTML, deux sources). Les chats ne tournent que sur FastAPI : le tableau moteurs × modes montre comment en changer. On n'ajoute pas d'exemple pour remplir une case.
4. **Le menu des exemples suit les axes** : Start, By engine, By front, In a chat (§2).
5. **Le même tableau de bord de référence partout**, sur les mêmes mesures (`revenue`, `orders`, `avg_order_value`). Les tests « `dashboard.html` identique » (`tests/example_sources.test.mjs`) sont la preuve que les axes sont indépendants.
6. Plus tard, si ça vaut le coup : un configurateur qui assemble le code à partir des mêmes morceaux testés.

### 3.1 Exemples

| Exemple | Décision | Raison | Ce qu'on perd | Effort |
|---|---|---|---|---|
| Playground (FastAPI) | **Garder** | Le cas central en une page : conversation, bac à sable, droits du lecteur, page hostile. Sert aussi l'API de `fastapi-direct` et des apps React, Vue et Svelte | — | — |
| Playground sur Streamlit | **Retirer le service**, garder le code (`playground/servers/streamlit`, testé dans le job `python`) | Le même playground une deuxième fois ; un service à une instance, affinité de session, timeout 3600 s | La démo en ligne de l'interface dans Streamlit ; reste lançable en local | S |
| In a Streamlit app (`streamlit-basic`) | **Garder** | Le cas d'origine est dans Streamlit ; la page dit « Start here » | — | — |
| Sales dashboard | **Garder**, en ligne en statique, deux sources (§3.0) | La page de référence, statique, sans coût ; sa source bac à sable montre le même tableau de bord avec DuckDB-WASM dans le Host | — | S |
| Metrics explorer | **Garder**, gelé (stratégie) | Statique, sans coût ; montre `<metrics-explorer>` | — | — |
| GitHub stars | **Fusionner** dans « Data from any API » | Seul exemple, avec Conference proposals, qui montre les composants sur n'importe quelle API JSON, dans le navigateur, sans moteur ni backend : une porte d'entrée simple. Les deux disent la même chose, une page suffit. Les API sont sur `unytics.io`, donc les nôtres | Une page à part ; son idée (un script récupère des lignes et les donne à `<source-table>`) devient un court encart de la page fusionnée | S |
| Conference proposals | **Garder**, devient « Data from any API » | Base de la fusion, le plus riche : JSON imbriqué, `<source-view>` qui l'aplatit en SQL, `<bar-chart-grid>` aux barres qui filtrent. Ajouter une phrase : sans moteur, ni mesures certifiées ni droits par lecteur, donc pour des données publiques ou de démo | Rien | S |
| Cube from the browser | **Garder**, en ligne en statique, deux sources (§3.0) ; y fusionner Cube through your backend | Cube est la couche sémantique la plus répandue ; un seul exemple Cube suffit. La source bac à sable vient de l'actuel `dashboard.html` | — | M |
| Cube through your backend | **Fusionner** dans la page Cube ; **retirer le service** `cube-backend` | Même tableau de bord que `fastapi-direct`, répondu par Cube ; un deuxième service Cube | La version en ligne ; reste lançable en local et testé dans le job `cube` | S |
| A dashboard on a FastAPI backend | **Garder**, en ligne en statique, deux sources (§3.0) | Le setup 2, sur le serveur du playground, sans coût propre ; la source bac à sable transmet les requêtes du cadre au même serveur | — | S |
| Host with a semantic layer | **Garder**, renommer « A model-written dashboard, on named measures », en ligne et dans le menu | Le plus petit exemple de bac à sable à lire, statique, sans coût. « Host » est du jargon (repris des MCP Apps) : il dit un rôle technique, pas ce qu'on voit ; le mot reste dans les guides. `host.html` devient `index.html` (lien absolu dans le menu) | Rien (ancienne adresse redirigée) | S |
| Host with direct queries | **Garder**, renommer « A model-written dashboard, with direct SQL », en ligne et dans le menu | Une des forces du projet : interroger les données en SQL sans avoir prédéfini de mesures. Une app à part, et non un onglet de la précédente : celui qui copie un exemple n'emporte qu'une façon d'interroger (§3.0). Chaque page renvoie vers l'autre en une phrase | Rien (ancienne adresse redirigée) | S |
| Chat on the Vercel AI SDK | **Garder** (service en ligne) | Le pont le plus répandu vers un chat ; mode enregistré, sans clé | — | — |
| Chat on CopilotKit | **Retirer** (code, service, image, job) | Même app Next.js que l'AI SDK, à un framework près ; CopilotKit 1.91 et Next.js 16 à suivre | La démo CopilotKit ; dix lignes dans le guide Generative AI montrent l'outil `show_dashboard` | M |
| MCP App | **Garder** le service jusqu'à la vérification dans un vrai client (feuille de route, item 3) ; **fusionner** sa page dans le guide MCP Apps | Probable mais non prouvé ; deux pages disent la même chose | Une page d'exemple séparée | S |
| Open WebUI | **Garder** (pas de service en ligne : Docker en local) | Un besoin d'un grand réseau de distribution : un chat auto-hébergé, avec le modèle de son choix, sur ses propres chiffres, soit le cas central. L'exemple MCP App ne le remplace pas : Open WebUI 0.14 affiche les MCP Apps, mais demande une confirmation à chaque appel d'outil, donc à chaque requête du tableau de bord ; le serveur d'outils OpenAPI de l'exemple n'en demande pas. Reste à l'essayer avec un vrai modèle (feuille de route, item 3) | — | — |
| React app, Vue app | **Garder** deux pages, **décomposer** chaque app en deux sources (§3.0) : React en ligne en bac à sable, Vue en ligne en statique | Les enveloppes `bi-components/react` et `/vue` sont publiées ; une app qui mélange les deux modes se copie mal | Rien : les deux modes restent visibles sur le site, l'un sur React, l'autre sur Vue | M |
| Svelte app | **Garder**, décomposer en deux sources (§3.0), en ligne en statique | Svelte est de plus en plus utilisé, et l'exemple montre une chose utile : les balises marchent telles quelles, sans enveloppe. Coût : `BASE_PATH` dans `build_apps.mjs` et un test e2e, acceptables | Rien | S |
| Docusaurus site | **Garder**, une version en ligne ; **supprimer son `package-lock.json`** | Docusaurus est très répandu pour la documentation et fait venir du monde, comme Supabase. C'est aussi en le construisant qu'on a trouvé la boucle de rendu sous Babel « loose ». Le coût venait surtout du lockfile (18 500 lignes) et du build, le plus lent du job `docs`. Sans lockfile : versions bornées dans `package.json` (`~` sur la version de Docusaurus : correctifs seulement), et le build ne tourne que quand son dossier ou la librairie (`src/`, `dist/`) change, à la publication du site et une fois par semaine. Une version cassante d'une dépendance se voit alors dans le contrôle hebdomadaire, pas dans une PR sans rapport ; et on teste ce qu'obtient un nouvel utilisateur qui fait `npm install` | Rien | S |
| Conversations A2UI, json-render, Markdoc | **Garder**, une seule entrée de menu | Pages statiques, sans service ; seules démonstrations des paquets publiés | Trois entrées du menu | S |
| Supabase | **Garder**, dans le menu, en ligne en statique, deux sources (§3.0) | Démo en ligne vérifiée le 9 décembre 2026 sur un vrai projet (#115) : deux comptes, sécurité par ligne selon le JWT, refus des visiteurs anonymes, des mesures inconnues et des injections, audit et conformité au vert ; `supabase-demo.yml` refait ce contrôle chaque semaine. Pas d'utilisateur à ce jour : pas de nouvelle fonction sans demande. Reste ouvert : `check-supabase` ne se connecte pas au pooler de sessions avec les pilotes Node | — | — |
| `data/`, `metricflow/` | **Garder** | Données et projet dbt communs aux tests et au playground | — | — |

### 3.2 Services en ligne

| Service Cloud Run | Décision | Raison |
|---|---|---|
| `bi-components-playground` | Garder | Cœur, et API des exemples |
| `bi-components-streamlit` (playground Streamlit) | Retirer | Doublon du playground |
| `bi-components-streamlit-example` | Garder | Cas d'origine |
| `bi-components-cube` | Garder | Page Cube et moteur Cube du playground |
| `bi-components-cube-backend` | Retirer | Deuxième démo Cube |
| `bi-components-ai-sdk` | Garder | Seul chat en ligne |
| `bi-components-copilotkit` | Retirer | Doublon de l'AI SDK |
| `bi-components-mcp-app` | Garder, sous condition | À vérifier dans un client ; à retirer si personne ne le vérifie d'ici 2.0.0 |

À la main, par le mainteneur, après la fusion de la PR qui les retire : `gcloud run services delete` pour les trois services, puis supprimer les images du registre.

### 3.3 Guides

| Guide | Décision | Raison | Ce qu'on perd | Effort |
|---|---|---|---|---|
| Get started | **Raccourcir** (1 325 → 700 mots) | Retirer « Three ways to ask for data » (dit dans Measures and SQL) et « How it fits together » (dit dans l'API) | — | S |
| Static page | **Garder**, + « Charts in your docs » | La doc est un cas du setup 1 ; MkDocs, Docusaurus et Markdoc tiennent en une section | Une page | S |
| Your backend | **Raccourcir** (2 326 → 1 400) | La section 3 répète les trois sortes de requêtes ; « A PDF on the server » est un détail | — | S |
| Sandbox | **Raccourcir** (3 073 → 1 800) | La section 6 « Give dashboards a look » double Customization ; le tableau « can / cannot » double Security | — | S |
| Your metrics engine | **Fusionner** avec The contract et Test your engine (5 950 → 3 000) | Trois pages pour un même objet ; la page dit elle-même « the same contract is in two JSON Schemas… see The contract », puis « see Test your engine » | Deux adresses | M |
| Measures and SQL | **Fusionner** avec A file of measures (2 717 → 1 500) | Deux pages au nom presque identique ; l'accueil envoie « file of measures » vers la première | Une adresse | M |
| MetricFlow, dbt Semantic Layer, Cube | **Fusionner** en une page (5 728 → 2 500) | Mêmes sections (Names, What it answers, Comparisons, What it refuses, Security) écrites trois fois ; dbt SL dit déjà « the same as the MetricFlow engine » | Trois adresses | M |
| Supabase | **Garder**, raccourcir (1 996 → 1 200) en gardant les sections « The keys » et « The live demo » | Voir l'exemple | — | S |
| Write a connector | **Garder**, + « Another engine » d'api.md | Même sujet, deux endroits | — | S |
| Generative AI | **Fusionner** avec The conversation loop (3 471 → 2 000) | « Connect a model » renvoie à la boucle, qui redit les quatre étapes | Une adresse | M |
| Evaluations, Observability | **Fusionner** (3 639 → 2 000) | La moitié d'Observability (« from a logged question to an evaluation case ») est un passage vers les évaluations ; l'historique des tokens de 1.7.0 dans Evaluations est à couper | Une adresse | M |
| A2UI, json-render, Markdoc catalogs | **Raccourcir** (2 239 → 1 500) | Markdoc est aussi longuement dans compare/generative-ui | — | S |
| MCP Apps | **Garder**, + la page d'exemple | Deux pages, un même serveur | — | S |
| React, Vue, Svelte | **Raccourcir** (2 156 → 1 400) | Le code des apps est déjà dans la page d'exemple fusionnée | — | S |
| Python, FastAPI, Streamlit | **Garder**, + Streamlit de compare | Le cas d'origine ; « Four examples, one engine » à mettre à jour (moins d'exemples) | — | S |
| Theme, formats, language + Layout | **Fusionner** (2 778 → 1 800) | `layout.css` est une partie du thème ; trois endroits pour le look d'un frame | Une adresse | S |
| Custom charts and scripts | **Garder** | Court, unique | — | — |
| Many apps, one engine | **Raccourcir** (1 727 → 1 100) | « Versions » double Install, avec des numéros périmés | — | S |
| Install and versions | **Garder**, corriger les poids | Les poids datent de 1.8.0 | — | S |
| Security model | **Garder** (référence), corriger | C'est la page que les autres doivent citer au lieu de la répéter ; une phrase fausse sur les navigateurs | — | S |
| JavaScript API | **Raccourcir** (5 316 → 4 000) | Référence ; retirer la prose qui redit Sandbox et Your metrics engine | — | S |

### 3.4 Comparaisons

Règle pour les pages fusionnées : un tableau par produit (« choisissez X si… / BI Components si… »), une ligne « écrit le … à partir de la version … », pas de « same dashboard, twice » ni de « Technical choices ». Ce sont ces blocs de code et ces analyses qui vieillissent le plus vite.

| Page | Décision | Raison | Ce qu'on perd | Effort |
|---|---|---|---|---|
| When to use something else | **Garder**, un tableau de tous les produits avec une ligne chacun | Seule page qu'un visiteur lit en entier | — | S |
| Building it yourself + A chart written by the model | **Fusionner** | Le vrai concurrent (stratégie) ; le graphique écrit par le modèle est le « fait soi-même » du LLM | Une adresse | S |
| Claude and ChatGPT + nao | **Fusionner** : « Assistants and data agents » | Même question : un agent prêt à l'emploi ou votre app | Le détail de nao (2 984 mots) | S |
| Generative UI | **Raccourcir** (2 720 → 1 200) | La partie Markdoc / Evidence double compare/evidence et le guide des catalogues | — | S |
| Lightdash + Rill | **Fusionner** : « BI tools » | Deux outils de BI complets ; même conclusion | Les deux « same dashboard » et « technical choices » (6 400 mots) | M |
| Evidence + dbt Charts + Mosaic | **Fusionner** : « Reports as code » | Trois formats de rapport ou de visualisation écrits par des développeurs | Trois analyses longues (9 600 mots) | M |
| Streamlit | **Déplacer** dans le guide Python (10 lignes) | Complémentaire, pas concurrent : le cas d'origine est dans Streamlit | La comparaison détaillée (2 994 mots) | S |
| Luzmo + Embeddable + Metabase + Cube | **Fusionner** : « Embedded analytics » | Quatre pages courtes de même forme ; « Cube as the engine » va dans le guide Cube | Quatre adresses | S |

### 3.5 Accueil, README, référence

| Page | Décision | Raison | Effort |
|---|---|---|---|
| Accueil (`docs/index.md`) | **Raccourcir** (1 226 → 800) : garder le héros, la démo à onglets, « In production », la sécurité en trois lignes ; réduire « Why not build it yourself » à un lien | Le pitch, les trois setups et la sécurité y sont, puis dans le README, puis dans Get started | S |
| `README.md` | **Raccourcir** (1 729 → 900) : pitch, image, trois extraits, cinq liens ; retirer « Where to get the files » (Install), la liste « Documentation » qui recopie le menu ; corriger « Ideas » | Recopie l'accueil et Get started ; dit des choses fausses (§4) | S |
| Components | **Garder** (référence de 10 500 mots, vivante) | La référence des balises ; hors du périmètre de cette cure | — |
| `examples/README.md` | **Réécrire** (2 327 → 1 000) : un tableau « vous voulez → ouvrez », puis la liste | Trois tableaux et une section « run locally » qui redisent les pages | S |

---

## 4. Doublons et contradictions

### Doublons

| Sujet | Écrit à | Garder à |
|---|---|---|
| Les trois sortes de requêtes (mesures nommées, expressions SQL, requêtes nommées) | `guides/index.md:113-125`, `guides/your-server.md:203-220`, `guides/measures-and-sql.md:1-13`, `guides/your-server.md:158-232`, `guides/model-in-your-app.md:103-131`, `guides/page-or-app.md:155-179` | Measures and SQL ; ailleurs, une phrase et un lien |
| Ce qu'un tableau de bord peut et ne peut pas faire | `guides/model-in-your-app.md:300-309`, `guides/generative-ai.md:171-182`, `guides/security.md:16-41`, `index.md:181-187`, `README.md:25`, `README.md:146-152` | Security model |
| « Les vérifications du navigateur sont une première ligne » | `guides/security.md:9,36-37,85`, `guides/platform.md:91`, `guides/your-server.md:280`, `guides/generative-ai.md:33`, `guides/generative-ui-catalogs.md:83`, `guides/cube.md:197`, `compare/generative-ui.md:68`, `index.md:185`, `README.md:25,86` | Security model, une fois |
| Le look d'un frame | `guides/model-in-your-app.md:234-283`, `guides/customization.md:215-231`, `guides/layout.md` | Theme, layout, formats, language |
| La structure de chaque moteur | `guides/metricflow.md:112-168`, `guides/cube.md:97-162`, `guides/dbt-semantic-layer.md:78-125` (et `:92` « the same as the MetricFlow engine ») | Page fusionnée, un tableau des différences |
| Le contrat | `guides/your-server.md:1-16`, `guides/contract.md:1-10`, `guides/conformance.md`, `guides/api.md:56-134` (« The query », `meta`) | Your metrics engine ; l'API renvoie |
| Écrire son connecteur | `guides/api.md:419-438`, `guides/engines.md` | Write a connector |
| Valider un tableau de bord | `guides/generative-ai.md:94-135`, `guides/api.md:322-394`, `guides/python.md:94-145`, `README.md:132-136` | API pour la référence, Generative AI pour l'usage, Python en trois lignes |
| La boucle de conversation | `guides/generative-ai.md:79-92`, `guides/claude-chatgpt.md` | Generative AI fusionné |
| « How it fits together » | `guides/index.md:127-139`, `guides/generative-ai.md:9-27`, `guides/api.md:5-30` | API |
| Versions et épinglage | `guides/install.md:110-115`, `guides/platform.md:142-174`, `README.md:88-97`, en-tête de `CHANGELOG.md` | Install and versions |
| Docusaurus | `guides/docs-pages.md:29-149`, `examples/docusaurus-site.md` | Une section courte de Static page, qui renvoie vers l'exemple |
| Les apps par framework | `guides/frameworks.md:111-267`, `examples/react-app.md`, `examples/vue-app.md`, `examples/svelte-app.md` | Guide pour les principes, une page d'exemple pour le code |
| Le serveur MCP | `guides/mcp-apps.md:55-76`, `examples/mcp-app.md` | MCP Apps |
| « Pas encore essayé dans un client MCP » | `guides/mcp-apps.md:108,117`, `examples/mcp-app.md:19`, `examples/README.md:75`, `compare/assistants.md:61`, `examples/mcp-app/README.md:61` | MCP Apps, une fois |
| Markdoc et Evidence | `compare/generative-ui.md:74-190`, `compare/evidence.md:116-133`, `guides/generative-ui-catalogs.md:192-255` | Le guide des catalogues ; une ligne dans les comparaisons |
| Cube comme moteur | `compare/cube.md:12-26`, `guides/cube.md` | Guide |
| Streamlit | `guides/python.md:37-70`, `guides/claude-chatgpt.md:111`, `compare/streamlit.md`, `examples/streamlit-basic/README.md` | Guide Python |
| Le pitch (moteur, LLM, sécurité, cas en production, trois setups) | `index.md`, `README.md`, `guides/index.md`, `compare/index.md:22-30` | Accueil ; le README le résume |

### Contradictions et phrases périmées

| Où | Ce qui est écrit | Ce qui est vrai |
|---|---|---|
| `guides/install.md:13-22` | Poids « in version 1.8.0 » : `bi-components.js` 68 kB compressés, Host 39 kB | `scripts/sizes.json` : 103 kB et 54 kB. La stratégie le dit (106 kB) |
| `guides/security.md:41` | « Checked in Chromium… Other browsers have not been tested » | Les tests e2e tournent dans Chromium, Firefox et WebKit (`tests.yml`, job `browsers`) ; l'accueil le dit (`index.md:173`) |
| `guides/generative-ai.md:96`, `:98` | `<scatter-chart>` donné comme « a tag that does not exist » | C'est une balise (`components.md:11`, `api.md:362`, `src/manifest.js:186`) |
| `guides/platform.md:148,153,155` | « `1.8.0` », « apps on 1.7.0 and on 1.8.0 », « BI Components 1.8.0, contract 1 » | La même page épingle 1.10.0 (`:29`, `:151`) |
| `docs/examples/mcp-app/README.md:33` | « Before 1.6.0 is published, use the build of the main branch » | 1.10.0 est publiée |
| `README.md:215` | « Ideas: more engines plugged in (warehouses), layout components (tabs, columns), more examples » | `<tab-group>` existe ; la stratégie arrête les intégrations et les exemples |
| `README.md:148`, `guides/generative-ai.md:3` | « A dozen declarative tags » | 27 balises (`components.md:9-17`) |
| `README.md:185` | « The React and Vue apps of the examples » | Il y a aussi Svelte |
| `guides/supabase.md:11` | `cdn.jsdelivr.net/npm/bi-components/dist/bi-components.js`, sans version | Partout ailleurs, la règle est d'épingler (`platform.md:151`, `install.md:65`) |
| `guides/cube.md:95`, `examples/cube/README.md:82` | « The Docker file… was not run » | `deploy-playground.yml` construit `docs/examples/cube/Dockerfile` et le déploie sur Cloud Run |
| `examples/README.md:34` | Le playground répond « by a file of measures or by MetricFlow, or by Cube » | Il a aussi le dbt Semantic Layer et les vues (« Exploration (views) ») |
| `guides/evals.md:181`, `guides/install.md:22`, `guides/custom-charts.md:48` | Historique des versions 1.7.0 et 1.8.0 dans le texte | À sa place dans le CHANGELOG |
| `strategy.md` §0, §5 | « quatre services Cloud Run » | Huit (§3.2) |

---

## 5. Plan, en petites PR

**Plan terminé** : les lignes 1 à 14 sont fusionnées sur main (9 décembre 2026). La ligne 15 a été annulée : le mainteneur garde le gel comme une décision de notre analyse stratégique, sans bandeau sur le site ni règle dans `CONTRIBUTING.md` (#133, revenu).

Chaque PR se fusionne seule, passe `mkdocs build --strict`, et ne casse aucune adresse publiée.

**Comment le site redirige aujourd'hui.** Deux mécanismes, déjà en place :

- **`mkdocs-redirects`** (`plugins.redirects.redirect_maps` de `mkdocs.yml`, sept entrées) : une page retirée devient une page HTML qui renvoie vers la nouvelle. Il ne marche que pour les pages Markdown. Il sait viser une ancre (`old.md: new.md#section`) depuis la version 1.2 (à vérifier dans la première PR qui s'en sert).
- **Le Worker Cloudflare** (`.github/workflows/cloudflare/worker.js`, liste `MOVED`, réponse 301) : seulement sous `unytics.io/bi-components/examples*` (routes de `wrangler.toml`). C'est lui qui doit rediriger les apps et services retirés (`examples/copilotkit/live`, `examples/playground-streamlit`, `examples/cube-backend/app`), parce que ce ne sont pas des pages Markdown. Ajouter chaque entrée à `tests/router_worker.test.mjs`.

À ajouter dès la PR 1 : `validation: { anchors: warn }` dans `mkdocs.yml`, pour que `--strict` attrape aussi les ancres cassées par les fusions.

| # | PR | Contenu | Redirections | Effort |
|---|---|---|---|---|
| 1 · **Fait (#117)** | Corriger ce qui est faux | Toutes les lignes du tableau « Contradictions » (§4), sauf celles réglées par une fusion ; `validation.anchors` | Aucune | S |
| 2 · **Fait (#118)** | Retirer CopilotKit | Dossier, page, image et service de `deploy-example-apps.yml`, job `example-apps`, `APPS` du Worker, `deploy.sh` | `mkdocs-redirects` : `copilotkit.md` → `examples/ai-sdk.md` ; Worker : `examples/copilotkit/live` → `examples/ai-sdk/live` | M |
| 3 · **Fait (#120)** | Retirer deux services en double | `playground-streamlit` et `cube-backend` : déploiement, Worker, `deploy.sh`, purge ; fusion de `cube-backend.md` dans `cube.md` ; le job `cube` garde le test local de `Dockerfile.app` ou le retire | Worker : `examples/playground-streamlit` → `examples/playground`, `examples/cube-backend` → `examples/cube` ; `mkdocs-redirects` : `cube-backend.md` → `cube.md` | S, puis suppression des services par le mainteneur |
| 4 · **Fait (#121)** | Fusionner les deux exemples sur API externe en « Data from any API » | `conference-proposals.md` devient la page (titre, phrase « sans moteur »), `github-stars.md` y devient un encart, liens mis à jour (`static-page.md`, `examples/README.md`) | `mkdocs-redirects` : `github-stars.md` → la page fusionnée ; Worker : `github_stars` pointe vers elle | S |
| 5 · **Fait (#122)** | Docusaurus sans lockfile | `package-lock.json` supprimé ; versions bornées dans `package.json` (`~` sur Docusaurus) ; `npm install` au lieu de `npm ci` pour cette app ; son build ne tourne que si son dossier, `src/` ou `dist/` change, à la publication et dans un contrôle hebdomadaire (`schedule`) | Aucune | S |
| 6 · **Fait (#123)** | Décomposer React, Vue et Svelte en deux sources chacune (§3.0) | `APPS` de `scripts/build_apps.mjs` et de `versioned_library.py` (une app de plus par framework, une seule publiée : React en bac à sable, Vue et Svelte en statique), un test e2e par source, le test des `dashboard.html` identiques, job `apps`, `exclude_docs` ; liens « Source : statique · bac à sable » sur les trois pages | Worker : l'adresse de la version qui n'est plus publiée (React statique, Vue et Svelte bac à sable) vers celle qui l'est | L |
| 7 · **Fait (#124)** | Deux sources pour Sales dashboard et FastAPI (§3.0) | Pour chacun, un dossier bac à sable à côté de la version publiée, son test e2e, le test des `dashboard.html` identiques, les liens sur la page | Aucune | M |
| 8 · **Fait (#125)** | Deux sources pour Cube et Supabase (§3.0) | Idem ; Cube : la version bac à sable vient de l'actuel `dashboard.html` (après la PR 3, qui a fusionné la page backend) ; Supabase : le Host appelle `bi.bi_query` avec le jeton de l'utilisateur connecté, le cadre n'a pas de réseau | Aucune | M |
| 9 · **Fait (#126)** | Menu des exemples, `examples/README.md` et la page « Assemble yours » | Menu par groupes selon les axes (§2, §3.0 bis : Start, By engine, By front, In a chat), Examples reste le premier onglet ; nouvelle page « Assemble yours » (trois questions, morceaux inclus depuis les sources testées) ; une entrée pour les conversations, les deux exemples de bac à sable renommés (« A model-written dashboard, on named measures / with direct SQL »), `host.html` → `index.html`, un lien de l'un vers l'autre, page MCP App fusionnée dans le guide | `examples/mcp-app.md` → `guides/mcp-apps.md#run-the-example` ; Worker : `sandbox-semantic-layer/host.html` et `sandbox-direct-queries/host.html` → l'`index.html` de leur dossier | S |
| 10 · **Fait (#130)** | Comparaisons : 16 → 7 | Les cinq pages fusionnées, la page Streamlit dans le guide Python, `compare/index.md` en un tableau | Onze entrées `mkdocs-redirects` (par ex. `compare/rill.md` → `compare/bi-tools.md`) | M |
| 11 · **Fait (#131)** | Guides du moteur | Your metrics engine + contract + conformance ; Measures and SQL + measures ; Cube + MetricFlow + dbt SL ; le tableau moteurs × modes (DuckDB-WASM, FastAPI, Cube, Supabase × statique, bac à sable ; §3.0 bis), morceaux inclus depuis les sources testées | Cinq entrées, avec ancres (`guides/contract.md` → `guides/your-server.md#the-contract`…) | M |
| 12 · **Fait (#127)** | Guides de l'IA | Generative AI + conversation ; Evaluations + observability | Deux entrées | M |
| 13 · **Fait (#129)** | Guides des apps | Customization + layout ; docs-pages dans Static page ; section 6 de Sandbox réduite à un lien ; connecteur d'api.md dans engines ; versions de platform dans install | Deux entrées | M |
| 14 · **Fait (#132)** | Raccourcir le reste, accueil et README | Les cibles de mots de §3 ; dédoublonner l'accueil et le README | Aucune | M |
| 15 · **Annulé** | Écrire le gel | Bandeau « gelé : corrections seulement » sur Metrics explorer, A2UI et json-render ; règle dans `CONTRIBUTING.md` (feuille de route, item 7) | Aucune | S |

**Hors de ce plan, côté bibliothèque** (une PR à part, qui touche `src/`, avec sa ligne CHANGELOG sous « Fixed ») : un test CI de la librairie recompilée par Babel en mode « loose », comme le font Docusaurus, Create React App ou un vieux Webpack (une page simple doit s'afficher), puis le code rendu compatible (pas de `[...map]` ni de `[...set]`). Elle peut passer à tout moment ; la PR 5 en profite. **Fait (#119)** : `Array.from()` au lieu d'étaler un Map, un Set, un itérateur, une liste du DOM ou un texte ; un test navigateur affiche et filtre une page avec `dist/` recompilé comme le fait Docusaurus, et `tests/babel_loose.test.mjs` refuse ces formes dans `src/` et `packages/`.

**Ordre et parallélisme.**

1. **PR 1** d'abord : sans risque, elle ne retire rien.
2. **Retraits, PR 2 et 3** : ils réduisent la CI et les services avant que les PR suivantes en ajoutent. Le mainteneur supprime ensuite les services Cloud Run arrêtés (`gcloud run services delete`).
3. **Exemples, PR 4 à 8**, l'une après l'autre : elles touchent toutes `mkdocs.yml`, `examples/README.md`, `scripts/build_apps.mjs` ou le Worker. La PR 8 suit la PR 3 (page Cube).
4. **Menu des exemples, PR 9**, en dernier dans ce groupe : elle réécrit le menu et `examples/README.md` une fois les exemples stables.
5. **Guides et comparaisons, PR 10 à 13**, en parallèle entre elles (fichiers distincts ; chacune ajoute ses entrées à `redirect_maps` : en cas de conflit sur ce bloc, garder les deux). Puis **PR 14** (raccourcir le reste) et **PR 15** (gel).

**Au CHANGELOG**, dans « Unreleased », une section **Documentation** (aucun changement de la bibliothèque, aucune balise touchée ; la PR Babel a sa propre ligne sous « Fixed ») :

- Merged: the examples GitHub stars and Conference proposals, now one example "Data from any API".
- Renamed: the examples Host with a semantic layer and Host with direct queries, now "A model-written dashboard, on named measures" and "A model-written dashboard, with direct SQL". Their old addresses redirect.
- Changed: each example runs one version on the site and links to two sources, static and sandbox. The React, Vue and Svelte apps are split in two.
- Removed: the example CopilotKit chat. It is in the history of the repository, at tag `v1.10.0`. Its addresses redirect to the AI SDK chat.
- Removed: the online versions of the Streamlit playground, of the CopilotKit chat and of Cube through a backend. The FastAPI playground, the Streamlit example, Cube, the AI SDK chat and the MCP server stay online.
- Changed: the Docusaurus example installs the latest compatible versions (no lockfile) and builds only when it or the library changes, and weekly.
- Changed: guides merged (30 → 21) and comparisons grouped (16 → 7). Every former address redirects.
- Fixed: the sizes in *Install and versions*, the browsers in *Security model*, `<scatter-chart>` in *Generative AI*.

---

## 6. Questions pour le mainteneur

1. **Quel Streamlit en ligne ?** Réglé : `streamlit-basic` reste tel quel pour l'instant ; le playground Streamlit est retiré.
2. **« Geler » veut-il dire « encore testé en CI » ?** La stratégie (axe 4) dit oui ; ce brief dit non. Je propose de retirer plutôt que de geler pour CopilotKit : un exemple gelé sans test casse sans bruit, et la page reste en ligne.
3. **L'app Vue** : réglé. Gardée, en ligne en statique, avec ses deux sources ; React est en ligne en bac à sable.
4. **Le serveur MCP en ligne** : réglé, il reste en ligne.
5. **Cube** : réglé. En ligne, la version interrogée depuis le navigateur ; deux sources (statique, bac à sable) ; la version derrière un backend est décrite dans la même page, sans service en ligne.
6. **Supabase** : réglé. La démo en ligne est vérifiée sur un vrai projet (#115), le connecteur reste dans le menu.
7. **A2UI et json-render** : réglé, les trois conversations (A2UI, json-render, Markdoc) restent telles quelles.
8. **Ordre des onglets** : réglé, Examples reste en premier.
