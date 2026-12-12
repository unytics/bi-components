---
title: Feuille de route
search:
  exclude: true
robots: noindex, nofollow
---

# Feuille de route : trois paris, puis le reste

Cette liste découle de la [stratégie du 9 décembre 2026, après 1.11.0](strategy.md). Elle suit ses trois paris : **(1) le modèle lit les chiffres, puis les dessine** ; **(2) de vraies questions et de vrais modèles, mesurés aussi contre Claude Data** ; **(3) un deuxième utilisateur**. Le reste sert à ne pas ralentir ces trois-là. Les [listes précédentes](done/index.md) sont livrées. Pour choisir l'orientation du projet après 1.12.0, lire l'[analyse stratégique du 10 décembre 2026](analyse-strategique.md). Sa suite, après 1.14.1 et Open Data Analytics, avec les priorités des quatre à six prochaines semaines : l'[analyse stratégique du 12 décembre 2026](analyse-strategique-2026-12-12.md).

Règles : aucune intégration, aucun exemple, aucune page sans demande nommée (levée le 11 décembre 2026 par le mainteneur pour les comparaisons, `docs/compare/` : refaire Assistants, ou créer une page si c'est plus clair ; voir la [décision du 11 décembre](strategy.md#decision-du-11-decembre-2026-dashboards-as-code-any-client-writes-them-any-engine-answers-them)) ; [ce qui est gelé](strategy.md#5-le-gel-ce-qui-est-gele-ce-qui-ne-lest-pas) ne reçoit que des corrections. Tailles : S, environ une journée d'agent avec une relecture ; M, deux à trois jours ; L, une semaine ou plus. Aucune page du site ne renvoie ici.

## Ordre de priorité

| # | Tâche | Pari | Taille | Qui |
|---|---|---|---|---|
| 1 | [Le modèle lit les chiffres : décisions et brief](#1-le-modele-lit-les-chiffres-decisions-et-brief) (cadrage court, le prototype fait foi ; quinze décisions ouvertes) | 1 | S | Mainteneur |
| 2 | [Le modèle lit les chiffres : les premières PR](#2-le-modele-lit-les-chiffres-les-premieres-pr) (du prototype à la bibliothèque, dont le playground réécrit) | 1 | 8 × S, 3 × M, 1 × M à L | Agents |
| 3 | [Évaluations avec de vrais modèles et de vraies questions](#3-evaluations-avec-de-vrais-modeles-et-de-vraies-questions) | 2 | M | Mainteneur et agent |
| 4 | [Un deuxième utilisateur](#4-un-deuxieme-utilisateur) | 3 | continu | Mainteneur |
| 5 | [Des tests stables, des publications sans accroc](#5-des-tests-stables-des-publications-sans-accroc) | tous | S | Agent |
| 6 | [À faire par le mainteneur, hors code](#6-a-faire-par-le-mainteneur-hors-code) | | S | Mainteneur |
| 7 | [Vérifications sur de vrais comptes](#7-verifications-sur-de-vrais-comptes) | 1, 3 | M | Mainteneur et agent |
| 8 | [Petits défauts connus](#8-petits-defauts-connus) | | S | Agent |
| 9 | [Un cœur plus léger](#9-un-coeur-plus-leger) | 3 | M | Agent |
| 10 | [Des guides plus courts, pour de vrai](#10-des-guides-plus-courts-pour-de-vrai) | 3 | M | Agent |
| 11 | [2.0.0](#11-200) | | S | Après les paris 1 et 2 |

**Hors des trois coups, par choix** : [les sorties](outputs.md) (une page de balises rendue en courriel, carte Teams, message Slack, carte Google Chat, Excel et PNG ; l'envoi reste chez l'hôte). Ce n'est aucun des trois prochains coups de l'[analyse du 12 décembre](analyse-strategique-2026-12-12.md) : c'est un choix délibéré, utile au premier client. Spécification du 12 décembre 2026, une PR en étapes.

**Hors des trois coups aussi** : [le texte en Markdown et les valeurs dans le texte](markdown.md) (`<bi-markdown>` pour le commentaire, `<bi-value>` pour chaque chiffre, demandé au moteur ; dans le navigateur et dans chaque sortie). Il sert le pari 1 : le modèle qui lit les chiffres écrit son commentaire sans taper un seul chiffre. Spécification du 12 décembre 2026, une PR en étapes. **Fait** (Unreleased, 1.15.0) : `<inline-value>` est retiré sans alias, selon la réponse du mainteneur ; ni signal de texte écrit pour une autre sélection, ni tableaux Markdown en v1.

**Fait** (Unreleased, 1.15.0, non publiée) : les sorties sont livrées dans une PR, voir le [CHANGELOG](https://github.com/unytics/bi-components/blob/main/CHANGELOG.md) ; restent à vérifier à la main le rendu réel dans Slack et Teams.

**Plus tard, sur demande seulement** : [vues sur l'entrepôt](#plus-tard-vues-sur-lentrepot), [pages figées pour la documentation](#plus-tard-pages-figees-pour-la-documentation), [`<metrics-explorer>` et Rill](#plus-tard-metrics-explorer-et-rill).

## Le détail

### 1 · Le modèle lit les chiffres : décisions et brief

- **État** : le [playground](https://unytics.io/bi-components/examples/playground/) fait foi sur l'architecture (ses outils sont ceux du serveur MCP ; le prototype statique est retiré) ; le **[document de cadrage](done/model-reads-data.md)**, archivé le 10 décembre 2026 (ce qu'il décide vit désormais dans les guides [Conversations and artifacts](../guides/claude-chatgpt.md) et [MCP Apps](../guides/claude-chatgpt.md)), garde le modèle en bref (§1), les règles (§2), le plan (§3) et **dix-sept décisions ouvertes**, chacune avec une recommandation (§4) : plafonds, filtres dans le fil, `save_artifact`, carte sans Host, cadence de `refresh`, moteurs sans SQL, Open WebUI et le premier client, signer l'état, partage de conversation, dates du playground, valeur par défaut d'un filtre de période, noms lisibles des requêtes, badge « Exploratoire » dans le fil, `conversation.css` dans le package Python, polices du playground, partage avec les droits de l'auteur, droits par colonne.
- **Pourquoi** : le modèle ne voit jamais les données ; il ne peut ni interpréter ni raconter. Claude Data et le Data agent de ChatGPT le font déjà : le faire évite d'être en retard, ce qui est à nous, ce sont les droits portés par l'application, les lecteurs sans compte et n'importe quel moteur. Voir le [pari 1](strategy.md#pari-1-le-modele-lit-les-chiffres-puis-les-dessine).
- **Décidé** : le Host, **une** iframe par visuel du fil (chiffres figés), **une** iframe de panneau d'artefact réutilisée ; elles ne se parlent jamais. L'agent lit par `query_data` (requête sémantique ou SQL vérifié) et reçoit `q_…`, le schéma et des lignes bornées. Le fil est un document autonome : une entrée d'état par résultat, écrite par le Host seul, citée par `table="q_…"` sans ré-agrégation ; rouvrir, c'est les mêmes chiffres sans requête. L'artefact naît sur demande seulement, n'a pas d'état, rejoue avec les droits de qui regarde, avec l'heure et « Actualiser » ; une modification est une nouvelle version. Un artefact s'écrit avec des mesures d'abord, sans valeur de filtre en dur ; le SQL d'une `<source-view>` est revérifié et soumis aux droits de qui regarde à chaque exécution, les filtres de page arrivent à côté, en noms et valeurs ; pas de signature dans la première version.
- **Fait quand** : le mainteneur a tranché les décisions ouvertes, et un premier jeu de vingt vraies questions qui demandent une lecture (« pourquoi ça baisse ? ») est écrit.

### 2 · Le modèle lit les chiffres : les premières PR

Le détail, avec le test clé de chacune : [§3 du cadrage](done/model-reads-data.md#3-du-prototype-a-la-bibliotheque-le-plan-en-petites-pr). Chacune fusionnable seule (c retirée, remplacée par la résolution automatique dans g ; f, « signature réelle », retirée : pas de signature dans la première version) :

- **a. Le contrat** (S) : `capabilities.results`, `meta.computed_at`, `refresh` gardé par `sanitizeSpec`.
- **b. L'heure dans les composants** (S) : « chiffres de 10 h » et « Actualiser ».
- **d. Libellés des axes** (S) : depuis `meta.labels` en mode table.
- **e. `query_data` réel** (M) : `Conversation` Python puis JavaScript, MCP, Open WebUI, plafonds, SQL d'une `<source-view>` revérifié à chaque exécution. Un test prouve qu'une personne limitée à un magasin ne lit pas les chiffres d'un autre.
- **g. Étendre `embedDashboard`** (M) : l'état comme source (une balise lit l'entrée d'état si elle existe, sinon le moteur), `append` et streaming, événements (`open-artifact`), retrait de ce que seul le Host écrit, vues passées à `resolveQuery` sans que le frame voie le SQL ; un document rouvert s'affiche sans aucune requête. Plus d'`embedConversation`.
- **h. Le validateur** (M) : colonnes et grain de l'état, avertissement sur une valeur de filtre littérale dans une `<source-view>`.
- **i. La référence du prompt** (S) : fil ou artefact, mesures d'abord, pas de filtre en dur.
- **j. Le playground réécrit** (M à L) : fil en iframe, versions d'artefact, conversations enregistrées migrées, premier test navigateur de l'interface.
- **k. L'exemple de cache** (S) : un `dict` en mémoire, clé calculée après les droits.
- **l. Le guide** (S) : *Generative AI*, *Security model*, *Sandbox*, *API*.
- **m. `<period-filter>` par mois et relatif** (S) : choix par mois, « mois dernier ».
- **n. Une seule requête au chargement** (S) : attendre la valeur par défaut des filtres avant la première demande.
- **Fait quand** : chez le premier client, avant le 31 janvier 2027, une conversation lit les chiffres et les commente, et un artefact créé sur demande rejoue ses requêtes avec l'heure des chiffres. Décision sur le pari le 15 février 2027.

### 3 · Évaluations avec de vrais modèles et de vraies questions

- **Pourquoi** : la promesse « faite pour les LLM » n'est pas mesurée ; le pari 1 a besoin d'un point de comparaison ; et la vraie comparaison est Claude Data, pas BI Components contre lui-même.
- **Quoi** : `npx bi-components eval` avec deux ou trois modèles actuels (`--command`) sur le jeu public et sur un jeu de vraies questions anonymisées du premier client (privé si besoin, scores publiés). Valide, juste, corrections nécessaires, temps de réponse. **Se mesurer contre Claude Data** : les mêmes questions, posées à Claude Data branché sur le moteur du premier client (s'il est exposé par MCP) ou sur un dbt ou un Cube équivalent.
- **Fait quand** : `docs/guides/evals.md` publie un tableau daté de scores par modèle, avec la commande pour le reproduire et la ligne de référence Claude Data, avant le 15 janvier 2027.

### 4 · Un deuxième utilisateur

- **Pourquoi** : c'est la seule preuve qui manque vraiment. Voir le [pari 3](strategy.md#pari-3-un-deuxieme-utilisateur-qui-ressemble-au-premier).
- **Quoi** :
    - une étude de cas anonymisée avec l'accord du premier client ;
    - une démonstration de trente minutes sur le moteur d'un prospect ; dix démonstrations à des organisations à réseau (magasins, agences, sites) avant le 31 janvier 2027 ;
    - « votre moteur en une journée », chronométré par une personne hors du projet, et le guide corrigé d'après ce qu'elle a bloqué ;
    - mesurer ce qu'apportent les démos Supabase et Docusaurus (Plausible, référents GitHub) à fin janvier.
- **Fait quand** : une équipe hors du premier client fait tourner BI Components sur son moteur, au 9 mars 2027.

### 5 · Des tests stables, des publications sans accroc

- **Pourquoi** : des tests instables demandent des relances, et la publication ne marche que dans un ordre précis.
- **Quoi** :
    - tests instables : « render loop » dans Firefox et WebKit ; le tableau de bord de ventes dans Chromium ; un 403 passager du job `apps` sur `fastapi-direct`. Corriger la cause (attente, port, ordre de démarrage), pas ajouter des relances ;
    - publication : lancer la release **juste après** la PR de version, pendant que les fichiers des workflows du tag sont ceux de main (`GITHUB_TOKEN` ne peut pas pousser un tag dont les workflows diffèrent de main ; 1.11.0 a marché ainsi). L'écrire dans `CONTRIBUTING.md`.
- **Fait quand** : dix exécutions de `tests.yml` de suite sans relance, et une publication du premier coup.

### 6 · À faire par le mainteneur, hors code

- **Créer la release GitHub `v1.10.0`** : npm et PyPI ont 1.10.0, le tag et la release manquent (le tag n'a pas pu être poussé par `GITHUB_TOKEN`).
- **Supprimer les services Cloud Run** `bi-components-copilotkit`, `bi-components-streamlit` et `bi-components-cube-backend`, et les images `cube-backend` et `copilotkit`. **Garder** l'image `streamlit`.
- **Supprimer le secret `BIC_VIEWS_SECRET`** du dépôt s'il existe : le playground n'a plus de jetons de vues (le SQL d'une vue voyage avec chaque requête et le serveur le revérifie), le déploiement ne le lit plus.
- **Le cache de la zone Cloudflare** : Browser TTL « respect existing headers », règles de cache par chemin, puis retirer la règle de contournement.

### 7 · Vérifications sur de vrais comptes

- **Pourquoi** : des intégrations documentées n'ont tourné que contre des simulations.
- **Quoi**, par ordre d'utilité pour les paris :
    - **Open WebUI avec un vrai modèle** (le premier client en a besoin ; terrain naturel du pari 1) ;
    - **MCP Apps dans un vrai client** : **Claude testé le 11 décembre 2026** (claude.ai, connecteur d'Open Data Analytics : artefact vivant, `save_artifact`, PR #23 fusionnée). Reste : le visuel du fil (`show_dashboard`) dans Claude, et **ChatGPT, pas encore testé** ;
    - **dbt Cloud** : granularités, casse des colonnes, dialecte, requêtes sauvegardées ;
    - **Supabase** : fait sur un vrai projet le 9 décembre (démo vérifiée chaque semaine). Reste : `check-supabase` refusé (28P01) par le pooler de session avec le pilote Node `pg`, là où psql passe ; supabase-js non testé ;
    - Safari sur iPhone : hauteur des contrôles.
- **Fait quand** : chaque guide concerné dit « vérifié le … avec … », ou dit ce qui ne marche pas.

### 8 · Petits défauts connus

- `formatDelta` affiche « -0% ».
- `layout.css` vers 720 pixels mélange filtres et score cards dans une même grille.
- `python3 -m http.server` ne sert pas d'en-tête CORS : un frame du bac à sable (origine `null`) ne charge pas `layout.css`. Le dire dans le guide et donner une commande qui marche (ou faire tolérer l'échec au frame).
- **Fait quand** : un test pour chacun quand c'est possible, et les trois corrigés.

### 9 · Un cœur plus léger {#9-un-coeur-plus-leger}

- **Pourquoi** : 107 kB compressés (68 en 1.8.0), plus 369 kB d'ECharts dès un graphique, sur les réseaux des magasins. Les apps Vite et SvelteKit embarquent une copie inutile de `bi-components.js` (adresse `components` par défaut dans le Host).
- **Quoi** : charger à la demande `<metrics-explorer>` (gelé), les sources rares et l'export ; retirer l'import statique dans le Host ; publier le poids d'une page « score cards + un graphique ».
- **Fait quand** : le cœur fait moins de 75 kB compressés, aucune balise ne change, et le build d'une app d'exemple ne contient plus de copie.

### 10 · Des guides plus courts, pour de vrai

- **Pourquoi** : la simplification a fusionné 30 guides en 21, mais ils font 56 600 mots au lieu des 30 000 visés.
- **Quoi** : couper, pas fusionner. Les sept guides les plus longs d'abord (`query-engine`, `security`, `api`, `semantic-layers`, `evals`, `customization`, `generative-ai` : 29 000 mots à eux seuls). Une page « votre moteur en une journée » qui suffit pour un premier tableau de bord (voir l'item 4).
- **Fait quand** : les guides font moins de 35 000 mots, et `mkdocs build --strict` passe.

### 11 · 2.0.0

- Après les paris 1 et 2, pas avant : le pari 1 peut changer le contrat. Revoir le contrat et la grammaire, retirer ce qui n'a pas d'usage, publier 2.0.0 et dire ce que couvre l'engagement.

### Plus tard : vues sur l'entrepôt

La phase 2 de `<source-view>` (Snowflake, BigQuery, Postgres, matérialisation par périmètre de droits) : voir [source-view.md](source-view.md), §10 et §11. **Pas avant** que les vraies questions de l'item 3 montrent une part importante de questions que les mesures nommées ne couvrent pas, ou qu'un utilisateur la demande. Avant une mise en production : une revue de sécurité extérieure.

### Plus tard : pages figées pour la documentation

La commande `bi-components freeze`, les sorties sans script, les états bornés : voir [frozen-dashboards.md](frozen-dashboards.md). Sa phase 1 (clé canonique, rejeu) est absorbée par l'item 2 ; le reste attend une demande.

### Plus tard : `<metrics-explorer>` et Rill

Gelé. Pivot par glisser-déposer, choix des mesures, sélection de période à la souris, seuils : pas prévu sans utilisateur qui le demande.

## Hors code

- **Une revue de sécurité extérieure** du bac à sable, des vérifications serveur, des vues et de l'outil `query_data`, avant toute matérialisation sur l'entrepôt.
- **L'étude de cas** et le **deuxième utilisateur** : item 4.

## Pas prévu

- La parité avec les outils de BI : cartes, drill-down, rafraîchissement automatique, envois planifiés, éditeur, sauvegarde.
- Faire du fichier de mesures ou des tables `bi.*` de Supabase une couche sémantique concurrente.
- De nouvelles intégrations, de nouveaux exemples, de nouvelles pages de comparaison, de nouveaux types de graphiques sans demande.
- Les apps d'exemple dans Firefox et WebKit (ancien item 9) : abandonné. La bibliothèque l'est déjà ; ajouter six apps à trois navigateurs alourdirait une CI déjà instable sans protéger un utilisateur.

## Fait

Depuis la stratégie du matin du 9 décembre :

- **1.10.0** publiée sur npm et PyPI (#110) ; CHANGELOG complet. La release GitHub `v1.10.0` manque (item 6).
- **Un rendu qui lève une exception ne boucle plus** (#114).
- **Les composants marchent quand Babel recompile `dist/` en mode *loose*** (#119), avec un test.
- **La démo Supabase en ligne**, sur un vrai projet, vérifiée chaque semaine (#115).
- **Le plan de [simplification](simplification.md)**, lignes 1 à 14 (#117 à #132) : exemples 24 → 19, deux sources testées par exemple, menu des exemples par axes, comparaisons 16 → 7, guides 30 → 21, CopilotKit retiré, services Cloud Run déployés 8 → 5. La ligne 15 (écrire le gel sur le site et dans `CONTRIBUTING.md`) est annulée : le gel est écrit dans la [stratégie](strategy.md#5-le-gel-ce-qui-est-gele-ce-qui-ne-lest-pas) seulement.
- **Le gel et l'ancien item 7** : tranchés dans la stratégie. Gelés : `<metrics-explorer>`, les catalogues A2UI et json-render. Gardés et non gelés : `<source-supabase>`, Open WebUI, Docusaurus, Svelte.
- **1.11.0** publiée sur npm, PyPI et GitHub (#134).

Avant, entre 1.9.0 et 1.10.0 : Cube depuis le navigateur et en bac à sable (#83, #84, #88, #94), la couche moteur (#86), le site versionné (#87, #98), le dbt Semantic Layer (#90, #96), Markdoc (#85, #89), `<metrics-explorer>` (#99), `<source-supabase>` (#105), `<source-view>` sur DuckDB (#107), les apps de framework et Open WebUI (#97, #100, #102, #103, #108), les apps en ligne (#104, #106).
