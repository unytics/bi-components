---
title: Stratégie (9 décembre 2026, après 1.11.0)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : le projet aujourd'hui, le marché, trois paris

*9 décembre 2026, 1.11.0. Document interne, franc par choix. Il décrit le projet tel qu'il est aujourd'hui, le marché tel qu'il est ce mois-ci, et trois paris pour les trois prochains mois. Il débouche sur la [feuille de route](index.md). Le marché s'appuie sur une note d'état de l'art du 9 décembre 2026 sur les assistants et agents qui affichent des graphiques ; ce qu'elle n'a pas pu vérifier est marqué comme tel.*

---

## Décision du 11 décembre 2026 : « Dashboards as code. Any client writes them, any engine answers them. »

Le mainteneur a tranché la question de positionnement de la revue des comparaisons. Elle remplace « le Claude Data de votre application » (§0 et §2), qui reste ci-dessous pour l'historique.

- **Formule : « Dashboards as code. Any client writes them, any engine answers them. »** Deuxième ligne : « The dashboard language between your AI and your data: write a dashboard once, in a conversation, in your code or from your app, and open it anywhere, on the engine you have. » Message de référence : l'index de [Compare](../compare/index.md).
- **Les tableaux de bord sont du code : quelques balises HTML que n'importe quel client écrit.** Claude ou ChatGPT dans une conversation, un développeur dans son code, l'application elle-même. Comme SQL : n'importe quel outil l'écrit, n'importe quelle base y répond.
- **N'importe quel moteur répond** : Supabase, Cube, dbt Semantic Layer ou MetricFlow derrière un hôte Python, DuckDB dans le navigateur ; avec les définitions de l'entreprise et les droits de la personne qui regarde.
- **MCP n'est que la porte des assistants vers le moteur.** Les applications passent par une API HTTP ou un moteur dans le navigateur.
- **Un tableau de bord construit dans une conversation est gardé** (`save_artifact`), et le même s'ouvre dans l'application. C'est le fait concret ; on ne dit plus « ni Claude, ni ChatGPT, ni une application seule ne le permettent », trop vague.
- **Pourquoi deux formules ont été abandonnées le même jour.** « MCP first » trompait : l'application du mainteneur n'utilise pas de client MCP, elle appelle une API HTTP (FastAPI), et c'est un choix. « One backend for every client », qui l'a remplacée quelques heures, n'était pas plus clair : il y a beaucoup de backends (Supabase, Cube, un hôte FastAPI sur MetricFlow, le dbt Semantic Layer ou Cube, DuckDB-WASM dans le navigateur), et ce qui est commun à tous, ce sont les balises, pas le backend. La section de [AI in the conversation](../compare/assistants.md#any-client-any-engine) s'appelle « Any client, any engine » ; les anciennes ancres `#mcp-first` et `#one-backend-every-client` y mènent encore.
- **Preuve publique : [Open Data Analytics](https://opendata.unytics.io)** (connecteur, galerie, votes, PR relues automatiquement), citable dans les comparaisons. Le 11 décembre 2026, le connecteur a été testé dans Claude (claude.ai) : requêtes, artefact BI Components vivant, `save_artifact`, PR #23 d'open-data-analytics fusionnée. **ChatGPT n'est pas encore testé** : le dire partout, en note, jamais dans une phrase de tête.
- **Où c'est écrit** : l'index de Compare et la page [AI in the conversation](../compare/assistants.md) (refaite à la même adresse), puis Building it yourself (l'artefact libre sur un connecteur) et les autres comparaisons. À reprendre ensuite, sur demande, dans l'accueil et Get started.
- **Ce que ça change pour la niche (§2)** : les lecteurs sans compte dans l'application restent un cas servi, mais ce n'est plus le message de tête ; le message de tête est le langage commun des tableaux de bord et leur propriété.

---

## 0. En une page

- **Le produit tient debout.** Des tableaux de bord dans vos applications, écrits par un modèle sous forme de balises, répondus par votre moteur de métriques, avec un contrat testé et la sécurité côté serveur. Un utilisateur en production, un grand réseau de distribution.
- **Le projet vient de démarrer.** Sa forme actuelle a une semaine : il n'a pas encore d'utilisateur en dehors du premier. C'est le point de départ, pas un constat d'échec.
- **Le marché a bougé vite.** Claude Data (GA le 10 novembre 2026) produit des tableaux de bord dont chaque graphique porte sa requête, rejouée sur l'entrepôt ou un connecteur MCP, avec des requêtes certifiées. ChatGPT, Looker, Snowflake, Databricks et Microsoft font l'équivalent chez eux. Afficher un graphique dans un assistant est devenu une commodité (MCP Apps).
- **La niche qui reste est mince, et elle s'amincit** : des tableaux de bord **dans votre application**, pour **beaucoup de lecteurs sans compte**, avec **les droits portés par la session de votre application**, sur **n'importe quel moteur**, en open source et avec un modèle éventuellement auto-hébergé. Le premier concurrent est le développement maison.
- **Positionnement proposé** : « le Claude Data de votre application ». Des tableaux de bord vivants, écrits par votre modèle, servis par votre moteur, à vos lecteurs sans compte.
- **Deux issues possibles**, et la stratégie sert à choisir entre elles : trouver des utilisateurs (un deuxième, qui ressemble au premier), ou garder BI Components comme un projet open source interne.
- **Trois paris jusqu'au 9 mars 2027**, chacun avec le signal qui le réfute : (1) le modèle lit les chiffres, puis les dessine, en sachant ce qui est standard et ce qui est à nous ; (2) de vraies questions et de vrais modèles, mesurés aussi contre Claude Data ; (3) un deuxième utilisateur.

---

## 1. Le projet aujourd'hui (1.11.0)

### Ce qu'il fait

Une page de votre application contient des balises (`<score-card>`, `<line-chart>`, `<source-…>`…). Un modèle peut les écrire. Chaque balise envoie une requête du contrat (mesures et dimensions nommées, ou une vue) à **votre** moteur, qui répond avec les droits de la personne qui regarde. Ce qu'écrit le modèle s'affiche dans un frame sans réseau ; le Host fait les requêtes. Sources prêtes : moteur maison par le contrat, Cube, MetricFlow, dbt Semantic Layer, Supabase, DuckDB pour les vues. Canaux : JavaScript, Python (FastAPI, Streamlit), un serveur MCP (MCP Apps), Open WebUI, Docusaurus, plusieurs frameworks.

| | 9 décembre 2026, 1.11.0 |
|---|---|
| Poids | `bi-components.js` 107 kB compressés ; `echarts.js` 369 kB en plus dès qu'un graphique s'affiche ; le Host 56 kB |
| Code | environ 20 600 lignes dans `src/`, 7 500 lignes de Python |
| Tests | 1 235 tests unitaires JavaScript, environ 260 tests Python, 73 scénarios de navigateur × 3 navigateurs |
| Exemples | 19, chacun copiable seul, sources statique et bac à sable testées en CI |
| Site | 21 guides (56 600 mots), 7 comparaisons |
| En ligne | playground, Streamlit, Cube, chat AI SDK, serveur MCP ; une démo Supabase sur un vrai projet, vérifiée chaque semaine |
| Utilisateurs | un en production (le premier client) ; 13 étoiles |

### Ce qui est solide

1. **Le contrat est un fichier, et il est testé** : schémas de requêtes et de réponses, `capabilities`, `npx bi-components test-engine`. C'est ce qui rend crédible « votre moteur ».
2. **La sécurité est au bon endroit et dite honnêtement** : le moteur est la frontière, le frame n'a pas de réseau (`connect-src 'none'`), aucun jeton n'y entre. Les vues écrites par le modèle sont vérifiées sur l'arbre syntaxique, signées, relues à chaque requête, marquées `meta.certified: false`.
3. **Une couche moteur commune** : Cube, MetricFlow et le dbt Semantic Layer partagent comparaisons, histogrammes, tri et `meta`, en JavaScript et en Python, sur des fixtures communes.
4. **Des défauts trouvés en usage réel ont chacun un test** (la boucle de rendu, Babel en mode *loose*, venus de Docusaurus).
5. **Des exemples cohérents** : une version en ligne, deux sources copiables, toutes lancées en CI.

### Ce qui est fragile, pour quelqu'un qui l'adopte

1. **Une seule preuve, et elle n'est pas publique.** Pas d'étude de cas.
2. **La promesse centrale n'est pas mesurée.** « Un modèle écrit bien ces balises » : les 50 cas publics sont générés, leurs réponses de référence aussi. Aucun score d'un vrai modèle sur une vraie question.
3. **Le modèle ne voit jamais les chiffres.** Il écrit des balises, le moteur y répond dans la page ; le modèle ne peut ni lire, ni commenter ce que montre son tableau de bord. C'est aujourd'hui standard chez les assistants (§2) ; c'est le pari 1.
4. **Des intégrations vérifiées seulement contre des simulations** : dbt Cloud, MCP Apps dans un vrai client (Claude ou ChatGPT), Open WebUI avec un vrai modèle. Face à Metabase ou Hex, qui affichent leurs graphiques dans Claude en production, c'est un déficit de crédibilité.
5. **Le poids** : 107 kB pour le cœur, 369 kB d'ECharts dès un graphique, sur des réseaux de magasins.
6. **Des guides longs** : 56 600 mots ; le chemin le plus court vers un premier tableau de bord n'est pas évident.
7. **Le contrat peut encore changer** : le pari 1 le touche. Pas d'engagement de stabilité avant 2.0.0.

Ce qui manque ne s'écrit pas en code : un deuxième utilisateur, des mesures sur de vraies questions avec de vrais modèles, des vérifications sur de vrais comptes.

---

## 2. Le marché, en décembre 2026

### Ce qui existe

| Acteur | Ce qu'il fait | Ce que ça retire à BI Components |
|---|---|---|
| **Claude Data** (bêta en octobre, GA le 10 novembre 2026) | Des artefacts dont chaque graphique porte sa requête, visible, rejouée à l'ouverture sur Redshift, BigQuery, ClickHouse, Databricks, Snowflake ou tout connecteur MCP, avec cache et cadence. **Requêtes certifiées** (bêta) : un appel exact, des paramètres `{{nom}}` bornés par JSON Schema, des *hints*, un badge, versionnées dans un plugin ; elles peuvent reprendre des définitions dbt, Looker ou Cube. Chaque lecteur passe par **son propre connecteur** ; le **partage en direct** (bêta) s'exécute avec les droits du partageur, **dans l'organisation seulement** ; hors organisation, les parties qui dépendent d'un connecteur ne marchent pas | « Un modèle lit les chiffres et écrit un tableau de bord vivant sur vos données » : c'est sa définition. Le pari 1, étapes 1 à 4, décrit presque point par point son architecture |
| **ChatGPT Work, Data agent** (10 septembre 2026) | Tableaux de bord interactifs sur Snowflake, Databricks, BigQuery, Redshift, ClickHouse, MongoDB, avec les droits du compte connecté ; publiés par OpenAI Sites, où les données sont copiées (instantané). Pas de certification décrite. Ce que voit le lecteur d'un tableau de bord partagé non publié, et avec quels droits : **non vérifié** | Même chose, pour les organisations sur ChatGPT |
| **Looker, BigQuery** | Conversational Analytics (graphiques en Vega-Lite), **intégrable dans votre application** (Looker, GA), serveur MCP géré (preview) | « Dans votre app », mais dans l'écosystème Looker, avec un utilisateur Looker par lecteur |
| **Snowflake** | Snowflake CoWork (ex-Snowflake Intelligence) sur vues sémantiques, graphiques Vega-Lite, API Cortex Agents pour votre application | Une entreprise entièrement sur Snowflake n'a pas de raison d'adopter une bibliothèque tierce |
| **Databricks** | Genie Agents, tableaux de bord AI/BI écrits par Genie Code, Genie One MCP App (bêta). **Tableaux de bord pour lecteurs externes sans compte Databricks** (service principal, jeton par lecteur, filtre `external_value`) ; statut Public Preview ou GA **à confirmer** | Attaque directement « beaucoup de lecteurs sans compte », pour qui a tout sur Databricks |
| **Microsoft** | Copilot dans Power BI, réponses Power BI dans Microsoft 365 Copilot Chat (GA), Fabric data agents par MCP, avec RLS et CLS de l'utilisateur | Même chose dans l'écosystème Microsoft, avec des licences |
| **Couches sémantiques et BI** | Cube, dbt (MCP dans Claude et ChatGPT), Metabase, Hex, Evidence, Sisense… livrent leurs graphiques dans Claude et ChatGPT par MCP Apps ; Cube, Metabase (JWT par utilisateur), Lightdash, Rill s'intègrent dans votre application | `<source-cube>` concurrence l'offre de Cube Cloud ; reste utile sur Cube open source |
| **MCP Apps** | Extension officielle de MCP, stable depuis le 26 janvier 2026, dans Claude, ChatGPT, VS Code, Goose | Afficher un graphique dans un assistant est une commodité |
| **A2UI 1.0** (Google, 11 novembre 2026) | Une surface JSON de composants, qui tourne dans MCP Apps ; liaison de données côté serveur annoncée (**détail non relu dans la spécification**) ; pas de catalogue de graphiques standard | Le catalogue de composants de données reste un rôle possible, sans valeur tant que personne ne l'utilise |
| **Open Semantic Interchange** (Apache Ossie, incubation) | Un format commun des définitions ; MetricFlow sous Apache 2.0 en implémentation de référence | À terme, « brancher votre moteur » peut devenir standard. À surveiller |
| **Le développement maison** | Un agent de code assemble AI SDK, Vega-Lite et l'API du moteur en quelques jours | **Le premier concurrent**, et il progresse chaque mois |

Deux questions résument le marché : **où vit la vérité des chiffres** (dans le message, dans une requête stockée, dans un moteur interrogé à chaque affichage) et **à quelle identité on répond** (le demandeur, le partageur, le lecteur avec son compte, un compte de service borné). Aucune plateforme ne sert des lecteurs **sans compte chez elle** avec **les droits de votre application** sans jeton signé ni compte de service.

**Vitesse** : pour les entreprises mono-plateforme, la fenêtre est fermée. Pour celles dont les lecteurs ont déjà Claude ou ChatGPT Enterprise, elle se ferme maintenant. Elle reste ouverte douze à dix-huit mois pour les réseaux dont les lecteurs n'ont aucun compte.

### La niche, et son épaisseur

Ce qu'aucun produit ci-dessus ne fait **ensemble** :

1. **dans votre application** (portail, appli métier, Streamlit, chat maison), pas dans l'assistant ;
2. **pour beaucoup de lecteurs sans compte** sur l'assistant, l'entrepôt ou un outil de BI, chacun limité à son périmètre (un magasin, une agence, une région) **par la session de votre application** ;
3. **sur n'importe quel moteur** : métriques maison, plusieurs moteurs (Snowflake et DuckDB, par exemple), calendrier métier, sans migrer sa sémantique chez une plateforme ;
4. **un tableau de bord écrit par un modèle non fiable**, exécuté dans un bac à sable sans réseau, validé avant affichage ;
5. **open source, sans coût par lecteur**, compatible avec un modèle auto-hébergé : les chiffres peuvent ne jamais quitter l'entreprise.

**Mince, et en train de s'amincir.** Les points 1 et 2 sont attaqués par Databricks, Looker, Cube, Metabase, Lightdash, Rill, chacun dans sa plateforme et souvent avec un prix par lecteur. Le point 3 est le plus solide, mais c'est aussi là que le développement maison est le plus fort. Le point 4 est devenu une bonne pratique (nao, Lightdash, OpenAI isolent aussi), pas un avantage. Le point 5 compte pour les secteurs régulés et les chats auto-hébergés ; le support de MCP Apps par Open WebUI **n'est pas vérifié**.

Le profil visé ressemble au premier client : réseaux de distribution, franchises, banques et assurances avec agences, santé avec établissements, logistique avec sites. **Ce n'est pas « les équipes data » en général.** Le site doit parler d'abord des lecteurs sans compte.

### Ce que ça change

- **Positionnement** : non plus « des tableaux de bord écrits par un LLM » (commodité), mais **« le Claude Data de votre application »**.
- **Copier ce qui est éprouvé plutôt que le réinventer** : aligner les requêtes nommées (le mode `named` du contrat, la signature des vues) sur le format des requêtes certifiées de Claude Data.
- **Défendre ce qui est à nous** : l'identité du lecteur portée par votre application, ni son propre connecteur, ni le partageur, ni un compte de service. C'est le seul point où BI Components fait mieux que le partage en direct de Claude.
- **Se mesurer** : contre Claude Data branché sur dbt ou Cube (pari 2), pas seulement contre soi-même.

---

## 3. Les utilisateurs : le point de départ

Le projet vient de démarrer et n'a pas encore d'utilisateur en dehors du premier client. Les téléchargements npm et PyPI ne mesurent pas encore l'usage. Les deux axes de la stratégie en découlent :

- **trouver des utilisateurs** : un deuxième, qui ressemble au premier (pari 3) ;
- **ou décider de garder BI Components comme un projet open source interne** : utile au premier client, publié, maintenu à son rythme.

**Ce qui ferait venir un deuxième utilisateur**, par ordre d'efficacité probable :

1. **Le réseau du mainteneur**, comme pour le premier. Une démonstration de trente minutes sur le moteur du prospect, pas un lien vers le site.
2. **Une étude de cas anonymisée** du premier client : l'architecture, le nombre de lecteurs, ce qu'un moteur maison apporte, ce que coûterait l'équivalent en licences.
3. **« Votre moteur en une journée »**, mesuré : une personne hors du projet suit un seul guide et chronomètre.
4. **La démo Supabase et Docusaurus comme canaux d'acquisition** : mesurer s'ils font venir quelqu'un (Plausible, référents GitHub) d'ici fin janvier.

Ce qui n'en fera pas venir : un nouvel exemple, une nouvelle intégration, une nouvelle page de comparaison.

---

## 4. Trois paris pour trois mois (jusqu'au 9 mars 2027)

### Pari 1 : le modèle lit les chiffres, puis les dessine

**Cadrage** : [le modèle lit les chiffres](done/model-reads-data.md) (archivé le 10 décembre 2026 ; voir le guide [Conversations and artifacts](../guides/claude-chatgpt.md)) (le modèle en bref, les règles, le plan en PR, les décisions ouvertes) ; le [prototype en ligne](https://unytics.io/bi-components/examples/conversation-artifacts/) fait foi sur l'architecture. Le Host, une iframe pour le fil, qui garde ses chiffres dans son état et se relit sans requête, et une iframe de panneau pour l'artefact, créé sur demande seulement, sans état, qui rejoue avec les droits de qui regarde. Les « deux façons de rejouer » du point 4 ci-dessous sont remplacées par ce partage : figé dans le fil, vivant dans l'artefact.

**Le constat, du mainteneur.** Le modèle ne voit jamais les données. Il ne peut ni les interpréter, ni dire « le magasin perd 8 % sur la famille X, surtout le samedi », ni choisir le bon graphique après avoir vu la forme des chiffres. Sans lecture, BI Components affiche ; il n'analyse pas.

**La direction, en clair** :

1. **Le modèle demande** au moteur par un outil (`query_data`, par exemple), avec une requête du contrat (mesures nommées, ou une vue). Le serveur l'exécute **avec les droits de la personne qui converse**, par le même chemin que les requêtes des balises, jamais avec un compte de service.
2. **Le modèle reçoit** un résultat borné (quelques centaines de lignes au plus, ou un résumé), avec `meta` (dont `certified` et `computed_at`) et un **identifiant** signé par le serveur.
3. **Le modèle raisonne**, puis **écrit un tableau de bord** dont les balises renvoient à la requête par son identifiant, et un texte qui commente les chiffres qu'il a vus.
4. **Deux façons de rejouer**, au choix du Host : **vivant** (la requête relancée avec les droits de la personne qui regarde, les filtres de la page s'appliquent) ou **figé** (le résultat enregistré, daté, avec un bouton « actualiser »).

**Ce qui est standard, et ce qui est à nous.** Les étapes 1 à 4 sont ce que font déjà Claude Data (requête par graphique, *data stories*, cache), nao (`query_f0ac20cd`) et le Data agent de ChatGPT. Les faire évite d'être en retard ; elles ne différencient plus. Ce qui est à nous :

- **les droits portés par la session de votre application**, pour des lecteurs sans compte : la requête vivante tourne avec le périmètre du lecteur que l'application connaît, pas avec le compte du partageur ;
- **n'importe quel moteur**, par le contrat, sans connecteur propre à un entrepôt ;
- **le bac à sable** : le frame reçoit des résultats, jamais un accès ;
- **un modèle auto-hébergé possible** (Open WebUI), pour que les chiffres lus ne quittent pas l'entreprise.

D'où une règle : **copier le format** des requêtes certifiées de Claude Data (appel exact, paramètres `{{nom}}` bornés par JSON Schema, *hints*, badge, versionnage) pour les requêtes nommées et leur signature, plutôt que d'en inventer un.

**Ce qui existe déjà** : le mode `named` du contrat (déjà accepté par les moteurs Python), la signature HMAC et la relecture des vues (`ViewRegistry`), `meta.certified` et le badge « Exploratory », le serveur MCP (`show_dashboard`, `run_queries`), la boucle `Conversation` (JavaScript et Python), et l'analyse des [dashboards figés](frozen-dashboards.md) : sa clé canonique et son connecteur de rejeu sont la moitié « stockage et rejeu » de ce pari, qu'il remplace comme priorité. La commande `freeze` pour la documentation reste « plus tard ».

**Les questions à trancher** (premier item de la feuille de route) :

- **Qui stocke la requête et le résultat, et combien de temps.** Proposition : le serveur du Host (mémoire, puis une table), clé = hash canonique de la requête + périmètre de droits ; 24 h pour une conversation, plus pour un résultat figé gardé dans un tableau de bord.
- **La signature.** Un identifiant signé, lié au périmètre de droits qui l'a produit. Un résultat figé ne s'affiche qu'à une personne du même périmètre ; une autre déclenche une exécution vivante avec ses propres droits.
- **Ce que voit le modèle.** Des plafonds stricts (lignes, octets, appels par tour), des agrégats par défaut, jamais de lignes de détail sans opt-in du moteur.
- **La forme des requêtes nommées**, alignée sur les requêtes certifiées de Claude Data.
- **La grammaire.** Un seul attribut, ou rien (une requête `named` dont le nom est l'identifiant). À décider avec un cas d'évaluation (§5).

**Les risques** :

- **Les données partent chez le fournisseur du modèle.** BI Components ne pourra plus dire « aucune donnée ne passe par le modèle ». Il faut un opt-in du moteur (`capabilities`), le dire dans le guide de sécurité, et le proposer d'abord avec un modèle auto-hébergé ou dans le périmètre contractuel du client.
- **La sécurité par ligne doit s'appliquer aux requêtes du modèle**, pas seulement aux balises. Sinon le modèle devient une porte dérobée.
- **Coût et latence.** Une réponse qui prend 20 secondes perd l'usage en magasin.
- **Cohérence.** Le texte commente des chiffres ; la balise vivante en montre d'autres le lendemain. D'où le figé par défaut pour un commentaire, avec sa date.

**Le signal qui le réfute** : au 15 février 2027, chez le premier client, les personnes qui veulent lire leurs chiffres en conversation ont toutes un compte Claude ou ChatGPT, et Claude Data branché sur son moteur (ou sur un dbt/Cube équivalent) leur répond aussi bien (pari 2) ; **ou** le premier client refuse que des lignes partent vers le modèle, même agrégées, et aucun modèle auto-hébergé ne suffit ; **ou** le temps de réponse médian dépasse 15 secondes. Dans ces cas, on garde la lecture pour des résumés côté serveur, et BI Components reste la couche d'affichage pour les lecteurs sans compte.

**Date** : une première version chez le premier client avant le 31 janvier 2027 ; décision le 15 février 2027.

### Pari 2 : de vraies questions et de vrais modèles confirment la grammaire

**Le pari** : sur de vraies questions anonymisées du premier client, deux ou trois modèles actuels écrivent un tableau de bord valide et juste du premier coup dans au moins 80 % des cas, avec au plus une correction pour le reste. C'est la promesse « faite pour les LLM », jamais mesurée.

**Une référence externe** : les mêmes questions, posées à Claude Data branché sur le moteur du premier client (s'il est exposé par MCP) ou sur un dbt ou un Cube équivalent. C'est la comparaison qui compte, pas BI Components contre lui-même.

**Le signal qui le réfute** : moins de 70 % de tableaux de bord valides et justes, ou plus d'une question sur cinq que la grammaire ne peut pas exprimer et qu'un modèle résout mieux en écrivant directement du code de graphique sur l'API du moteur. Alors l'atout est le contrat et le moteur, pas la grammaire : il faut la réduire. **Et** si Claude Data fait aussi bien pour les utilisateurs qui ont un compte, la niche se réduit exactement aux lecteurs sans compte : le site ne parle plus que d'eux.

**Date** : scores publiés dans le guide des évaluations le 15 janvier 2027.

### Pari 3 : un deuxième utilisateur, qui ressemble au premier

**Le pari** : la niche (§2) existe hors du premier client. Une équipe d'une organisation à réseau (magasins, agences, sites), avec son moteur et des lecteurs sans compte, met BI Components en production, avec l'aide du mainteneur.

**Le signal qui le réfute** : au 9 mars 2027, malgré dix démonstrations à des organisations de ce profil, aucune ne lance un essai sur son moteur. Alors BI Components devient un projet open source interne, et c'est très bien ainsi : une version par trimestre, la surface réduite à ce que le premier client utilise, le site réduit à une page et au playground.

**Date** : dix démonstrations faites au 31 janvier 2027 ; un essai lancé au 9 mars 2027.

---

## 5. Le gel : ce qui est gelé, ce qui ne l'est pas

**Où il est écrit** : ici seulement, par décision du mainteneur. Pas dans `CONTRIBUTING.md`, pas de bandeau sur le site. Les agents qui travaillent sur ce dépôt lisent ce document ; c'est là que la règle s'applique.

**Ce que « gelé » veut dire** : la partie reste en ligne, testée à chaque PR, reçoit les corrections de bugs et les mises à jour qu'impose une dépendance. Elle ne reçoit **aucune fonction nouvelle** tant qu'un utilisateur ne la demande pas. Une demande nommée lève le gel pour ce qui est demandé, pas plus.

**Gelés** :

- **`<metrics-explorer>`** : pas de parité avec Rill (pivot par glisser-déposer, choix des mesures, sélection de période à la souris, seuils…). À sortir du cœur (chargement à la demande) quand le poids sera traité.
- **Les catalogues A2UI et json-render** : ils restent générés depuis le manifeste, donc à jour des balises, mais sans travail propre. On ne suit la migration vers A2UI 1.0 que si quelqu'un l'utilise.

**Pas gelés, et pourquoi** (voir les [décisions de la simplification](simplification.md#decisions-du-mainteneur-et-pourquoi)) :

- **`<source-supabase>`** : une démo en ligne vérifiée sur un vrai projet chaque semaine, et un canal d'acquisition. À mesurer (§3).
- **Open WebUI** : le premier client en a besoin (chat auto-hébergé, modèle au choix). C'est le terrain naturel du pari 1, puisque les données n'y quittent pas l'entreprise. À vérifier avec un vrai modèle.
- **Docusaurus** : un canal d'acquisition, sans lockfile pour en limiter le coût ; il a déjà révélé deux vrais défauts.
- **Svelte** : de plus en plus utilisé, et il montre que les balises marchent sans enveloppe.

Ils ne sont pas gelés, mais la règle générale s'applique à eux comme au reste : **pas de nouvelle fonction ni de nouvel exemple sans demande**. La différence avec le gel : ils peuvent évoluer avec leur écosystème sans qu'on le justifie.

**La grammaire** : pas de gel, une règle de pratique : une balise ou un attribut n'entre qu'avec un cas d'évaluation tiré d'une vraie question. Le pari 1 en sera le premier test.

---

## 6. Ce qu'on ne fait pas

- Pas d'outil de BI : pas d'éditeur, pas de sauvegarde de tableaux de bord par l'utilisateur, pas de planification, pas de comptes.
- Pas de service hébergé, pas de couche sémantique concurrente (le fichier de mesures et les tables `bi.*` de Supabase restent des moyens de démarrer).
- Pas de nouvelle intégration de framework, de chat, de site ou de base sans demande.
- Pas de nouveaux types de graphiques.
- Pas de 2.0.0 avant les paris 1 et 2 : le pari 1 peut changer le contrat.

---

## Sources

- Le dépôt, à 1.11.0 : `scripts/sizes.json`, `mkdocs.yml`, `docs/todo/simplification.md`, `docs/todo/frozen-dashboards.md`, `src/mcp_server.js`, `python/src/bi_components/views.py` et `conversation.py`, `npm test` (1 235 tests).
- La note d'état de l'art du 9 décembre 2026 sur les assistants et agents qui affichent des graphiques (sources consultées le 9 décembre 2026), dont :
    - Claude Data : [GA du 10 novembre 2026](https://claude.com/changelog/claude-data-generally-available), [Get started with Claude Data](https://support.claude.com/en/articles/17454700-get-started-with-claude-data), [guide d'administration des artefacts](https://support.claude.com/en/articles/16994751-artifacts-admin-guide-for-team-and-enterprise-plans) ;
    - ChatGPT : [Now everyone can put data to work](https://openai.com/index/put-data-to-work/), [le plugin Data](https://help.openai.com/en/articles/20001518-using-the-data-plugin-in-chatgpt-work-and-codex) ;
    - Looker : [Next '26](https://cloud.google.com/blog/products/business-intelligence/looker-updates-for-agentic-bi-at-next26), [Looker Embedded et Conversational Analytics](https://cloud.google.com/blog/products/business-intelligence/looker-embedded-adds-conversational-analytics) ;
    - Snowflake : [CoWork](https://docs.snowflake.com/user-guide/snowflake-cortex/snowflake-intelligence) ;
    - Databricks : [notes de version AI/BI 2026](https://docs.databricks.com/aws/en/ai-bi/release-notes/2026), [intégration pour utilisateurs externes](https://docs.databricks.com/aws/en/dashboards/share/embedding/external-embed) ;
    - Microsoft : [Fabric IQ dans Microsoft 365 Copilot Chat](https://learn.microsoft.com/en-us/fabric/iq/connectors/microsoft-365-copilot-overview) ;
    - Metabase : [MCP](https://www.metabase.com/docs/latest/ai/mcp) ; Hex : [connecteur Claude](https://hex.tech/blog/hex-connector-in-claude/) ; Cube : [intégration dans les applications](https://cube.dev/blog/announcing-embedded-agentic-analytics).
- MCP Apps : [annonce du 26 janvier 2026](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/).
- A2UI : [A2UI 1.0](https://developers.googleblog.com/en/a2ui-10-build-delightful-fast-reliable-agentic-experiences/) (11 novembre 2026).
- Open Semantic Interchange : [dbt Labs](https://www.getdbt.com/blog/the-osi-spec-updates), [Apache Ossie](https://ossie.apache.org/updates/).
- nao : la [comparaison avec les assistants](../compare/assistants.md#nao).
