---
title: Feuille de route
search:
  exclude: true
robots: noindex, nofollow
---

# Feuille de route : trois paris, puis le reste

Cette liste découle de la [stratégie du 9 décembre 2026, après 1.11.0](strategy.md). Elle suit ses trois paris : **(1) le modèle lit les chiffres, puis les dessine** ; **(2) de vraies questions et de vrais modèles, mesurés aussi contre Claude Data** ; **(3) un deuxième utilisateur**. Le reste sert à ne pas ralentir ces trois-là. Les [listes précédentes](done/index.md) sont livrées.

Règles : aucune intégration, aucun exemple, aucune page sans demande nommée ; [ce qui est gelé](strategy.md#5-le-gel-ce-qui-est-gele-ce-qui-ne-lest-pas) ne reçoit que des corrections. Tailles : S, environ une journée d'agent avec une relecture ; M, deux à trois jours ; L, une semaine ou plus. Aucune page du site ne renvoie ici.

## Ordre de priorité

| # | Tâche | Pari | Taille | Qui |
|---|---|---|---|---|
| 1 | [Le modèle lit les chiffres : décisions et brief](#1-le-modele-lit-les-chiffres-decisions-et-brief) (cadrage en trois niveaux : Host, fil avec son état, panneau d'artefact ; dix-huit décisions ouvertes) | 1 | S | Mainteneur |
| 2 | [Le modèle lit les chiffres : les premières PR](#2-le-modele-lit-les-chiffres-les-premieres-pr) (dont le playground réécrit) | 1 | 6 × S, 5 × M, 1 × L, 1 × M à L | Agents |
| 3 | [Évaluations avec de vrais modèles et de vraies questions](#3-evaluations-avec-de-vrais-modeles-et-de-vraies-questions) | 2 | M | Mainteneur et agent |
| 4 | [Un deuxième utilisateur](#4-un-deuxieme-utilisateur) | 3 | continu | Mainteneur |
| 5 | [Des tests stables, des publications sans accroc](#5-des-tests-stables-des-publications-sans-accroc) | tous | S | Agent |
| 6 | [À faire par le mainteneur, hors code](#6-a-faire-par-le-mainteneur-hors-code) | | S | Mainteneur |
| 7 | [Vérifications sur de vrais comptes](#7-verifications-sur-de-vrais-comptes) | 1, 3 | M | Mainteneur et agent |
| 8 | [Petits défauts connus](#8-petits-defauts-connus) | | S | Agent |
| 9 | [Un cœur plus léger](#9-un-coeur-plus-leger) | 3 | M | Agent |
| 10 | [Des guides plus courts, pour de vrai](#10-des-guides-plus-courts-pour-de-vrai) | 3 | M | Agent |
| 11 | [2.0.0](#11-200) | | S | Après les paris 1 et 2 |

**Plus tard, sur demande seulement** : [vues sur l'entrepôt](#plus-tard-vues-sur-lentrepot), [pages figées pour la documentation](#plus-tard-pages-figees-pour-la-documentation), [`<metrics-explorer>` et Rill](#plus-tard-metrics-explorer-et-rill).

## Le détail

### 1 · Le modèle lit les chiffres : décisions et brief

- **État : cadrage réécrit en trois niveaux** (décisions du mainteneur, 9 décembre 2026), **dix-huit décisions ouvertes**, chacune avec une recommandation : `table=` ou `query=`, la forme du composant d'état, les plafonds, pas de filtre dans le fil, pas de ré-agrégation, la définition signée visible dans le fil, l'outil `save_artifact`, ce que rend `Conversation.ask`, la carte sans Host, `computed_at`, `refresh` et la cadence, la clé et la rotation, les moteurs sans SQL, Open WebUI (un message autonome) et quel Host d'abord, le texte de confidentialité, pas de signature des entrées d'état, A2UI / Markdoc / json-render (le gel), l'évaluation, reprendre une conversation enregistrée. Voir le **[document de cadrage](model-reads-data.md)** : comment fait Claude (§1), le modèle (§4), le fil et son état (§5), l'artefact (§6), le protocole (§7), les protocoles de composants (§9), le playground réécrit (§10), les décisions ouvertes (§12), le plan en PR (§13).
- **Pourquoi** : le modèle ne voit jamais les données ; il ne peut ni interpréter ni raconter. Claude Data et le Data agent de ChatGPT le font déjà : le faire évite d'être en retard, ce qui est à nous, ce sont les droits portés par l'application, les lecteurs sans compte et n'importe quel moteur. Voir le [pari 1](strategy.md#pari-1-le-modele-lit-les-chiffres-puis-les-dessine).
- **Décidé** (le détail et le pourquoi dans le cadrage) : l'outil `query_data` exécuté avec les droits de la personne qui converse rend au modèle un identifiant court, le schéma et des lignes bornées. **Trois niveaux** : le Host (session, serveur, enregistrement) ; **une iframe pour tout le fil**, dont le document garde un **composant d'état** (pour chaque identifiant, les colonnes, toutes les lignes, l'heure), seule copie des données, écrite par le Host seul : rouvrir réaffiche les chiffres sans requête ; **une iframe pour le panneau d'artefact**, sans état, rechargée d'un artefact à l'autre, dont les balises interrogent par des `<source-view>` signées par le serveur ou des mesures nommées, rejouées avec les droits de qui regarde, avec `meta.computed_at` et `refresh`. Des cartes `<artifact-card>`, ajoutées par le Host, ouvrent l'artefact par `open-artifact` / `artifact-opened` ; les deux iframes ne se parlent jamais. `<source-view>` n'est plus déprécié : c'est la forme de l'artefact. Repris : exploratoire et certifié (format de Claude Data), libellés et formats déclarés une fois, vraisemblance vérifiée par le serveur, pas de cache dans la bibliothèque, opt-in par `capabilities`. Pas copié : le partage avec les droits du partageur.
- **Fait quand** : le mainteneur a tranché les décisions ouvertes, et un premier jeu de vingt vraies questions qui demandent une lecture (« pourquoi ça baisse ? ») est écrit.

### 2 · Le modèle lit les chiffres : les premières PR

Le détail, avec ce que chacune teste : [§13 du cadrage](model-reads-data.md#13-le-plan-en-petites-pr). Chacune fusionnable seule ; après e, deux chemins : le premier client (f, h, l) et le playground (g, i, j) :

- **a. La clé canonique** (S) : le hash d'une définition, en JavaScript et en Python.
- **b. Le contrat** (S) : `capabilities.results`, la réponse de `query_data`, le mode `table` sur une définition signée, `meta.computed_at` et `refresh`.
- **c. Définitions signées, en Python** (M) : une signature par définition, rotation, types, libellés et formats, vraisemblance, plafonds, schéma seul.
- **d. Les requêtes certifiées** (S) : le format de Claude Data, badge « Certifié ».
- **e. L'outil `query_data`** (M) : `Conversation`, Open WebUI, MCP. Un test prouve qu'une personne limitée à un magasin ne lit pas les chiffres d'un autre.
- **f. L'état et le moteur instantané** (M) : `state_engine.js`, `table="q_…"` au validateur, les éléments réservés au Host retirés.
- **g. L'iframe du fil et `embedConversation`** (L) : le protocole, le streaming ; un document rouvert s'affiche sans aucune requête.
- **h. L'artefact** (M) : `buildArtifact`, `<source-view>` signée, les vues passées à `resolveQuery`, l'heure, « Actualiser ». Le frame ne reçoit jamais le SQL.
- **i. Enregistrer un artefact** (S) : `save_artifact`, les versions, la carte.
- **j. Le playground réécrit** (M à L) : le fil en iframe, le panneau d'artefact, les conversations enregistrées migrées, le premier test navigateur du playground.
- **k. L'exemple de cache** (S) : un `dict` en mémoire dans un serveur d'exemple, clé calculée après les droits.
- **l. Open WebUI : le message autonome** (M) : chaque message garde ses entrées d'état ; l'artefact est une page du serveur d'outils.
- **m. Les guides** (S) : *Generative AI*, *Security model*, *Sandbox*, *API*.
- **Fait quand** : chez le premier client, avant le 31 janvier 2027, une conversation lit les chiffres et les commente avec des graphiques dans le fil ; rouverte le lendemain, elle réaffiche les mêmes chiffres sans requête ; un artefact créé depuis elle rejoue avec les droits de qui l'ouvre, avec l'heure des chiffres. Le playground réécrit est en ligne à la même date. Décision sur le pari le 15 février 2027.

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
- **Vérifier `BIC_VIEWS_SECRET`** sur le dépôt : le déploiement du playground s'en sert quand il existe (#111) ; sinon, les jetons de vues dépendent d'un secret par défaut.
- **Le cache de la zone Cloudflare** : Browser TTL « respect existing headers », règles de cache par chemin, puis retirer la règle de contournement.

### 7 · Vérifications sur de vrais comptes

- **Pourquoi** : des intégrations documentées n'ont tourné que contre des simulations.
- **Quoi**, par ordre d'utilité pour les paris :
    - **Open WebUI avec un vrai modèle** (le premier client en a besoin ; terrain naturel du pari 1) ;
    - **MCP Apps dans un vrai client** (Claude ou ChatGPT) : ce qui marche, ce qui ne marche pas, dans le guide ;
    - **dbt Cloud** : granularités, casse des colonnes, dialecte, requêtes sauvegardées ;
    - **Supabase** : fait sur un vrai projet le 9 décembre (démo vérifiée chaque semaine). Reste : `check-supabase` refusé (28P01) par le pooler de session avec le pilote Node `pg`, là où psql passe ; supabase-js non testé ;
    - Safari sur iPhone : hauteur des contrôles.
- **Fait quand** : chaque guide concerné dit « vérifié le … avec … », ou dit ce qui ne marche pas.

### 8 · Petits défauts connus

- `formatDelta` affiche « -0% ».
- `layout.css` vers 720 pixels mélange filtres et score cards dans une même grille.
- `python3 -m http.server` ne sert pas d'en-tête CORS : un frame du bac à sable (origine `null`) ne charge pas `layout.css`. Le dire dans le guide et donner une commande qui marche (ou faire tolérer l'échec au frame).
- Le Worker de prévisualisation (`.github/workflows/cloudflare/preview/_worker.js`) liste encore `playground-streamlit`, qui n'est plus déployé.
- **Fait quand** : un test pour chacun quand c'est possible, et les quatre corrigés.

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
