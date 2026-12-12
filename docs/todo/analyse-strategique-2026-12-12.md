---
title: Analyse stratégique (12 décembre 2026, après 1.14.1 et Open Data Analytics)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : la preuve existe, le produit pas encore

*12 décembre 2026, après 1.14.1, la décision de positionnement du 11 décembre et deux jours d'Open Data Analytics. Document interne, franc par choix. Il fait suite à l'[analyse du 10 décembre](analyse-strategique.md), gardée telle quelle comme historique, et à la [stratégie du 9 décembre](strategy.md), dont la [décision du 11 décembre](strategy.md#decision-du-11-decembre-2026-dashboards-as-code-any-client-writes-them-any-engine-answers-them) fixe le positionnement. Les faits viennent des dépôts (bi-components à `cbfe897c`, open-data-analytics à `9a70ecf`, bigfunctions à `de6252e`) et des API publiques, lus le 12 décembre 2026. Ce qui est une opinion est marqué **(avis)** ; ce qui n'a pas pu être vérifié, **non vérifié**.*

---

## 0. En une page

**Cinq conclusions**

1. **Open Data Analytics est devenu la meilleure preuve du positionnement.** Une question dans Claude, un tableau de bord vivant écrit en balises, gardé par `save_artifact`, relu, puis ouvert dans une galerie publique sur un autre moteur (DuckDB-WASM dans le navigateur) : c'est « écrit une fois, ouvert partout », en vrai. Mais la galerie montre l'**exploration**, pas la **référence gouvernée** : aucune mesure nommée, du SQL sur des tables dans chaque page.
2. **La priorité 1 du 10 décembre n'a pas avancé dans BI Components.** OAuth, stockage persistant, serveur installable : rien de neuf dans le dépôt. Elle a avancé **dans Open Data Analytics**, qui a son propre serveur MCP (stockage Firestore versionné, garde-fous SSRF, limites d'appels, authentification d'origine). Deux serveurs divergent déjà.
3. **Le positionnement est tranché, mais il n'est écrit que dans Compare.** Le README, l'accueil, la description npm et celle de GitHub disent encore « Dashboards on your metrics engine » ou « AI-generated dashboards, safe to embed ». Et deux mots de la formule ne sont pas encore prouvés : « any client » (ChatGPT n'est pas testé) et « any engine » (aucun entrepôt direct : ni BigQuery, ni Snowflake, ni Postgres hors Supabase).
4. **La question qui décide de tout n'est toujours pas mesurée** : des balises font-elles mieux qu'un artefact écrit librement par le modèle (Chart.js + l'outil `query` du connecteur) ? Open Data Analytics est le banc d'essai prêt à l'emploi.
5. **BigFunctions : oui à une petite expérience, non à une fonction qui renvoie un tableau de bord.** Le public de BigFunctions (équipes data sur BigQuery) est le bon ; la valeur est dans un **moteur BigQuery** pour BI Components et une **page de la documentation de BigFunctions** écrite avec les balises, pas dans une BigFunction qui renvoie du HTML que la console BigQuery n'affiche pas.

**Trois prochains coups, dans l'ordre**

1. **Mesurer** : ChatGPT sur le connecteur d'Open Data Analytics, puis dix questions « balises contre code libre » sur le même connecteur. Une semaine.
2. **Un seul serveur** : remonter dans le paquet Python ce qu'Open Data Analytics a construit (`ArtifactStore`, garde-fous, limites), puis l'OAuth et un moteur BigQuery. C'est le jalon 1 du 10 décembre, par le chemin le plus court.
3. **Fermer la boucle de la référence** dans Open Data Analytics : des mesures nommées déclarées dans le catalogue sur deux sources, le badge « certifié / exploratoire » visible dans la galerie, puis publier le billet « gouverner la référence, pas l'exploration ».

---

## 1. Où on en est (faits)

### BI Components

| | 12 décembre 2026 |
|---|---|
| Version | **1.14.1** (npm et PyPI). 1.12.0 le 10, 1.13.0, 1.14.0 et 1.14.1 le 11 décembre |
| Depuis l'analyse du 10 décembre (#156) | 44 commits, dont 28 de documentation ou d'exemples |
| Moteurs | Fichier de mesures et vues sur DuckDB ; DuckDB-WASM dans la page (`<source-table>`) et, depuis 1.14.0, **dans le Host** (`createDuckDBEngine`) pour les frames sans réseau ; Supabase ; Cube ; dbt Semantic Layer et MetricFlow derrière un hôte Python. **Pas de moteur BigQuery, Snowflake ou Postgres direct** : `compile_sql(..., dialect="bigquery")` écrit le SQL, personne ne l'exécute |
| Serveur d'exemple | `docs/examples/server` (environ 2 400 lignes) : le playground, le serveur MCP et la page des artefacts sauvegardés, une seule application. Stockages **en mémoire** (`stores.py`), identité **sans OAuth** (`identity.py` n'en est que la couture) |
| Clients | **Claude testé le 11 décembre** (claude.ai, via le connecteur d'Open Data Analytics). **ChatGPT pas encore testé** : la référence du serveur MCP le dit |
| Documentation | Guides passés d'environ 56 600 mots à environ 19 000 (comptés avec le balisage), budgets de mots vérifiés par la CI (`scripts/doc_budget.py --strict`) ; un onglet Reference d'environ 45 000 mots ; exemples en galerie, codés par les deux questions (qui écrit, qui répond) |
| Poids | `bi-components.js` 118 kB compressés (`scripts/sizes.json`), plus 369 kB d'ECharts dès un graphique ; le Host 60 kB |
| Utilisateurs | Un en production (le premier client). 13 étoiles. npm : 2 168 téléchargements du 11 novembre au 10 décembre ; PyPI : 989 sur sept jours. **Ces chiffres comptent la CI et nos propres déploiements : ce n'est pas un signal d'usage** |

### Ce que l'analyse du 10 décembre recommandait, et ce qui en est fait

| Recommandation | État au 12 décembre |
|---|---|
| 1 · Un serveur MCP déployable (OAuth, stockage persistant, paquet installable, entrepôt, matrice de clients) | **Pas commencé dans BI Components.** Une partie existe dans Open Data Analytics (stockage Firestore, garde-fous), dans un autre code |
| 2 · Mesurer balises contre code libre | **Pas commencé** |
| 3 · Le démonstrateur open data, « petit et rapide » | **Fait, et bien au-delà du « petit »** : galerie, connecteur, votes, signalements, revue quotidienne et analyse hebdomadaire par des agents (§4) |
| 4 · Une boucle de retour minimale | Pas commencé ; la revue automatique d'Open Data Analytics en est une forme, sur les tableaux de bord et non sur les mesures |

---

## 2. Ce qui a changé depuis le 10 décembre

- **Le positionnement est tranché** (11 décembre) : « **Dashboards as code. Any client writes them, any engine answers them.** » et « **The dashboard language between your AI and your data: write a dashboard once — in a conversation, in your code or from your app — and open it anywhere, on the engine you have.** » MCP n'est que la porte des assistants ; les applications passent par HTTP ou un moteur dans le navigateur. « MCP first » et « one backend » sont abandonnés. L'index de [Compare](../compare/index.md) et [AI in the conversation](../compare/assistants.md#any-client-any-engine) le disent.
- **Le playground, Streamlit et le serveur MCP ne font qu'un** (1.13.0) : le modèle du playground appelle les outils du serveur MCP ; une seule base d'exemple (les commandes) ; `bi_components.Conversation` retiré.
- **DuckDB-WASM dans le Host** (1.14.0) : un tableau de bord en frame scellé lit des fichiers publics sans que le frame ait de réseau. C'est ce qui fait tourner la galerie d'Open Data Analytics.
- **Des correctifs venus d'un usage réel** : 1.13.0 (gzip, fuseaux horaires, détection de format, nouvelles tentatives de `<source-table>`) et 1.14.1 (le titre des libellés d'un graphique en barres horizontal, « arrondissement » au-dessus de « Paris 01 ») viennent des tableaux de bord d'Open Data Analytics.
- **La documentation a été refaite autour de deux questions**, avec des schémas et des budgets de mots. C'est l'essentiel du travail des deux derniers jours.
- **Open Data Analytics est en ligne** (dépôt créé le 10 décembre à 23 h 55 UTC) : voir §4.
- **L'infrastructure** est passée à Terraform (dépôt unytics/terraform), avec un Worker Cloudflare devant les services et un secret d'origine (`ORIGIN_AUTH`) dans les deux dépôts.
- **Un billet de blog est prêt** (PR unytics/unytics.github.io#15, ouverte le 11 décembre, pas fusionnée) : « Chacun ses chiffres dans Claude : gouverner la référence, pas l'exploration ».

---

## 3. Vérification du positionnement

La formule est bonne **(avis)** : elle dit ce qui est commun à tous les cas (les balises), pas ce qui varie (le client, le moteur), et la comparaison avec SQL se comprend en une ligne. Ce qui reste à vérifier, c'est qu'elle soit **écrite partout** et **vraie mot par mot**.

### Écrite partout ?

| Surface | Ce qu'elle dit aujourd'hui | Alignée ? |
|---|---|---|
| Compare (index, AI in the conversation) | La formule et la deuxième ligne | Oui |
| Accueil du site (`docs/index.md`), `site_description` | « Dashboards on your metrics engine » | Non |
| README | « Dashboards on your metrics engine » | Non |
| `package.json` (npm) | « Dashboards on your metrics engine… » | Non |
| Description du dépôt GitHub | « AI-generated dashboards, safe to embed » | Non, et c'est l'ancienne promesse |

La décision du 11 décembre prévoyait de reprendre l'accueil et Get started « ensuite, sur demande ». **(avis)** Il faut le demander maintenant : ce sont les surfaces que lit un visiteur venu d'Open Data Analytics ou du billet. Une petite PR, plus la description GitHub (à la main).

### Vraie mot par mot ?

| Mot de la formule | Preuve | Ce qui manque |
|---|---|---|
| **Dashboards as code** | Les balises, le validateur JS et Python, des pages en Git (la galerie : un fichier `dashboard.html` par tableau de bord, relu en PR) | Rien d'important |
| **Any client writes them** | Claude (testé le 11 décembre), les développeurs, les applications (exemples React, Vue, Svelte, Streamlit, FastAPI) | **ChatGPT pas testé.** Tant qu'il ne l'est pas, « any client » repose sur un seul assistant |
| **Any engine answers them** | Supabase (vrai projet, vérifié chaque semaine), Cube, dbt Semantic Layer et MetricFlow (dbt Cloud non vérifié sur un vrai compte), DuckDB et DuckDB-WASM, le moteur maison du premier client | **Aucun entrepôt direct.** Un lecteur qui a BigQuery ou Snowflake sans couche sémantique ne trouve pas son moteur |
| **Write once, open anywhere** | Open Data Analytics : un artefact Claude (sans balise de source, `run_queries`) devient, par `save_artifact`, une page de la galerie lue par DuckDB-WASM ; le serveur ajoute les `<source-table>` | Le même tableau de bord ouvert dans **une application d'entreprise** sur des données privées, avec les droits de qui regarde : montré dans les exemples, pas dans un cas public |
| **The dashboard language** | Une grammaire de 27 balises | **(avis)** « Language » sonne comme un standard. L'analyse du 10 décembre a abandonné l'axe « standard » ; c'est cohérent tant qu'on n'écrit ni spécification ni catalogue pour d'autres. À ne pas transformer en chantier |

**Conclusion** : la formule tient, à deux preuves près, toutes deux petites : un test ChatGPT et un moteur d'entrepôt direct. Le reste est de la mise à jour de textes.

---

## 4. Open Data Analytics dans la stratégie

### Ce que c'est (faits)

- **Une galerie** (https://opendata.unytics.io) : **11 tableaux de bord**, **11 sources** au catalogue (licences : Licence Ouverte 2.0, CC BY 4.0, domaine public américain), **5 miroirs** Parquet de 3 ko à 3,4 Mo dans Git. Un seul Host sur GitHub Pages, chaque tableau de bord dans un frame scellé, DuckDB-WASM dans le Host, BI Components 1.14.1.
- **Un connecteur MCP public** (`/mcp`, sans authentification, FastMCP sur Cloud Run derrière un Worker Cloudflare), environ 2 600 lignes de Python à lui, qui utilise le paquet `bi-components` pour les vérifications et le SQL. Cinq outils : `search_sources`, `query` (DuckDB sur le catalogue et sur tout fichier https public), `bi_components_reference`, `run_queries` (le contrat de BI Components, appelé par l'artefact), `save_artifact` (vérifie la page avec les règles de la galerie, ouvre une PR, ne fusionne jamais).
- **Des garde-fous sérieux** : SSRF (adresses publiques seulement, pas de DNS rebinding, redirections revérifiées), DuckDB verrouillé (une instruction, pas d'extension, 1 Go, 30 s), limites par adresse (`query` 20 par minute, `save_artifact` 5 par heure et 50 par jour pour tous), jeton GitHub limité au dépôt.
- **Une communauté minimale** : votes et signalements (Firestore, Cloudflare Turnstile, empreinte HMAC sans adresse ni cookie), tri Populaire / Récent, masquage à 3 signalements.
- **Une revue quotidienne par un agent** (skill `review-dashboard-prs`) : sécurité, licence, données personnelles, rendu, pertinence, deux ou trois chiffres recalculés avec DuckDB ; il fusionne, demande des changements ou refuse.
- **Une analyse hebdomadaire autonome** (skill `weekly-analysis`) : un sujet d'actualité, des données officielles, un tableau de bord, une PR relue par un sous-agent indépendant ; au plus une par semaine.
- **Un `ArtifactStore`** (versions immuables, brouillon → proposé → publié, votes, signalements) que le README dit « fait pour être réutilisé par BI Components ».

### Traction (faits, au 12 décembre)

| Signal | Valeur | Lecture |
|---|---|---|
| Âge du dépôt | 2 jours | Trop tôt pour juger quoi que ce soit |
| Étoiles | 5 | — |
| PR | 50, toutes au compte du mainteneur ; 4 portent le label `artifact` (#23, #30, #31, #33) | Une PR ouverte par `save_artifact` porte le compte du jeton : **on ne voit pas qui a proposé**. Le billet parle de quatre propositions venues du connecteur |
| Votes | 2 au total (`/api/counts`) | — |
| Audience | Plausible ajouté le 12 décembre | **Aucune donnée de trafic encore** |

**(avis)** Aucune traction n'est visible, et c'est normal à deux jours. Ce qui compte : décider **maintenant** ce qu'on mesurera fin janvier (§7).

### Ses cinq rôles, notés

| Rôle | Ce qui le prouve | Note **(avis)** |
|---|---|---|
| **Preuve publique** du positionnement | Le seul endroit où « écrit dans Claude, gardé, ouvert ailleurs » se voit en vrai, sans compte, sur des données que tout le monde peut vérifier ; cité par Compare, l'accueil, le README | **très bon** |
| **Banc d'essai** | Deux versions de BI Components (1.13.0, 1.14.1) corrigées d'après ses tableaux de bord ; le connecteur est le seul client MCP réel testé | **très bon** |
| **Moteur de contenu** | L'analyse hebdomadaire (un tableau de bord par semaine), le billet sur la gouvernance de la référence, les cas réels (El Niño 2026 : chiffres recalculés par la revue, 2,73 et 2,15) | **bon**, à condition que la qualité tienne sans relecture humaine |
| **Canal d'acquisition** (utilisateurs du connecteur → BI Components) | Rien encore. Le connecteur n'est inscrit dans aucun annuaire (feuille de route du dépôt) | **inconnu** : à mesurer, pas à supposer |
| **Démonstration de la gouvernance de la référence** (explorer librement dans Claude, promouvoir par une contribution relue, chacun propose une nouvelle version) | La promotion par PR et la revue à deux étages existent ; proposer une nouvelle version d'un tableau de bord existant marche | **moyen** : la moitié « définitions » manque (ci-dessous) |

### L'idée de la gouvernance de la référence

Le billet (PR #15) dit l'essentiel **(avis : c'est le meilleur récit que le projet ait eu)** : on ne gouverne pas l'exploration, on gouverne deux choses, **les définitions que lit l'assistant** et **la façon dont un tableau de bord devient une référence**. Il parle aux équipes data qui voient leurs métiers ouvrir Claude, ce qui est exactement le public de BI Components. Et il ne dépend d'aucun client : la PR, le registre, les définitions vivent chez l'entreprise.

Ce que la galerie ne montre pas encore, et que le billet reconnaît honnêtement :

1. **Pas de mesures nommées.** Chaque page écrit son SQL sur les tables. Les règles de la galerie interdisent même `measures-file` sur `<source-table>` (`scripts/validate.py`), à juste titre : c'est une adresse que le Host téléchargerait. La bonne forme : des mesures **déclarées dans le catalogue** (`sources/<id>.yaml`), ajoutées par le build et par `save_artifact` comme le sont déjà les `<source-table>`. Alors la galerie montre côte à côte une mesure garantie et un calcul exploratoire, avec le badge « Exploratory ».
2. **Reprendre une référence dans Claude** : aucun outil ne remet un tableau de bord de la galerie au modèle pour qu'il le fasse évoluer. Un outil en lecture (`get_dashboard(id)`) suffit.
3. **Pas de droits** : données ouvertes, chacun voit tout. C'est le rôle des exemples et du premier client, pas de la galerie.

### Les risques d'Open Data Analytics

| Risque | Fait | Parade **(avis)** |
|---|---|---|
| **Dilution de l'effort** | 50 PR en deux jours sur Open Data Analytics (votes, Turnstile, SEO, cache, miroirs), zéro sur la priorité 1 | Geler les fonctions communautaires et le site ; n'y ajouter que ce qui sert la preuve ou la mesure |
| **Deux serveurs MCP** | Le serveur d'Open Data Analytics et le serveur d'exemple de BI Components (environ 2 400 lignes) font la même chose différemment ; le premier est en avance (stockage persistant, garde-fous) | Remonter ses pièces dans le paquet ; Open Data Analytics devient un **utilisateur** du paquet, ce qui était le plan du 10 décembre (« tout le code vit dans BI Components ») |
| **Coût** | Cloud Run 0 à 2 instances (2 CPU, 4 Gio), Firestore, deux sessions planifiées d'agent (quotidienne, hebdomadaire) ; montant **non vérifié** | Faible tant que le trafic l'est ; plafonds déjà en place. Relire la facture fin janvier |
| **Publication automatique d'une erreur** | La revue fusionne seule ; l'analyse hebdomadaire publie sans humain. La revue recalcule les chiffres avec les requêtes de la page : elle attrape un chiffre faux, pas une mauvaise question | Garder la règle « pas d'élections, pas de conflits, pas de personnes » de l'analyse hebdomadaire **aussi pour la revue** des propositions ; un sujet politique (la galerie a un tableau de bord sur l'abstention) attend le mainteneur |
| **Licences des données** | DVF : réidentification interdite ; miroirs redistribués depuis Git ; attribution affichée sur chaque page | Les règles existent (revue, `sources/*.yaml`). Ne pas accepter de licence à partage à l'identique sans décision |
| **Abus d'un connecteur public** | Sans authentification, avec téléchargement d'URL arbitraires | Garde-fous déjà là ; surveiller les journaux après l'inscription dans un annuaire |

**Verdict (avis)** : garder Open Data Analytics, le **mettre au service** de BI Components (preuve, banc de mesure, contenu), **arrêter de l'agrandir**. Trois ajouts seulement : les mesures du catalogue, l'outil pour reprendre une référence, l'inscription dans l'annuaire de Claude.

---

## 5. L'option BigFunctions

### Ce qu'est BigFunctions (faits, lus dans le dépôt)

- Un cadre et un catalogue de fonctions BigQuery du même mainteneur : **148 fonctions** hors `wip/` (plus 3 en cours), dont 55 en SQL, 43 en Python (fonctions distantes sur Cloud Run), 19 en JavaScript, 24 procédures ; déployées dans **39 datasets publics**, un par région (`bigfunctions.eu.…`), appelables sans installation.
- **Il produit déjà du HTML** : `chart` (Chart.js par `render_template`), `sankey_chart` (Google Charts), et les procédures `explore_table`, `explore_column`, `explore_dataset`, qui renvoient une page de statistiques et d'histogrammes. La console BigQuery affiche ce HTML **comme une chaîne** : il faut le copier ailleurs pour le voir.
- Sa documentation est un site **MkDocs Material avec `md_in_html`** ; elle a déjà une page d'exemple Mosaic (« Generate Static Dashboards using Mosaic »).
- **Étoiles et nombre d'utilisateurs non lus** : l'API REST de GitHub a été refusée pour ce dépôt dans cette session (lecture Git seulement). Le public est réel (communauté, Slack, contributeurs), son ampleur n'est pas chiffrée ici.

### Ce qui existe côté BI Components pour BigQuery (faits)

- **Pas de moteur BigQuery.** `compile_sql(spec, tables=..., check="ast", dialect="bigquery")` écrit un SQL BigQuery vérifié sur l'arbre syntaxique ; aucune classe ne l'exécute. Le guide « Measures and SQL » dit que les vues sur entrepôt sont « planned ».
- BigQuery est joignable **indirectement** : MetricFlow ou le dbt Semantic Layer sur BigQuery, derrière un hôte Python.
- Une page MkDocs accepte les balises **sans plugin** ([référence MkDocs](../reference/frameworks.md#mkdocs)) : ce site en est la preuve.

### Les options

| Option | Valeur pour BI Components | Coût | Cohérence avec le positionnement | Verdict **(avis)** |
|---|---|---|---|---|
| **A · Une BigFunction qui renvoie un tableau de bord** (balises + chiffres figés dans des entrées `data-bi-state`, depuis une requête ou une table) | Faible : la console n'affiche pas le HTML, comme pour `chart` aujourd'hui ; il faut copier la chaîne dans un fichier. Lecture d'une entrée d'état dans une page simple : prévue par `state_results.js`, **non vérifiée** hors de `show_dashboard` | S à M, puis une maintenance dans un deuxième dépôt | Moyenne : « BigQuery écrit le tableau de bord » est joli, mais le tableau de bord est **figé**, sans moteur qui réponde, et la promesse de BI Components est le contraire | **Non** |
| **B · Un moteur BigQuery pour BI Components** (une classe du serveur d'exemple, puis du paquet : `compile_sql(dialect="bigquery")`, le client BigQuery, un plafond d'octets facturés par requête, une estimation à blanc, les droits par filtres) | **Forte** : le premier entrepôt direct, qui rend « any engine » vrai pour le cas le plus courant ; c'est le jalon 1 du 10 décembre (« BigQuery ou Postgres ») ; le public de BigFunctions est exactement celui-là | M (deux à trois jours d'agent, plus un jeu de données de démonstration sur un dataset public de BigQuery) | Forte | **Oui, comme moteur du jalon 1** |
| **C · Une page « BigFunctions en chiffres » dans la documentation de BigFunctions** (le catalogue tiré des YAML : catégorie, type, auteur ; un CSV écrit au build ; balises et `<source-table>`), avec « made with BI Components » | Moyenne : un deuxième site public qui utilise les balises, lu par des équipes BigQuery ; un lien vers BI Components là où le public existe déjà | S (une journée) | Bonne pour « dashboards as code » ; faible pour « any engine » (un fichier) | **Oui, petite expérience d'abord** |
| **C bis · Ajouter l'usage des fonctions** (appels par fonction et par mois) | Plus forte que C (preuve sociale pour BigFunctions) | S à M : un export planifié d'agrégats vers un fichier public avec CORS | Bonne | **Seulement si le mainteneur accepte de publier ces agrégats** : données privées du projet `bigfunctions` |
| **D · Remplacer le HTML des procédures `explore_*` par des balises** | Faible, même limite que A | M | Moyenne | **Non** |
| **E · BigFunctions comme moteur** | Aucune : une BigFunction est une fonction dans BigQuery ; le moteur est BigQuery | — | — | **Non** (c'est B) |

### Recommandation

**Petite expérience d'abord, puis le moteur si le jalon 1 se fait sur BigQuery.**

1. **Le plus petit pas utile (une journée)** : la page C dans la documentation de BigFunctions, sur le catalogue seulement (pas de données privées), avec un lien vers BI Components. Mesure à quatre semaines : visites venues de `unytics.io/bigfunctions` sur le site de BI Components (Plausible), questions ou étoiles nouvelles.
2. **Ensuite, si le terrain du jalon 1 est BigQuery** (question ouverte du 10 décembre) : le moteur B, montré sur un dataset public de BigQuery et annoncé là où sont les utilisateurs de BigFunctions. C'est là qu'est la vraie valeur ; la page C n'en est que l'amorce.
3. **Ne pas faire** A ni D : ce serait un tableau de bord figé de plus, dans un deuxième produit, à un endroit où personne ne le voit.

---

## 6. Risques

| Risque | Probabilité **(avis)** | Ce qui le réduit |
|---|---|---|
| **La grammaire n'apporte pas assez** face à un artefact écrit librement sur un connecteur | moyenne | La mesure du §7, maintenant. Si les balises ne gagnent pas nettement, réduire la grammaire et garder le serveur et la portabilité comme produit |
| **Absorption par les assistants** (Claude Data, artefacts sur connecteur) | élevée pour qui vit dans un seul assistant | Ce qu'aucun assistant ne fera : le même tableau de bord dans plusieurs clients et dans l'application, gardé chez l'entreprise, promu par une revue chez elle |
| **Dispersion** : trois dépôts (BI Components, Open Data Analytics, unytics/terraform), deux serveurs, deux agents planifiés, un blog, et l'option BigFunctions | élevée | Le gel du §8 ; un seul serveur ; une seule mesure de succès par chantier |
| **« Any engine » contredit** par le premier lecteur sur BigQuery ou Snowflake | moyenne | Le moteur BigQuery (§5, B) |
| **« Any client » contredit** par le premier essai dans ChatGPT | moyenne (non testé) | Tester avant d'en parler ; écrire ce qui ne marche pas |
| **Dépendance aux plateformes** (`window.claude.use`, plafonds de résultats, CDN imposés aux artefacts) | certaine | Inchangée depuis le 10 décembre : la valeur doit rester dans le HTML portable et le serveur |
| **Une erreur publique** d'un agent qui fusionne seul | faible à moyenne | §4 : sujets sensibles réservés au mainteneur |
| **Un seul utilisateur** en production | certaine aujourd'hui | Le billet, la galerie et BigFunctions sont des canaux ; le deuxième utilisateur reste la seule preuve qui manque vraiment |
| **Un seul mainteneur** avec des agents | certaine | Le code avance vite ; l'exploitation (Firestore, Turnstile, Terraform, revue) s'accumule. Chaque nouveau service doit se justifier |

---

## 7. Priorités pour les 4 à 6 prochaines semaines (jusqu'au 23 janvier 2027)

Dans l'ordre. Chaque ligne est petite et a un « fait quand ».

| # | Tâche | Taille | Fait quand |
|---|---|---|---|
| 1 | **ChatGPT sur le connecteur d'Open Data Analytics** : question, visuel, artefact (s'il en a un), `save_artifact` | S, mainteneur et agent | La référence du serveur MCP dit « testé le … dans ChatGPT » avec ce qui marche et ce qui ne marche pas |
| 2 | **La mesure qui décide**, en petit : dix questions sur le catalogue d'Open Data Analytics, Claude, balises contre artefact libre (Chart.js + `query`), sur le même connecteur. Justesse des chiffres, validité au premier essai, poids du prompt, page ouvrable hors de Claude | M | Un tableau daté dans le guide des évaluations, avec la décision (garder, réduire) |
| 3 | **Aligner les surfaces** sur la formule : README, accueil, `site_description`, `package.json` ; la description du dépôt GitHub à la main | S | Plus aucune surface ne dit « AI-generated dashboards, safe to embed » ni « Dashboards on your metrics engine » en tête |
| 4 | **Des mesures du catalogue dans Open Data Analytics** : deux sources avec un fichier de mesures déclaré dans `sources/<id>.yaml`, ajouté par le build et `save_artifact` ; une page de la galerie qui montre une mesure et une vue exploratoire côte à côte | S à M | Le badge « Exploratory » et une mesure garantie se voient dans une page publique ; le billet peut retirer sa première réserve |
| 5 | **Publier le billet** (PR #15) une fois la ligne 4 faite, ou tout de suite s'il doit sortir avant les fêtes (ses réserves sont honnêtes) | S, mainteneur | Le billet est en ligne, avec le lien vers la galerie et vers BI Components |
| 6 | **Un seul serveur, première étape** : `ArtifactStore` (interface et stockage en mémoire, la version Firestore en option) et les garde-fous d'URL et de DuckDB remontés dans le paquet Python ; Open Data Analytics les importe | M | Open Data Analytics perd ces fichiers et passe ses tests ; le serveur d'exemple garde ses artefacts au redémarrage s'il est configuré pour |
| 7 | **La page « BigFunctions en chiffres »** (§5, C) | S | En ligne dans la documentation de BigFunctions ; mesure des visites à quatre semaines |
| 8 | **Inscrire le connecteur d'Open Data Analytics dans l'annuaire de Claude** (et de ChatGPT après la ligne 1) | S, mainteneur | Soumis ; la réponse de la revue est notée |

**Ensuite** (février) : OAuth dans le serveur, le moteur BigQuery si le jalon 1 se fait sur BigQuery, le premier tableau de bord ouvert à la fois dans Claude et dans l'application du premier client. Les trois jalons du 10 mars 2027 restent ceux de l'[analyse du 10 décembre](analyse-strategique.md#trois-jalons-au-10-mars-2027) ; le jalon 3 (la vitrine open data) est presque atteint, il ne lui manque que l'annuaire.

**À mesurer fin janvier**, décidé maintenant : visites de la galerie et du site (Plausible), sources des visites de BI Components (galerie, billet, BigFunctions), propositions venues du connecteur, coût mensuel d'Open Data Analytics.

---

## 8. Ce qu'il faut arrêter

- **Agrandir Open Data Analytics** : plus de fonctions communautaires, de SEO, de réglages de cache ou de site. Les trois ajouts du §4 seulement.
- **Refaire la documentation** : les guides sont passés sous les budgets ; désormais des corrections, pas de nouvelle passe de structure.
- **Rouvrir le positionnement** : la formule est tranchée ; on l'écrit partout (ligne 3), on n'en cherche pas une autre.
- **Laisser diverger deux serveurs MCP** : toute nouvelle pièce de serveur s'écrit dans le paquet, pas dans un dépôt d'exemple.
- **Polir l'infrastructure** au-delà de la sécurité (Worker, cache, Terraform) : ce qui marche reste tel quel.
- **Une BigFunction qui renvoie un tableau de bord**, ou réécrire les procédures `explore_*` avec des balises.
- **Toujours valable du 10 décembre** : pas d'offre commerciale, pas d'hébergement d'artefacts pour des tiers, pas de standard ni de catalogue pour d'autres, pas de nouvelle couche sémantique, pas de nouveaux composants ni intégrations sans demande nommée.

---

## Questions pour le mainteneur

1. **Le terrain du jalon 1** : BigQuery (le public de BigFunctions, le moteur B du §5) ou le moteur du premier client ? La réponse décide de la ligne « ensuite ».
2. **L'usage de BigFunctions** : peut-on publier des agrégats d'appels par fonction (§5, C bis) ?
3. **La revue automatique** : faut-il réserver au mainteneur les sujets politiques, comme l'analyse hebdomadaire le fait déjà pour elle-même ?
4. **Le billet** : le publier tout de suite, ou après les mesures du catalogue ?

## Sources

Lues le 12 décembre 2026.

- bi-components à `cbfe897c` : `CHANGELOG.md` (1.12.0 à 1.14.1 et Unreleased), `README.md`, `docs/index.md`, `docs/compare/index.md`, `docs/compare/assistants.md`, `docs/reference/mcp-server.md`, `docs/reference/python.md`, `docs/guides/measures-and-sql.md`, `docs/examples/server/` (`stores.py`, `identity.py`, `engines/`), `src/state_results.js`, `scripts/sizes.json`, `package.json`, `mkdocs.yml` ; `git log` depuis #156.
- open-data-analytics à `9a70ecf` : `README.md`, `scripts/validate.py`, `scripts/catalog.py`, `sources/`, `data/`, `artifacts/`, `mcp/oda_mcp/`, `.claude/skills/review-dashboard-prs/` et `weekly-analysis/` ; PR par l'API REST de GitHub ; `https://opendata.unytics.io/api/counts`.
- bigfunctions à `de6252e` (lecture Git ; API REST refusée) : `README.md`, `config.bigfunctions.yaml`, `bigfunctions/explore/`, `bigfunctions/transform/transform_string/render_template.yaml`, `docs/mosaic_example.md`, `mkdocs.yml`.
- unytics/unytics.github.io, PR #15 : `src/blog/fr/govern-the-reference-not-the-exploration.md`.
- API publiques de GitHub (étoiles d'open-data-analytics et de bi-components), de npm (téléchargements du 11 novembre au 10 décembre) et de pypistats (sept derniers jours).
