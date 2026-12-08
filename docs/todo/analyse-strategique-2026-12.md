---
title: Analyse stratégique (décembre 2026)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : analyse stratégique et technique

*Décembre 2026. Rapport interne, écrit sans complaisance. Il porte sur le dépôt à son dernier commit (`0230b30`, #47), sur ses chiffres publics et sur le marché tel qu'il est aujourd'hui.*

---

## 0. En une page

**Verdict.** Le code est de bonne qualité, bien testé et pensé pour la sécurité, mieux que la plupart des projets open source de cette taille. **Le produit, lui, n'a pas encore trouvé son marché**, et sa feuille de route actuelle l'en éloigne : elle copie, fonctionnalité par fonctionnalité, des plateformes BI qui ont cent fois plus de moyens, alors que la seule idée vraiment différenciante du projet n'est ni mesurée, ni vendue, ni distribuée.

**Ce qui est rare et a de la valeur.** Peu d'outils savent faire ceci : **un tableau de bord écrit par quelqu'un en qui on n'a pas confiance (un LLM, un client) s'affiche dans une application, chaque requête est vérifiée, et chaque requête reçoit une réponse avec les droits de la personne qui regarde.** Tout le reste (graphiques, pivots, filtres, export) est devenu une commodité. Un agent de code l'écrit en quelques jours, et ce dépôt le prouve : les dix chantiers de la feuille de route ont été livrés entre le 4 et le 8 décembre.

**Chances de devenir un outil de référence, en l'état : faibles.** 13 étoiles, 0 fork, 0 issue externe, ~640 téléchargements npm par mois (dont une bonne part vient sans doute de la CI et des miroirs), un seul mainteneur. Le message parle à trois publics à la fois et ne convainc vraiment aucun des trois. Surtout, la vague « l'assistant fait le dashboard » (Claude Dashboards, ChatGPT, Gemini) a rendu inutile le cas le plus visible, « je demande un dashboard à un chatbot sur mes données internes ».

**Ce qui pourrait changer la donne.** Se repositionner sur **la couche de rendu gouvernée de l'analytique générative** : pour les éditeurs SaaS qui intègrent leur propre agent, et pour les fournisseurs de données qui veulent apparaître dans Claude, ChatGPT ou Copilot via MCP Apps. Cela suppose d'arrêter la course aux fonctionnalités et d'investir dans quatre choses que le projet n'a pas : **des preuves** (benchmarks de génération par LLM), **des connecteurs** (couches sémantiques, entrepôts), **un format interopérable** (JSON compatible A2UI / MCP Apps, à côté du HTML) et **de la distribution**.

**Faut-il investir ?** Oui, mais peu, de façon ciblée et avec des critères d'arrêt. Il faut 90 jours pour vérifier qu'au moins un vrai utilisateur externe (un SaaS, un fournisseur de données, un projet open source) l'adopte pour le cas « agent + droits du viewer ». Sans cela, la bibliothèque doit devenir l'infrastructure interne de produits verticaux Unytics, et non un produit en soi. Détails en §6 et §7.

---

## 1. Ce qu'est le dépôt, en faits

| | |
|---|---|
| Nature | Bibliothèque de Web Components (`<score-card>`, `<bar-chart>`, `<data-table>`…), sans framework, ECharts pour le rendu, DuckDB-WASM pour les fichiers |
| Trois modes | 1) page statique sur CSV/Parquet ; 2) votre backend via `<source-api>` ; 3) **bac à sable** : `embedDashboard()` + `resolveQuery`, HTML non fiable dans une iframe isolée |
| Extras | Validateur de dashboards (`validateDashboard`, CLI `npx bi-components validate`), manifeste et référence textuelle pour les modèles, fichier de mesures (YAML), paquet Python (portage des contrôles et du compilateur SQL, moteur DuckDB, composant Streamlit), serveur d'exemple MCP Apps |
| Taille | ~13 800 lignes de code cœur (JS + Python), ~1 100 lignes de doc de composants, 7 pages de comparaison, un CHANGELOG de 47 Ko |
| Qualité | 885 tests unitaires verts en 3,5 s ; 37 pages de tests navigateur, CI sur Chromium, Firefox et WebKit |
| Bundle | `bi-components.js` : **1,32 Mo minifié, 448 Ko gzip** (ECharts complet embarqué). Host : 109 Ko (39 Ko gzip) |
| Traction | 13 étoiles, 0 fork, 0 issue externe, ~640 téléchargements npm sur 30 jours, paquet PyPI **inexistant** (404) bien que documenté |
| Rythme | L'historique visible commence le 4 décembre 2026 : 50 commits en 4 jours, la plupart écrits par des agents de code |
| Licence | MIT |

