---
title: Feuille de route
search:
  exclude: true
robots: noindex, nofollow
---

# Feuille de route : publier, prouver, réduire

Cette liste découle de la [stratégie du 9 décembre 2026](strategy.md), qui s'appuie elle-même sur l'[analyse stratégique de décembre](analyse-strategique-2026-12.md). Les [trois listes précédentes](done/index.md) sont livrées.

Le cap ne change pas : BI Components affiche, dans vos applications, les tableaux de bord qu'écrivent vos développeurs et votre LLM, et c'est votre moteur de métriques qui y répond. Ce qui change, c'est l'ordre : **on arrête d'ajouter des intégrations**. Il faut d'abord publier ce qui est fait, le vérifier sur de vrais comptes et le mesurer avec de vrais modèles. Ensuite viennent l'exploration gouvernée (les vues sur l'entrepôt) et une cure d'amaigrissement.

Aucune page du site ne renvoie ici. Tailles : S, environ une journée pour un agent avec une relecture ; M, deux à trois jours ; L, une semaine ou plus. Un item qui dépasse une semaine reçoit son propre brief avant de commencer.

## Ordre de priorité

| # | Tâche | Pourquoi maintenant | Taille | Axe |
|---|---|---|---|---|
| 1 | ~~[Compléter le CHANGELOG et publier 1.10.0](#1-completer-le-changelog-et-publier-1100)~~ **Fait** (reste `BIC_VIEWS_SECRET`, à faire par le mainteneur) | Les guides en ligne décrivent des fonctions que npm et PyPI n'ont pas | S | Publier |
| 2 | ~~[Un rendu qui lève une exception ne boucle plus](#2-un-rendu-qui-leve-une-exception-ne-boucle-plus)~~ **Fait** | Une page peut geler le navigateur | S | Publier |
| 3 | [Vérifications sur de vrais comptes](#3-verifications-sur-de-vrais-comptes) | Des intégrations documentées n'ont jamais tourné hors simulation | M | Prouver |
| 4 | [Évaluations avec de vrais modèles et de vraies questions](#4-evaluations-avec-de-vrais-modeles-et-de-vraies-questions) | La promesse centrale n'est pas mesurée | M | Prouver |
| 5 | [Un cœur plus léger](#5-un-coeur-plus-leger) | 106 kB compressés au lieu de 68, plus une copie inutile dans chaque app Vite | M | Réduire |
| 6 | [Petits défauts connus](#6-petits-defauts-connus) | Visibles par les lecteurs ou gênants en CI | S | Publier |
| 7 | [Écrire le gel et geler ce qui n'a pas d'utilisateur](#7-ecrire-le-gel-et-geler-ce-qui-na-pas-dutilisateur) | La grammaire a été dégelée un jour après avoir été gelée | S | Réduire |
| 8 | [Vues, phase 2 : l'entrepôt et la matérialisation](#8-vues-phase-2-lentrepot-et-la-materialisation) | Ce qui distingue le projet des data agents | L | Explorer |
| 9 | [Les apps d'exemple dans Firefox et WebKit](#9-les-apps-dexemple-dans-firefox-et-webkit) | La bibliothèque l'est, ses exemples non | S | Publier |
| 10 | [Une documentation deux fois plus courte](#10-une-documentation-deux-fois-plus-courte) | 93 000 mots, seize pages de comparaison | M | Réduire |
| 11 | [Le cache de la zone Cloudflare](#11-le-cache-de-la-zone-cloudflare) | Une règle de contournement tient lieu de réglage | S | Publier |
| 12 | [2.0.0 : le versionnage sémantique comme engagement](#12-200-le-versionnage-semantique-comme-engagement) | Après 3 et 4, pas avant | S | Publier |

**Plus tard** (ne pas commencer sans demande) : [dashboards figés](#plus-tard-dashboards-figes), [ce qui manque à `<metrics-explorer>` par rapport à Rill](#plus-tard-metrics-explorer-et-rill).

## Le détail

### 1 · Compléter le CHANGELOG et publier 1.10.0

- **Pourquoi** : depuis 1.9.0, l'essentiel du travail récent n'est pas publié. La section « Unreleased » oublie `<source-cube>` (#83), la couche moteur (#86), le site versionné (#87), le dbt Semantic Layer (#90), `<source-supabase>` (#105) et `<source-view>` dans le bac à sable (#107). Elle a aussi deux sections « Fixed ».
- **Quoi** : reprendre les sections `## Changelog` des PR #83 à #108 ; regrouper Added / Changed / Breaking / Fixed. Écrire sous **Breaking** ce qui change des réponses : périodes de fin de mois (#83), jours fusionnés des comparaisons par jour (#92), filtres MetricFlow avec les droits du lecteur (#86). `embedDashboard({ connect })` n'a jamais été publié et n'a pas à y figurer. Version **1.10.0**, pas 2.0.0 (voir l'item 12). Avant de publier, configurer `BIC_VIEWS_SECRET` sur le playground déployé, pour que les jetons de vues ne dépendent pas d'un secret par défaut.
- **Taille** : S.
- **Fait quand** : `npm view bi-components version` et `pip index versions bi-components` donnent 1.10.0, la release GitHub `v1.10.0` existe, les versions épinglées des guides sont à jour, et chaque PR fusionnée depuis 1.9.0 a sa ligne dans le CHANGELOG.

**Fait** le 9 décembre 2026 : CHANGELOG complet (section 1.10.0), version 1.10.0 publiée sur npm et PyPI, release GitHub `v1.10.0`, versions épinglées à jour. **Reste au mainteneur** : définir `BIC_VIEWS_SECRET` sur le playground déployé (un secret que lui seul peut poser), pour que les jetons de vues ne dépendent pas d'un secret par défaut.

### 2 · Un rendu qui lève une exception ne boucle plus

- **Pourquoi** : dans Docusaurus, un composant dont le rendu lève une exception a été relancé sans fin. Pour un lecteur, la page gèle.
- **Quoi** : une garde dans le cycle de rendu des composants : après une exception, afficher l'erreur dans le composant, ne pas relancer tant que ses attributs ou sa réponse n'ont pas changé, et compter les rendus pour couper une boucle.
- **Taille** : S.
- **Fait quand** : un test e2e avec un composant qui lève à chaque rendu montre une erreur lisible, un nombre de rendus borné, et une page qui répond.

**Fait** le 9 décembre 2026. La cause : l'état d'erreur écrit `data-state` sur l'élément, et l'observateur d'attributs le prenait pour un changement de la page, parce que le Babel de Docusaurus (mode *loose*) avait changé `[...map]` en `[].concat(map)` et que les enregistrements ne se lisaient plus ; le composant se relançait, levait à nouveau, réécrivait `data-state`, sans jamais rendre la main. `watchAttributes` compare désormais les attributs eux-mêmes ; une garde (`src/components/render_guard.js`) garde l'erreur tant que les attributs, les filtres ou la langue ne changent pas, journalise une erreur JavaScript une fois, et arrête un composant après 10 échecs en 2 s. Test e2e « render loop », dans la page telle quelle et avec des enregistrements illisibles.

### 3 · Vérifications sur de vrais comptes

- **Pourquoi** : les guides décrivent des intégrations qui n'ont tourné que contre des simulations ou des images locales. Le premier adopteur qui essaie sur son compte trouvera ce que les tests ne voient pas.
- **Quoi**, une liste à cocher, chacune avec ce qui a été corrigé :
    - **dbt Cloud** : chaînes de granularité, casse des colonnes, dialecte, requêtes sauvegardées.
    - **Supabase** : schéma exposé, passerelle, connexion supabase-js, `app_metadata` dans les politiques.
      *Vérifié le 9 décembre 2026 sur un vrai projet (démo en ligne, `supabase-demo.yml` chaque semaine) : schéma `bi` exposé, clés `sb_publishable_`/`sb_secret_` (Authorization seulement avec le JWT de l'utilisateur), RLS par `app_metadata.store`, refus d'anon et des mesures inconnues, inscriptions fermées. Reste ouvert : `check-supabase` (pilotes Node `pg` et `postgres.js`) refusé par le pooler de session (28P01) là où psql passe ; connexion supabase-js non testée.*
    - **Open WebUI** avec un vrai modèle (pas l'enregistrement).
    - **MCP Apps** dans un vrai client (Claude ou ChatGPT) : ce qui marche, ce qui ne marche pas, dans le guide.
    - **Safari sur iPhone** : hauteur des contrôles.
- **Taille** : M (dépend de l'accès aux comptes ; à faire avec le mainteneur).
- **Fait quand** : chaque guide concerné dit « vérifié le … avec … », ou dit ce qui ne marche pas.

### 4 · Évaluations avec de vrais modèles et de vraies questions

- **Pourquoi** : les 50 questions publiques sont générées, et les réponses de référence viennent d'un agent qui a écrit les cas. Aucun vrai modèle n'a été mesuré. C'est la promesse centrale du projet.
- **Quoi** : faire tourner `npx bi-components eval` avec deux ou trois vrais modèles (`--command`) sur le jeu public et sur `evals/explore` ; ajouter un jeu de vraies questions anonymisées du cas d'origine (privé si besoin, avec seulement les scores publiés) ; ajouter des cas pour `<metrics-explorer>` et les vues, qui n'en ont pas tiré de vraies questions.
- **Taille** : M.
- **Fait quand** : `docs/guides/evals.md` publie un tableau de scores par modèle (valide, correct, corrections nécessaires), daté, avec la commande pour le reproduire.

### 5 · Un cœur plus léger {#5-un-coeur-plus-leger}

- **Pourquoi** : `bi-components.js` fait 106 kB compressés (68 kB en 1.8.0). `<metrics-explorer>` (environ 17 kB) et Supabase (environ 4 kB) sont payés par toutes les pages. Chaque app Vite ou SvelteKit embarque en plus une copie inutile d'environ 250 kB, à cause de l'adresse `components` par défaut dans le bundle du Host.
- **Quoi** : charger à la demande `<metrics-explorer>`, les sources rares (`source-cube`, `source-supabase`) et l'export, comme `echarts.js` et `ssf.js` ; supprimer l'import statique qui fait embarquer `bi-components.js` aux apps ; publier dans le guide d'installation le poids d'une page « score cards + un graphique » (ECharts compris, 369 kB compressés aujourd'hui), pour que personne ne soit surpris.
- **Taille** : M.
- **Fait quand** : le cœur fait moins de 70 kB compressés, aucune balise ne change, et le build d'une app d'exemple ne contient plus de copie de `bi-components.js`.

### 6 · Petits défauts connus

- **Pourquoi** : visibles, ou gênants pour la CI.
- **Quoi** :
    - `formatDelta` affiche « -0% » ;
    - `layout.css` vers 720 pixels mélange filtres et score cards dans une même grille ;
    - `npm run build -- --sizes` écrit une entrée `layout.css` que les tests refusent.
- **Taille** : S.
- **Fait quand** : un test pour chacun, et les trois corrigés.

### 7 · Écrire le gel et geler ce qui n'a pas d'utilisateur

- **Pourquoi** : la grammaire, gelée en 1.9.0, a été dégelée par #83 le lendemain. La surface (cinq sources, cinq moteurs, cinq paquets d'intégration, une vingtaine d'exemples) dépasse ce qu'une personne peut maintenir.
- **Quoi** : dans `CONTRIBUTING.md`, une règle : aucune balise, aucun attribut, aucune intégration sans cas d'évaluation tiré d'une vraie question ou sans demande d'utilisateur. Marquer comme gelés (corrections de bugs seulement) : `<source-supabase>`, les exemples Open WebUI, Docusaurus et SvelteKit, la parité Rill de `<metrics-explorer>`. Dire dans chaque guide concerné ce que « gelé » veut dire.
- **Taille** : S.
- **Fait quand** : la règle est dans `CONTRIBUTING.md`, et chaque élément gelé l'indique dans son guide ou son README.

### 8 · Vues, phase 2 : l'entrepôt et la matérialisation

- **Pourquoi** : les data agents écrivent déjà du SQL complet. Ce qui distingue BI Components, c'est de le faire dans le bon canal, à côté des chiffres certifiés et visiblement distinct d'eux. La phase 1 (#107) ne tourne que sur DuckDB. Voir [source-view.md](source-view.md), §10 et §11.
- **Quoi** :
    - **Matérialisation** sur Snowflake (tables `TRANSIENT`, schéma dédié, `DATA_RETENTION_TIME_IN_DAYS = 0`, tâche de nettoyage), BigQuery (dataset avec expiration par défaut, `CREATE TABLE IF NOT EXISTS … AS SELECT`) et Postgres (`UNLOGGED`, verrou consultatif). Le nom de la table est un hash du SQL normalisé, du dialecte, du **périmètre de droits du lecteur**, de la version du registre et de l'époque de fraîcheur. Création paresseuse, dédupliquée, avec dry run et plafonds de coût ; schéma lisible par l'API seule ; `meta.computed_at` affiché par le badge.
    - **Vues et `<metrics-explorer>`** : un explorateur sur une vue.
    - **Un outil MCP `create_view`**, pour les clients qui créent la vue par un outil plutôt que dans le HTML.
    - **Un exécuteur d'évaluations JavaScript pour les vues**, comme celui de Python.
    - Avant une mise en production : la revue de sécurité extérieure (voir « Hors code »).
- **Taille** : L (deux semaines ; brief propre avant de commencer).
- **Fait quand** : une même vue, ouverte par deux lecteurs de même périmètre, ne crée qu'une table ; deux périmètres différents en créent deux, et un test prouve qu'aucun ne lit la table de l'autre ; le guide « Views on your warehouse » décrit les trois entrepôts.

### 9 · Les apps d'exemple dans Firefox et WebKit

- **Pourquoi** : la bibliothèque est testée dans trois navigateurs, les apps React, Vue, SvelteKit et Docusaurus seulement dans Chromium.
- **Quoi** : faire tourner leurs tests e2e dans les trois navigateurs en CI.
- **Taille** : S.
- **Fait quand** : la CI les lance dans les trois navigateurs, au vert.

### 10 · Une documentation deux fois plus courte

- **Pourquoi** : environ 93 000 mots pour 30 guides et 16 pages de comparaison. Personne ne les lit en entier, et seize comparaisons ne se tiennent pas à jour.
- **Quoi** : un guide « commencer avec votre moteur » qui suffit pour un premier tableau de bord ; guides raccourcis de moitié ; pages de comparaison regroupées en cinq ou six (BI embarquée, BI as code, outils de BI, assistants et data agents, generative UI, faire soi-même) ; une relecture par un anglophone natif.
- **Proposition détaillée** : [simplification.md](simplification.md) (exemples 24 → 19, une version en ligne et deux sources par exemple, services Cloud Run 8 → 5, guides 30 → 21, comparaisons 16 → 7, menu 73 → 42 pages, plan en 15 PR). Pas encore appliquée.
- **Taille** : M.
- **Fait quand** : le nombre de mots des guides et des comparaisons a baissé de moitié, et `mkdocs build --strict` passe sans redirection cassée.

### 11 · Le cache de la zone Cloudflare

- **Pourquoi** : le site statique contourne le cache par une règle, faute de réglage propre de la zone.
- **Quoi** : régler la zone (Browser TTL « respect existing headers », règles de cache par chemin), puis retirer la règle de contournement. Réglage manuel dans Cloudflare, par le mainteneur.
- **Taille** : S.
- **Fait quand** : après un déploiement, une nouvelle page charge la nouvelle bibliothèque sans rechargement forcé, et les fichiers versionnés sont servis depuis le cache.

### 12 · 2.0.0 : le versionnage sémantique comme engagement

- **Pourquoi** : à partir de 2.0.0, seule une version majeure peut casser un tableau de bord. Il ne faut pas s'y engager avant d'avoir vérifié le contrat sur de vrais comptes.
- **Quoi** : après les items 3 et 4, revoir le contrat et la grammaire une dernière fois, retirer ce qui n'a pas d'usage, publier 2.0.0.
- **Taille** : S (si 3 et 4 sont faits).
- **Fait quand** : 2.0.0 est publiée, et le CHANGELOG dit ce que couvre l'engagement (balises, attributs, contrat, schémas).

### Plus tard : dashboards figés

Une page ou un rapport qui n'interroge plus le moteur : bonne analyse dans [frozen-dashboards.md](frozen-dashboards.md). **Pas maintenant**, à la demande du mainteneur. Taille : L.

### Plus tard : `<metrics-explorer>` et Rill

Ce qui n'est pas reproduit de Rill : pivot par glisser-déposer, choix des mesures et des dimensions, sélection de période à la souris, classements multi-mesures, seuils, couleurs « plus bas est mieux ». **Pas prévu** : l'explorateur reste un composant, pas un outil d'exploration. Un élément n'entre que s'il a un cas d'évaluation ou un utilisateur.

## Hors code

- **Une revue de sécurité extérieure** du bac à sable, des vérifications serveur et des vues, avec le rapport lié depuis [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md). Avant la matérialisation en production.
- **Une étude de cas** avec l'accord du grand réseau de distribution : l'architecture, le nombre d'utilisateurs, ce qu'un moteur maison apporte, sans le nommer s'il le faut.
- **Un premier adopteur externe**, accompagné : une équipe qui a Cube ou MetricFlow et une app à elle.

## Pas prévu

- La parité avec les outils de BI : cartes, drill-down, rafraîchissement automatique, envois planifiés, éditeur, sauvegarde.
- Faire du fichier de mesures (ou des tables `bi.*` de Supabase) une couche sémantique concurrente des moteurs.
- De nouvelles intégrations de framework, de chat, de site ou de base de données sans demande.
- De nouveaux types de graphiques.
- Courir après les étoiles plutôt qu'après des équipes qui ont le même problème.

## Fait

Livré depuis la [troisième liste](done/third-twelve.md), entre 1.9.0 et aujourd'hui, et publié dans 1.10.0 (item 1) :

- Cube depuis le navigateur (`<source-cube>`, #83, #84) et dans le bac à sable via le Host (#88, #94) ;
- la couche moteur partagée (#86) ;
- le site qui charge une bibliothèque versionnée (#87) et le Worker Cloudflare sans cache pour Cloud Run (#98) ;
- le dbt Semantic Layer comme moteur Python et dans le playground (#90, #96) ;
- Markdoc : catalogue (#85) et conversation (#89) ;
- `date-column` gardé dans le bac à sable (#91) ; jours fusionnés des comparaisons (#92) ;
- exemples dédoublonnés et visibles (#93, #95) ; apps React et Vue (#97), SvelteKit (#102), Docusaurus (#103), Open WebUI et sa vidéo (#100, #108) ; apps en ligne sur Cloud Run (#104, #106) ;
- `<metrics-explorer>` (#99) ;
- `<source-supabase>` (#105) ;
- `<source-view>` dans le bac à sable, sur DuckDB (#107) ;
- les analyses [dashboards figés](frozen-dashboards.md) et [source-view](source-view.md) (#101).
- la proposition de [simplification](simplification.md) des exemples, guides et comparaisons (pas encore appliquée).