---

## 2. Implémentation : le bon, le mauvais, le très mauvais

### 2.1 Le bon

1. **Le bon niveau d'abstraction pour un LLM.** Des balises déclaratives qui disent *quoi* montrer, jamais *comment* le calculer. La requête est décrite (mesures, dimensions, filtres), pas écrite. C'est exactement l'intuition de A2UI (Google), qui a atteint sa version 1.0 en novembre 2026 : un catalogue de composants approuvés et une sortie qui est une donnée, pas du code. BI Components l'a eue tôt et pour un domaine précis.
2. **Un modèle de sécurité pensé pour la menace réelle.** `docs/guides/security.md` est remarquable. Il couvre l'iframe `allow-scripts` sans `allow-same-origin`, une CSP `default-src 'none'`, une double iframe contre la navigation, des messages acceptés seulement depuis la bonne `event.source`, des requêtes reconstruites à partir d'un schéma strict, `restrictFilters` qui transforme une condition en liste de valeurs autorisées, des limites de débit sur les téléchargements et les liens, et une impression assainie puis verrouillée. Il dit aussi honnêtement ce qui reste à la charge de l'intégrateur (canaux via le Host, WebRTC, déni de service). Peu de projets écrivent ce genre de page.
3. **Une seule source de vérité pour la grammaire.** `src/manifest.js` produit à la fois la référence donnée au modèle, le validateur et le JSON du manifeste. Le validateur renvoie des erreurs écrites pour être réinjectées au modèle. C'est la bonne boucle (générer, valider, corriger).
4. **Les tests.** Il y a des fixtures partagées entre JS et Python (`tests/fixtures/*.json`), donc les deux portages refusent les mêmes requêtes et produisent le même SQL. Les tests e2e tournent sur trois navigateurs et incluent des tableaux de bord hostiles. Le niveau est rare pour un projet à un mainteneur.
5. **Zéro framework, zéro build côté utilisateur.** Une balise `<script>` suffit, et cela marche dans React, Vue, Svelte, Streamlit et dans une page statique. Le coût d'essai est très faible.
6. **Du soin sur les détails.** Les requêtes d'un rendu partent en un seul POST (`http-api.js`), un seul `run_queries` par rendu en MCP. L'état est dans l'URL, `describeView` dit au modèle ce qui est affiché, et l'export Excel est écrit par le Host et non par la frame. Le CHANGELOG explique la migration à chaque version.
7. **MCP Apps traité tôt et bien.** Le dashboard ne s'exécute jamais dans l'interface MCP. Il tourne dans une frame imbriquée, et la frame ne voit que ce que le serveur a vérifié. C'est le bon réflexe.

### 2.2 Le mauvais

1. **Une grammaire qui grossit et se complique.** La promesse est « une douzaine de balises et une poignée d'attributs ». La réalité, c'est une vingtaine de balises, une trentaine d'attributs partagés et **des mini-langages cachés dans des chaînes d'attributs** : `format="margin_rate:pct:bad<0.1:warn<0.2:good>=0.3"`, `format="M2:line:right"`, `axis="0..150000, right 0..1"`, `annotations="2026-03-01..2026-03-15:Sale, 2026-06-12:Launch"`. Chacun est une syntaxe de plus que le modèle peut mal écrire et que le validateur doit analyser. Le budget de la référence est passé de 12 000 à **20 000 caractères** (16 849 aujourd'hui) : il a été relevé plutôt que tenu. Chaque fonctionnalité ajoutée dégrade un peu la promesse centrale.
2. **Un bundle monolithique de 448 Ko gzip.** ECharts est embarqué en entier pour afficher trois cartes et un graphique en barres. C'est acceptable dans une iframe mise en cache, mais rédhibitoire pour un SaaS soucieux de ses Core Web Vitals, et c'est la première chose qu'un développeur front regardera (bundlephobia).
3. **Un seul dialecte SQL, DuckDB.** Le compilateur (`sql_compiler.js` / `sql.py`) et les règles de sécurité sont écrits pour DuckDB. Pour BigQuery, Snowflake ou Postgres, la doc renvoie à `sqlglot.transpile`. Or c'est justement là que sont les données des entreprises qui ont un vrai besoin.
4. **Pas de connecteur vers les couches sémantiques existantes.** Ni Cube, ni dbt Semantic Layer / MetricFlow, ni Snowflake Semantic Views, ni LookML, ni Malloy. Le « mode sémantique » demande à chaque équipe d'écrire son propre `resolveQuery`. Le fichier de mesures maison (#34) ajoute **un format de plus** dans un monde qui en a déjà trop, au lieu de lire ceux qui existent.
5. **Une seule devise nommée : `eur`** (`src/format.js`). Un développeur américain qui essaie la bibliothèque voit des euros partout, et le format `usd` n'existe pas. C'est un détail, mais un détail qui signale « projet local ».
6. **Une hygiène de release fragile.** `package.json` dit 1.5.0, le CHANGELOG annonce une 1.6.0 « Not released yet », et le guide MCP Apps épingle `bi-components@1.6.0` alors que cette version n'existe pas sur npm. Le guide Python dit `pip install bi-components` alors que PyPI répond 404. L'index de la feuille de route (`docs/todo/index.md`) présente encore comme « prochains développements » dix chantiers déjà livrés (#34 à #47).
7. **Une logique de sécurité dupliquée dans deux langages.** `host-bridge.js` est porté dans `spec.py`, et `sql_compiler.js` dans `sql.py`, avec un module `_js.py` qui émule les espaces, la longueur UTF-16 et la « truthiness » de JavaScript. Les fixtures partagées limitent le risque, mais chaque règle de sécurité doit être écrite et maintenue deux fois. Une divergence entre les deux, c'est une faille.
8. **Une documentation volumineuse et au style déroutant.** Elle est exhaustive, mais écrite dans un anglais simplifié très particulier (« a page of your own », « the period of the page », « Host » avec majuscule) qui se lit comme une traduction. Pour un projet qui doit inspirer confiance à des développeurs anglophones, la forme compte. Les trois modes, présentés à égalité dès la première page, diluent le message.
9. **Un playground qui n'est pas branché sur un modèle.** C'est la démo phare, et elle rejoue des conversations enregistrées. Pour un projet dont la promesse est « un LLM écrit ça correctement », c'est précisément ce qu'il faudrait montrer en direct.
10. **Accessibilité et i18n minimales.** Pas d'alternative textuelle aux graphiques, et l'interface (presets, libellés) est en anglais. Dans un produit B2B européen ou public, cela finit par bloquer.

### 2.3 Le très mauvais

1. **La promesse centrale n'est pas mesurée.** « A grammar a model gets right » est l'argument numéro un, et il n'existe aucun benchmark : pas de jeu de questions, pas de taux de succès par modèle (Claude, GPT, Gemini, modèles ouverts), pas de comparaison avec la génération libre de HTML/React ou avec un format JSON. Sans ces chiffres, l'argument est une opinion. Avec eux, ce serait le meilleur outil marketing du projet (« 97 % de dashboards valides du premier coup avec Haiku, contre 71 % en React libre »).
2. **Construire dans le vide.** 50 commits en 4 jours, sept pages de comparaison, dix chantiers livrés, et aucun utilisateur externe visible pour dire lesquels comptaient. La feuille de route est **dérivée des listes de fonctionnalités des concurrents**, pas des demandes d'utilisateurs. C'est un tapis roulant : face à Lightdash, qui sort plusieurs versions par jour, ou à Evidence, qui a une équipe financée, on ne rattrape jamais l'écart sur leur terrain. Et maintenant que ces fonctionnalités s'écrivent en quelques jours avec un agent, **elles ne protègent plus de rien**.
3. **Une promesse « safe to embed » sans audit externe.** Le slogan engage beaucoup. Derrière, il y a un assainisseur HTML/SVG écrit maison pour l'impression, une validation SQL à base d'expressions régulières (`checkExpression`, une liste de mots interdits plus une liste de fonctions sûres) et des défenses JavaScript contre WebRTC que la doc qualifie elle-même de « défense en profondeur, pas une garantie ». La doc est honnête sur ce point, mais la surface d'attaque grandit à chaque fonctionnalité (téléchargements, liens, impression, Excel). Les tests de sécurité ne sont faits que sur Chromium. **Un seul contournement publié suffirait à détruire la seule proposition de valeur différenciante.** C'est le risque majeur du projet.
4. **Un positionnement qui parle à tout le monde, donc à personne.** Le mode 1 (page statique) affronte Evidence, Observable Framework et Quarto, où il perd. Le mode 2 (votre backend) affronte Metabase embarqué, Embeddable et Luzmo, où il perd en fonctionnalités. Le mode 3 (bac à sable pour du code généré) est **le seul où il gagne**, mais c'est le plus difficile à expliquer et il est présenté en dernier.

---

## 3. Le paysage, fin 2026

Il faut placer BI Components par rapport à **cinq familles**, pas seulement par rapport aux outils BI des pages de comparaison.

### 3.1 Les assistants généralistes qui deviennent des outils data

- **Claude.** Les artifacts appellent les connecteurs MCP au chargement (été 2026). **Claude Dashboards** est sorti en bêta le 8 octobre, puis en GA le 10 novembre dans **Claude Data**, avec requêtes certifiées, partage de résultats en direct, historique de versions et design systems. Pour un analyste ou un manager qui veut « un dashboard sur nos ventes », c'est désormais une phrase dans Claude, sans rien intégrer.
- **ChatGPT, Gemini, Copilot** suivent la même trajectoire, via les Apps SDK, MCP Apps et A2UI pour Gemini.

**Conséquence.** Le cas « dashboard interne généré par chat » est **pris par les plateformes**. Personne ne va intégrer une bibliothèque pour faire ce que Claude fait seul. Ces plateformes génèrent du HTML/React libre, sans grammaire contrainte, et pour un usage interne entre collègues de confiance, c'est suffisant.

**Ce qu'elles ne font pas** (et ne feront pas, parce que ce n'est pas leur modèle) :

- s'afficher **dans le produit d'un éditeur**, devant **ses** clients, avec **son** authentification et **ses** droits par locataire ;
- garantir qu'un dashboard créé par l'auteur A et vu par le viewer B ne fait voir à B que ce que B a le droit de voir, et n'exfiltre rien vers A ;
- garantir qu'un fournisseur de données affiche ses données **de la même façon** dans Claude, ChatGPT et Copilot.

C'est l'espace qui reste. Il est réel, mais étroit.

### 3.2 Les agents d'analyse conversationnelle dédiés

Hex (Threads), Databricks Genie / AI/BI, Snowflake Intelligence / Cortex Analyst, Looker Conversational Analytics, ThoughtSpot Spotter, Omni, Julius, nao (open source), WisdomAI (qui vise le « plug & play » dans les applications SaaS). Ces outils sont **à plein temps** sur le sujet : ils ont la couche de contexte (sémantique, dbt, règles métier), les évaluations, le chat, Slack et la gouvernance.

**BI Components ne doit pas les concurrencer.** Il n'a ni agent, ni couche de contexte, ni données. En revanche, il peut leur **servir de format de sortie**. La page de comparaison avec nao le constate : nao a reconstruit le même bac à sable pour ses dashboards les plus ambitieux. C'est un signal : la brique est utile, et chacun la refait.

### 3.3 La BI « as code » (les pages de comparaison actuelles)

Evidence, Rill, Lightdash, dbt Charts, Observable Framework. Ces outils sont destinés aux équipes data, versionnés dans Git et conçus pour qu'un agent de code puisse les écrire. **Ce sont des applications.** BI Components y est une alternative plus pauvre, sauf sur le bac à sable, qui ne leur sert à rien puisque l'auteur y est de confiance.

### 3.4 L'analytique embarquée pour SaaS

Luzmo (et Luzmo IQ), Embeddable, Cube (et son agent), Metabase embedded, Explo, GoodData, Sigma, Qrvey, Toucan. Ce marché paie : les éditeurs SaaS achètent pour ne pas construire, et tous ajoutent de l'IA. Mais ce sont des plateformes, avec éditeur visuel, multi-locataire, SLA et support.

**C'est là que se trouve l'acheteur naturel du mode 3** : un éditeur SaaS qui veut que **son** copilote réponde par un dashboard, dans **son** produit, sur **ses** données, avec **ses** droits. Aujourd'hui, il prend une plateforme, ou il bricole du HTML généré sans garde-fou.

### 3.5 Les protocoles de « generative UI »

- **A2UI** (Google) : JSON déclaratif, catalogue de composants approuvés, rendu natif, transport sur A2A ou AG-UI, version 1.0 en novembre 2026. **C'est la même philosophie que BI Components, en généraliste et portée par Google.**
- **MCP Apps** (extension MCP : Claude, ChatGPT, Copilot, Goose) : HTML dans une iframe isolée.
- Les Apps SDK d'OpenAI, AG-UI (CopilotKit), MCP-UI, Thesys C1, json-render, l'AI SDK de Vercel.

**Conséquence.** La couche « composants génériques que l'agent assemble » va se standardiser autour de A2UI et MCP Apps. BI Components ne gagnera pas comme format générique. Il peut gagner comme **le catalogue analytique de référence pour ces protocoles** : les composants data (requête décrite et non embarquée, filtres croisés, droits du viewer) que A2UI ne fournit pas.

### 3.6 Les outils verticaux

Des acteurs résolvent le même problème dans un métier précis : finance (Pigment, Mosaic, Abacum), e-commerce (Triple Whale, Polar), marketing (Funnel, Supermetrics), RH, santé, collectivités. Ils vendent **la réponse métier** (les bons KPI, les bonnes définitions, les bons connecteurs), pas des composants. La valeur se capte là : un dashboard générique n'a pas de valeur, un dashboard de marge e-commerce juste dès la première fois en a.

---

## 4. Le positionnement actuel est-il bon ?

**Partiellement.** Le slogan « AI-generated dashboards, safe to embed » est **juste** : il nomme le seul endroit où le projet est fort. Mais le reste contredit le slogan :

| Signal | Ce qu'il dit au visiteur |
|---|---|
| Trois modes présentés à égalité, le statique en premier | « C'est une alternative à Evidence » (et moins bonne) |
| Feuille de route issue des comparaisons BI | « Nous voulons être une BI » |
| Playground sans modèle | « La partie IA est une promesse » |
| Pas de connecteur vers une couche sémantique ou un entrepôt | « Ce n'est pas pour mes vraies données » |
| Pas de benchmark | « Croyez-nous sur parole » |

**Recommandation.** Garder le slogan et aligner tout le reste dessus. Le mode « bac à sable + droits du viewer » devient **le** produit. Les modes 1 et 2 restent comme rampes d'accès (on essaie en statique, on passe en production en mode 3), mais ne sont plus mis en avant.

Formulation suggérée pour le haut du README :

> **The safe rendering layer for AI analytics.** Your agent answers with a dashboard; BI Components renders it in your product, in Claude or in ChatGPT, checks every query, and answers it with the viewer's rights, never the author's.

---

## 5. Ce repo peut-il devenir un outil de référence ?

**En l'état : non**, et pour des raisons qui ne tiennent pas au code.

1. **Le cas visible a été pris par les plateformes.** Il ne reste que le cas « intégré et gouverné ». C'est un marché de développeurs B2B, plus étroit, plus lent, et qui demande de la confiance.
2. **La confiance ne s'écrit pas en quatre jours.** Une bibliothèque de sécurité adoptée par des éditeurs SaaS doit montrer un audit, des utilisateurs de référence, une maintenance durable et une organisation derrière. Un seul mainteneur et 13 étoiles ne suffisent pas, quelle que soit la qualité du code.
3. **Le terrain des standards est occupé par des géants.** A2UI (Google) et MCP Apps (Anthropic, OpenAI et d'autres) définissent la couche générique. Un format HTML propriétaire en plus ne s'impose pas tout seul.
4. **Les fonctionnalités ne sont plus un avantage.** Ce qu'il a fallu quatre jours à des agents pour écrire, un concurrent le réécrira en quatre jours.

**Mais le scénario favorable existe**, et il est précis. BI Components peut devenir la **brique de référence « analytics » de la generative UI**, l'équivalent de ce qu'a été ECharts pour la visualisation : la bibliothèque que les autres utilisent sans y penser. Pour cela, il faut :

- **être là où se trouvent les agents** : un catalogue A2UI, un serveur MCP Apps clé en main, un paquet pour l'AI SDK de Vercel et pour CopilotKit ;
- **être le meilleur sur un chiffre public** : le taux de dashboards valides et justes générés par un LLM ;
- **se brancher sans effort sur les données existantes** : Cube, dbt SL, Snowflake/BigQuery, Postgres ;
- **avoir un ou deux utilisateurs visibles** : un projet open source connu (nao en est un candidat naturel, puisqu'il a refait la même chose) ou un SaaS qui le cite.

Même dans ce scénario, il faut rester lucide : une brique d'infrastructure open source attire beaucoup d'usage et peu de revenus. La valeur se capte ailleurs (§6, option C).

---

## 6. Faut-il investir davantage ? Les options

| Option | Description | Pour | Contre | Avis |
|---|---|---|---|---|
| **A. Continuer la feuille de route actuelle** | Cartes, sélections, drill-down, auto-refresh… pour rattraper les BI | Facile, visible | Tapis roulant perdu d'avance, ne crée pas d'adoption | **Non** |
| **B. Couche de rendu gouvernée pour agents** | Centrer sur le mode 3 : SaaS qui intègrent un agent, fournisseurs de données sur MCP Apps, interopérabilité A2UI | Le seul espace où le projet est unique ; la tendance pousse dans ce sens | Marché étroit, confiance longue à construire, monétisation indirecte | **Oui, en priorité, avec critères d'arrêt** |
| **C. Moteur interne de produits verticaux Unytics** | Utiliser la bibliothèque comme infrastructure de 1 ou 2 offres métier (ex. pilotage e-commerce, finance PME, collectivités) livrées dans Claude ou ChatGPT via MCP Apps, ou dans un produit Unytics | C'est là que se capte la valeur ; la bibliothèque sert, sans avoir besoin d'adoption | Demande un choix de verticale et du go-to-market | **Oui, en parallèle : c'est le plan de monétisation** |
| **D. Maintenance seule** | Corriger, publier, ne plus ajouter | Coût nul | Le projet s'éteint doucement | Repli si B échoue à 90 jours |

**Recommandation : B + C.** B donne à la bibliothèque une raison d'exister publiquement. C donne à Unytics une raison économique de la maintenir. Les deux se renforcent : chaque déploiement vertical est un cas d'usage public pour B.

---

## 7. Quoi changer, concrètement

### 7.1 Arrêter (tout de suite)

- **Arrêter d'ajouter des fonctionnalités de BI** tirées des pages de comparaison (cartes, drill-down, auto-refresh, sélections au pinceau…). Les mettre en attente jusqu'à ce qu'un utilisateur réel les demande.
- **Arrêter d'élargir la grammaire.** Geler la référence à son niveau actuel (~17 000 caractères) et viser à la **réduire**. Toute nouvelle balise ou tout nouvel attribut doit en retirer un autre ou montrer, benchmark à l'appui, qu'il améliore le taux de succès.
- **Arrêter les mini-langages dans les attributs.** Pas de nouvelle syntaxe du type `a:b:c<0.1`.

### 7.2 Réparer (sous 2 semaines)

1. **Hygiène de release** : publier 1.6.0 sur npm, publier le paquet Python sur PyPI (ou retirer `pip install bi-components` de la doc), mettre à jour `docs/todo/index.md` (les dix chantiers sont livrés), aligner `package.json`, le CHANGELOG et les versions épinglées dans la doc.
2. **Devises** : ajouter `usd`, `gbp`, `chf`… ou un `currency` générique (`format="currency:USD"`) qui suit la locale.
3. **README** : un seul message (§4), le mode 3 en premier, le statique comme « essayez en 30 secondes ».
4. **Playground branché sur un vrai modèle** (Haiku, avec une clé côté serveur et une limite de débit), à côté des conversations enregistrées.

### 7.3 Prouver (sous 6 semaines)

1. **Un benchmark public de génération.** 100 à 200 questions métier sur 2 ou 3 jeux de données, plusieurs modèles (Claude Haiku/Sonnet/Opus, GPT, Gemini, un modèle ouvert), trois sorties comparées (BI Components HTML, JSON A2UI, React/ECharts libre). Mesurer le taux de validité, la justesse des chiffres (par rapport à un SQL de référence), les tokens et la latence. Le publier, le rejouer en CI et en faire **le critère d'acceptation de toute évolution de la grammaire**.
2. **Un audit de sécurité externe** du mode bac à sable (frame, CSP, protocole de messages, assainisseur d'impression, validation SQL), plus une page « Hall of fame » dans `SECURITY.md`. Étendre les tests de sécurité e2e à Firefox et WebKit.
3. **Remplacer la validation SQL par regex par une validation sur l'arbre syntaxique** : sqlglot en Python, un parseur, `json_serialize_sql` de DuckDB ou une liste blanche de nœuds côté JS. Une liste blanche d'AST est plus sûre et devient portable entre dialectes.

### 7.4 Se brancher (sous 3 mois)

1. **Connecteurs de couche sémantique**, qui font de `resolveQuery` une ligne : **Cube** (le plus utilisé en embarqué), **dbt Semantic Layer**, **Snowflake Semantic Views / Cortex Analyst**, **BigQuery** (avec la RLS native). Lire ces formats plutôt que de pousser le fichier de mesures maison, qui doit devenir un adaptateur parmi d'autres.
2. **Dialectes** : produire le SQL avec sqlglot (Python) pour Postgres, BigQuery et Snowflake, testé sur les mêmes fixtures.
3. **Un format JSON équivalent au HTML**, et un **catalogue A2UI** des composants. Le HTML reste pour les humains et MCP Apps, le JSON sert aux agents A2A/AG-UI. Un même validateur couvre les deux.
4. **Un serveur MCP Apps clé en main** : `npx bi-components serve --duckdb data.parquet` ou `--postgres $URL --rls rules.yaml`. Il doit apparaître dans les annuaires MCP. C'est la démo et le canal de distribution les plus directs aujourd'hui.
5. **Des paquets d'intégration agent** : un outil prêt pour l'AI SDK de Vercel, LangGraph, CopilotKit et le Claude Agent SDK (le prompt système, le validateur, la boucle de correction et le rendu).

### 7.5 Améliorer la technique (en continu)

- **Bundle modulaire** : un import ECharts par type de graphique (tree-shaking via `echarts/core`), un chargement paresseux des composants, l'objectif étant moins de 200 Ko gzip pour un dashboard standard.
- **Une seule implémentation des règles de sécurité.** Générer les règles (listes de mots, schémas) depuis un fichier commun lu par JS et Python, ou ne garder la logique de sécurité qu'en un seul endroit (le Host JS, ou un service).
- **Rendu progressif** : afficher les composants pendant que le modèle stream sa réponse (A2UI le fait, et c'est attendu dans un chat).
- **Cache des réponses et déduplication** des requêtes identiques entre composants.
- **Accessibilité** : une alternative textuelle pour chaque graphique (`describeView` en fait déjà la moitié), navigation au clavier dans les tableaux.
- **i18n** des libellés de l'interface (presets, « Total », boutons).
- **Composants de mise en page** (onglets, sections) pour que le modèle n'écrive plus de classes Tailwind, ce qui retire du prompt système toute la partie CSS.

### 7.6 Distribuer

- Contacter **nao** (et 2 ou 3 autres agents analytics open source) pour proposer BI Components comme format de sortie. Un seul projet connu qui l'utilise vaut plus que dix fonctionnalités.
- Publier le benchmark, un article technique sur le modèle de sécurité (« comment afficher un dashboard écrit par un LLM sans lui donner vos données ») et une démo MCP Apps dans Claude et ChatGPT.
- Réécrire la doc dans un anglais naturel (relecture native) et la raccourcir de moitié.

---

## 8. Plan à 90 jours et critères de décision

| Semaine | Livrable |
|---|---|
| 1–2 | Hygiène de release, devises, README recentré, playground branché sur un modèle |
| 3–6 | Benchmark public v1, validation SQL sur AST, demande d'audit lancée |
| 6–10 | Serveur MCP Apps clé en main (DuckDB + Postgres), connecteur Cube, catalogue A2UI / format JSON |
| 10–12 | Une première verticale Unytics livrée avec la bibliothèque (option C), un article, des contacts avec les agents open source |

**Critères à 90 jours** (pour décider de continuer B ou de passer en D) :

- au moins **1 intégration externe en production** pour le cas agent + droits du viewer (SaaS, fournisseur de données ou projet open source) ;
- au moins **3 issues ou PR de personnes extérieures** ;
- un benchmark qui montre un **avantage net** (validité ou justesse) face à la génération libre sur des modèles « small » (Haiku ou équivalent). **Si ce n'est pas le cas, l'argument « grammaire pour LLM » tombe**, et il faut le savoir ;
- l'audit de sécurité passé sans faille critique non corrigée.

Si ces critères ne sont pas atteints, la bibliothèque passe en maintenance publique et continue à vivre comme **infrastructure des offres verticales Unytics**. Ce n'est pas un échec : c'est l'endroit où elle crée de la valeur.

---

## 9. En résumé

| | |
|---|---|
| **Le bon** | Un vrai bon code : déclaratif, testé, sans framework. Un modèle de sécurité réfléchi et documenté honnêtement. La bonne intuition (une sortie IA qui est une donnée et non du code), arrivée tôt. |
| **Le mauvais** | Une grammaire qui gonfle, des mini-langages dans les attributs, un bundle de 448 Ko, DuckDB seulement, pas de couche sémantique, uniquement l'euro, des releases et une doc désynchronisées, un playground sans modèle. |
| **Le très mauvais** | Une promesse centrale jamais mesurée. Des fonctionnalités construites sans utilisateurs, sur une feuille de route copiée des concurrents. « Safe to embed » sans audit, alors que c'est la seule différence. Un message dilué sur trois publics. |
| **Le marché** | Le dashboard interne par chat est pris par Claude Dashboards et ses équivalents. Les agents analytics dédiés possèdent le contexte. Les standards de generative UI (A2UI, MCP Apps) se fixent. Il reste un créneau réel et étroit : **le rendu gouverné, dans le produit d'un tiers ou dans les assistants, avec les droits du viewer**. |
| **La décision** | Investir peu et de façon ciblée sur ce créneau (option B), avec des preuves, des connecteurs, l'interopérabilité et de la distribution. Capter la valeur via des offres verticales (option C). Juger à 90 jours sur des critères d'adoption externe, pas sur le nombre de fonctionnalités livrées. |

---

### Sources consultées pour le paysage

- [What are Claude Dashboards? (Tabular Editor)](https://tabulareditor.com/blog/what-are-claude-dashboards)
- [Claude Live Artifacts: What They Are Now (Fastero)](https://fastero.com/blog/claude-live-artifacts)
- [Claude Code Artifacts can now pull live data through MCP connectors (Simon Carter)](https://simoncarter.ai/posts/claude-code-artifacts-can-now-pull-live-data-through-mcp-connectors-every-time-s/)
- [Claude Code Artifacts Can Go Public Now. Live Dashboards Still Can't. (Claude Camp)](https://claudecamp.ai/blog/claude-code-artifacts-public-links-live-data)
- [A2UI 1.0 (Google Developers Blog)](https://developers.googleblog.com/en/a2ui-1-0-generative-ui)
- [Introducing A2UI (Google Developers Blog)](https://developers.googleblog.com/en/introducing-a2ui-an-open-project-for-agent-driven-interfaces/)
- [WisdomAI brings plug-and-play conversational AI analytics to SaaS applications (SiliconANGLE)](https://siliconangle.com/2026/05/27/wisdomai-brings-plug-play-conversational-ai-analytics-capabilities-saas-applications/)
- [Embedded Analytics for SaaS: A Practitioner Guide 2026 (Holistics)](https://holistics.io/blog/embedded-analytics-for-saas/)
- [AI BI tools for SaaS products (Embeddable)](https://embeddable.com/blog/ai-bi-tools-for-saas-products)
- Les sept pages `docs/compare/*.md` du dépôt, pour Evidence, Rill, Lightdash, dbt Charts, Mosaic, nao et Streamlit.

*Plusieurs informations sur Claude Dashboards viennent de blogs tiers, pas de la documentation officielle d'Anthropic : à vérifier avant de les citer publiquement.*
