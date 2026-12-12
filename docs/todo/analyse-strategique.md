---
title: Analyse stratégique (10 décembre 2026, après 1.12.0)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : où investir maintenant

*10 décembre 2026, après 1.12.0 et la fusion du playground et du serveur MCP en un seul serveur d'exemple. Document interne, franc par choix. Il sert à choisir l'orientation du projet. Il remplace l'[analyse de début décembre](done/analyse-strategique-2026-12.md) (archivée) et complète la [stratégie du 9 décembre](strategy.md), qui garde ses trois paris, son gel et la [feuille de route](index.md). Le marché vient de recherches faites le 10 décembre 2026 ; ce qui n'a pas pu être vérifié est marqué « non vérifié ».*

*Suite : l'[analyse du 12 décembre 2026](analyse-strategique-2026-12-12.md), après 1.14.1 et Open Data Analytics. Ce document reste tel quel, comme historique.*

**Échelle des notes**, partout dans ce document : **très bon**, **bon**, **moyen**, **mauvais**, **très mauvais**.

---

## 0. En une page

- **Ce qu'on vient de construire est la bonne base.** Le modèle lit les chiffres (`query_data`), répond dans la conversation avec des visuels figés, et un tableau de bord vivant devient un artefact qui interroge le serveur avec les droits de qui l'ouvre. Le même HTML marche dans Claude, dans une page de l'application (`save_artifact`) et dans une page simple. À notre connaissance, aucun projet ouvert n'a tout cela ensemble.
- **Mais « des tableaux de bord dans l'assistant » est devenu une commodité.** Claude Data (GA le 10 novembre 2026), les artefacts qui appellent directement un connecteur (MotherDuck le documente), les serveurs MCP de Snowflake, dbt, Cube, Rill, Lightdash, Metabase, Evidence, et WrenAI en open source couvrent déjà « poser une question, voir un graphique ». Un modèle sait aussi écrire un artefact en Chart.js qui appelle l'outil `query` d'un connecteur, sans aucune bibliothèque.
- **Ce qui reste à nous** : **un serveur MCP analytique que l'entreprise héberge**, sur **son** moteur, qui répond pareil dans **plusieurs clients** (Claude, ChatGPT, sa propre application), dont **les artefacts restent chez elle** (même HTML, rejouable hors de Claude), avec **des chiffres auxquels on peut se fier** (le texte ne contredit pas le visuel, l'heure et la requête de chaque chiffre). L'indépendance et la confiance ne sont pas des produits à part : c'est le message de la direction 1.
- **Le risque d'absorption par les assistants est élevé** pour qui vit dans un seul assistant. Chaque investissement doit servir ce qu'aucun assistant ne fera : plusieurs clients, l'application de l'entreprise, la propriété des artefacts et de la sémantique, plusieurs modèles, un moteur maison (§4).
- **Recommandation, dans l'ordre** :
    1. **Rendre la direction 1 déployable pour de vrai** : authentification (OAuth), stockage persistant, provenance et journal d'audit, un paquet installable sur deux moteurs réels, vérifié dans Claude et ChatGPT.
    2. **Le démonstrateur open data** (direction 5), petit et rapide : la vitrine la moins chère, qui exerce le même code, publiée dans les annuaires de Claude et de ChatGPT.
    3. **Une seule boucle de retour** (direction 2, en minimal) : un outil qui note les mesures manquantes ou incohérentes. Pas de plateforme de compétences.
    4. **Mesurer** que les balises font mieux qu'un artefact écrit à la main par le modèle sur le même serveur. C'est la question qui décide de tout le reste.
- **Ne pas faire maintenant** : une offre commerciale ou un hébergement d'artefacts (direction 4), une place de marché de compétences, de nouveaux composants ou intégrations.

---

## 1. Ce qui existe (1.12.0)

| Brique | État |
|---|---|
| Composants (`<score-card>`, graphiques, tableaux, pivots, filtres) | Web Components, ECharts, validateur JS et Python |
| Contrat du moteur | Mesures nommées ou vues SQL vérifiées ; `test-engine` ; sources Cube, MetricFlow, dbt Semantic Layer, Supabase, DuckDB, moteur maison |
| Conversation | `query_data` → extrait + `q_…` ; `show_dashboard` : chiffres figés, écrits par le serveur dans des blocs d'état, ni requête ni filtre |
| Artefacts | Balises de mesures nommées + une ligne de script ; dans Claude, `bi-components.js` trouve seul le connecteur qui a `run_queries` (`window.claude.use("mcp")`), droits de qui regarde |
| Hors de Claude | `save_artifact` : versions, page Host à `/artifacts/{id}`, HTML dans le frame isolé d'`embedDashboard`, requêtes par `/api/queries` (même fonction que `run_queries`) |
| Serveur d'exemple ([`docs/examples/server`](https://github.com/unytics/bi-components/tree/main/docs/examples/server)) | Une seule application FastAPI : le playground et son API, le serveur MCP (FastMCP), la page des artefacts sauvegardés ; une même fonction `answer_queries` pour `run_queries` et les API. Des pièces à remplacer, chacune une classe : moteur (`engines/` : DuckDB et fichier de mesures, MetricFlow, dbt Semantic Layer, Cube), stockages (`stores.py`, en mémoire), identité (`identity.py` : profils du playground, **pas d'authentification côté MCP**), agent (`agent.py`). Une instance au plus |
| Ce qui n'est pas prouvé | ChatGPT n'est pas encore testé ; la grammaire n'est pas mesurée sur de vraies questions. *Mise à jour du 11 décembre 2026 : testé dans Claude (claude.ai) avec le connecteur d'Open Data Analytics, artefact vivant puis `save_artifact` (PR #23 d'open-data-analytics, fusionnée) ; voir le [guide](../reference/mcp-server.md#what-was-tested).* |

---

## 2. Forces et faiblesses, notées

| Sujet | Note | Pourquoi |
|---|---|---|
| Un seul HTML partout (frame, artefact Claude, page sauvegardée, page simple) | **très bon** | Rare, et c'est la base concrète de « pas de verrou » : l'artefact sort de Claude sans réécriture |
| Figé dans le fil, vivant dans l'artefact | **très bon** | Règle simple et juste : le texte commente les chiffres que le visuel montre ; le vivant rejoue avec les droits de qui regarde |
| Sécurité (frame sans réseau, serveur garde, SQL revérifié à chaque exécution) | **bon** | Au bon endroit et écrite honnêtement. Reste à ajouter : limites de coût par requête |
| Contrat du moteur, plusieurs couches sémantiques | **bon** | Vrai atout multi-moteur ; manque encore les entrepôts directs (BigQuery, Snowflake) en vues SQL vérifiées, au-delà de DuckDB |
| Grammaire faite pour un modèle | **moyen** | Courte, validée, corrigeable ; mais jamais mesurée contre l'alternative « le modèle écrit du Chart.js » |
| Serveur MCP réutilisable | **moyen** | Les coutures existent : un moteur, un stockage ou une identité se remplacent par une classe, en trois étapes, avec un test. Mais c'est un exemple à recopier, pas un paquet ; stockages en mémoire ; aucune identité réelle côté MCP |
| Authentification et droits par personne | **très mauvais** | Côté MCP, absents de l'exemple : `identity.py` en est seulement la couture. Sans eux, ni la direction 1 ni la 4 n'existent en entreprise |
| Vérification dans de vrais clients | **moyen** | Artefacts essayés à la main ; le guide liste encore des points non vérifiés (frames imbriqués dans ChatGPT, `resourceDomains`) |
| Dépendance aux plateformes | **mauvais** | Le rendu dans la conversation dépend du connecteur, des plafonds et des politiques de chaque client (§4) |
| Différenciation face à Claude Data | **moyen** | Réelle hors de Claude et sur un moteur maison ; faible pour une équipe déjà sur Claude avec dbt ou Snowflake |
| Poids (115 kB + 369 kB d'ECharts compressés) | **moyen** | Acceptable dans un artefact ; lourd pour une page publique de galerie |
| Documentation | **moyen** | Exacte et détaillée, mais longue ; le chemin « mon serveur sur mes données en une heure » n'existe pas |
| Ce qu'une petite équipe avec des agents livre | **bon** pour le code, **mauvais** pour l'exploitation | Le code avance vite ; héberger, sécuriser, opérer un service multi-clients est un autre métier |

---

## 3. Le paysage fin 2026

| Acteur | Ce qu'il fait | Recouvrement |
|---|---|---|
| **Claude Data** (GA le 10 nov. 2026) | Tableaux de bord sur connecteurs, requêtes certifiées (bêta), partage en direct avec les droits du partageur (bêta), cache, cadence de rafraîchissement, *data stories* | Direct sur la direction 1 pour qui est sur Claude. Ne sort pas de Claude, ne tourne pas dans votre application |
| **Artefacts + connecteur brut** (ex. MotherDuck) | L'artefact appelle l'outil `query` du connecteur, avec la connexion OAuth de chaque lecteur ; partage dans l'organisation seulement | **Le substitut le plus dangereux** : aucun composant à adopter. Ce que BI Components doit battre, c'est cela |
| **ChatGPT Apps** (SDK sur MCP, annuaire d'apps) | Même standard MCP Apps, apps publiées après revue | Un deuxième client possible, pas un concurrent ; exige `_meta.ui.domain` pour publier |
| **Serveurs MCP des entrepôts** (Snowflake GA nov. 2025 ; BigQuery et Databricks : statut **non vérifié**) | Requêtes, agents (Cortex), OAuth de la plateforme | Donnent l'accès aux données, pas les visuels ni la gouvernance multi-moteur |
| **Couches sémantiques avec MCP** (dbt, Cube, Rill, Lightdash, Metabase, Superset/Preset) | Le modèle interroge des métriques gouvernées ; certains rendent leurs propres visuels | Ils possèdent la sémantique ; BI Components peut être leur rendu, pas leur remplaçant |
| **MotherDuck Dives** | Visualisations partageables, à jour, créées par le serveur MCP, rendues dans les clients compatibles | Même idée que nos artefacts, chez un fournisseur |
| **Evidence, Hex, Observable** | Agent d'analyse (Evidence dans Slack, Claude, ChatGPT par MCP) ; Hex a un connecteur Claude ; Observable : pas de serveur MCP trouvé | Outils complets, payants pour l'agent ; pas la même cible |
| **WrenAI** (Apache-2.0) | « Couche de contexte ouverte » : MDL, mémoire des paires question → SQL validées, instructions versionnées, 22+ sources, MCP, apps dans le navigateur (WASM) | **Le plus proche de la direction 2 + 3**, déjà là, avec une équipe. À regarder de près avant d'investir dans les boucles de retour |
| **« Context layer »** (Atlan, Alation, DataHub, dbt…) | Définitions, règles, droits, retours des agents servis par MCP | La direction 2 entre sur un marché de fournisseurs de catalogues, bien financés |
| **Compétences d'organisation dans Claude** | Les admins publient des compétences ; partage à l'organisation ou à des groupes ; soumission avec revue | La partie « héberger les compétences de l'entreprise » est déjà dans le client |

**Ce qui est devenu une commodité** : un graphique dans l'assistant, un tableau de bord vivant dans l'assistant, un serveur MCP sur un entrepôt, des métriques gouvernées interrogées par un modèle.

**Ce qui ne l'est pas encore** : le même tableau de bord dans l'assistant **et** dans l'application de l'entreprise ; des chiffres figés dans le fil, écrits par le serveur, qui ne mentent pas au texte ; un serveur que l'entreprise héberge sur un moteur maison ou plusieurs moteurs ; des artefacts qui restent chez elle.

---

## 4. La dépendance aux plateformes

| Limite rencontrée | Effet | Parade |
|---|---|---|
| Retirer le connecteur masque **tous** ses visuels, même figés | Une conversation ancienne perd ses graphiques | Accepter ; garder les artefacts sauvegardés hors de Claude (`save_artifact`) |
| Résultat d'outil plafonné vers 150 000 caractères | Pas de gros tableaux figés | Plafonds à 100 000 / 120 000 ; agréger côté serveur |
| Les artefacts ne chargent des scripts que depuis jsDelivr, cdnjs, unpkg | Toute version doit être publiée sur npm ; pas de serveur privé de scripts | Version exacte dans la ligne de script ; publier chaque version |
| Les clients SaaS exigent OAuth et leurs listes d'autorisation (domaines, frames, `resourceDomains`) | Un serveur d'entreprise doit être joignable sur Internet, avec OAuth | L'authentification devient la priorité, pas une option |
| Partage d'artefacts à connecteur limité à l'organisation ; offres Pro/Max sans partage d'organisation (d'après MotherDuck) | Pas de diffusion publique d'un artefact vivant sur données privées | La galerie publique se fait hors de Claude (pages simples sur unytics.io) |
| Chaque client implémente MCP Apps à sa façon (frames imbriqués bloqués par défaut dans ChatGPT, confirmation par appel dans Open WebUI) | « N'importe quel client » est une promesse à vérifier client par client | Une matrice de compatibilité datée, rien de plus |
| `window.claude.use` est une API de Claude | Les artefacts vivants n'existent que dans Claude | Le même HTML a déjà sa page Host ; ChatGPT n'a pas d'équivalent connu (**non vérifié**) |

**Conclusion** : la dépendance est forte sur la surface (le client), faible sur le fond (moteur, HTML, artefacts sauvegardés). C'est acceptable tant que la valeur est dans le serveur et le HTML portable, pas dans une astuce d'un client.

### Le risque d'absorption

**Scénario** : Claude et ChatGPT livrent des artefacts BI natifs, une couche sémantique et des connecteurs assez bons (Claude Data en a déjà la moitié). **Probabilité : élevée** pour une équipe qui vit dans un seul assistant. Pour elle, BI Components n'apporte alors presque rien.

**Où une couche indépendante garde de la valeur** :

- **plusieurs clients** : la même réponse dans Claude, ChatGPT, Microsoft 365 Copilot et Slack, qui rendent tous MCP Apps ou l'annoncent (§6) ; aucun assistant n'a intérêt à servir les autres ;
- **l'application de l'entreprise** : des lecteurs sans compte d'assistant, avec les droits portés par l'application (la niche de la [stratégie](strategy.md#la-niche-et-son-epaisseur)) ;
- **la propriété** : la sémantique, le contexte et les artefacts restent dans le dépôt et la base de l'entreprise, rejouables sans l'assistant ;
- **plusieurs modèles**, dont un modèle auto-hébergé, dans notre propre Host ;
- **un moteur maison** ou plusieurs moteurs, qu'aucune plateforme ne branche sans développement.

**Conséquence** : tout investissement doit renforcer au moins un de ces cinq points. Ce qui ne sert qu'à mieux faire dans Claude (une fonction de plus que Claude Data) sera absorbé.

---

## 5. Les directions

### Direction 1 · MCP + artefacts au cœur

**Ce que c'est** : le serveur MCP devient le produit. Il lit, répond en chiffres figés, écrit des artefacts vivants, les sauvegarde chez l'entreprise. Une seule application sert l'API et le MCP.

- **Pour** : déjà construit à 70 % ; architecture juste (figé / vivant, droits de qui regarde, même HTML) ; suit l'usage réel, qui se déplace vers les assistants ; tout le reste (directions 2, 3, 5) s'appuie dessus.
- **Contre** : Claude Data fait la même chose dans Claude, avec certification et partage ; l'artefact « Chart.js + connecteur brut » ne demande rien à adopter.
- **Risques** : un client change ses règles (CSP, plafonds, API d'artefacts) ; Anthropic ou OpenAI ajoutent la sauvegarde hors du client ; la grammaire n'apporte pas assez face au code libre.
- **Ce qu'il faudrait** (par ordre) : OAuth et droits par personne (FastMCP sait vérifier les jetons), comme une vraie classe d'identité ; un stockage persistant (résultats, artefacts) derrière `stores.py` ; un serveur installable (`pip install`, un fichier de configuration : moteur, mesures, tables autorisées) au lieu d'un exemple à recopier, en gardant les pièces de `create_app` ; vues SQL vérifiées sur au moins un entrepôt (BigQuery ou Postgres) en plus de DuckDB ; limites de coût par requête ; la vérification datée dans Claude et ChatGPT.
- **Verdict : oui, priorité 1.** Note d'intérêt : **très bon**. À condition de le rendre déployable : aujourd'hui c'est une démonstration.

### Direction 2 · Un MCP qui aide à construire la plateforme

**Ce que c'est** : des boucles de retour (mesures manquantes, mesures incohérentes, questions sans réponse), l'enrichissement de la couche sémantique et du contexte, des compétences d'analyse proposées et partagées dans l'entreprise. Un produit plus large, dont BI Components n'est qu'une partie.

- **Pour** : c'est là que la valeur s'accumule (chaque correction améliore la réponse suivante) ; c'est le sujet du moment (a16z, Alation : un contexte sans boucle de retour vieillit) ; le serveur voit déjà chaque requête refusée et chaque mesure inconnue.
- **Contre** : marché déjà pris par des fournisseurs de catalogues (Atlan, Alation, DataHub) et par WrenAI (mémoire des paires question → SQL, Apache-2.0) ; héberger et partager des compétences, Claude le fait déjà pour les organisations ; un produit de plateforme demande une équipe produit, des intégrations, un support.
- **Risques** : dispersion ; construire un catalogue sans utilisateur pour le nourrir ; des retours de mauvaise qualité qui polluent la sémantique sans revue humaine.
- **Ce qu'il faudrait, en minimal** : un outil `report_gap` (ou un journal automatique des mesures inconnues, des vues SQL répétées, des refus) écrit dans un fichier ou une issue, relu par un humain ; une vue SQL qui revient souvent devient une proposition de mesure. Pour les compétences : les servir comme **prompts et ressources MCP** du serveur, ce qui les rend portables d'un client à l'autre, plutôt que construire un catalogue.
- **Verdict : petit pas seulement, priorité 3.** Note d'intérêt : **moyen**. Le minimal est bon marché et produit des données utiles ; le produit complet est hors de portée et déjà occupé.

### Direction 3 · Multi-fournisseur et indépendance

**Ce que c'est** : n'importe quel entrepôt, API ou base ; n'importe quel client (Claude, ChatGPT, Slack, notre application) ; n'importe quel modèle. L'entreprise garde son savoir et ses artefacts.

- **Pour** : argument vrai et vérifiable (contrat du moteur, MCP standard, même HTML, artefacts sauvegardés chez soi) ; les grands acteurs ont tous intérêt à garder l'entreprise chez eux ; parle aux secteurs régulés et aux DSI.
- **Contre** : c'est une propriété, pas une raison d'acheter ou d'adopter seule ; chaque connecteur et chaque client coûte en tests et en maintenance ; Slack et Microsoft 365 Copilot annoncent le rendu de MCP Apps, mais chacun avec ses règles, à vérifier un par un ; « n'importe quel modèle » suppose notre propre application, donc une boucle d'agent et une clé de modèle à gérer.
- **Risques** : courir après la largeur (dix connecteurs moyens) au lieu de la profondeur ; un standard ouvert de définitions (Open Semantic Interchange) rendrait une partie du travail inutile, ou au contraire le faciliterait.
- **Ce qu'il faudrait** : deux moteurs réels et deux clients réels, prouvés, plutôt que dix ; une page « vos artefacts restent chez vous » qui montre l'export et la page Host ; s'appuyer sur les couches sémantiques existantes (dbt, Cube) plutôt qu'en écrire.
- **Verdict : oui, comme message de la direction 1**, pas comme chantier séparé. Note d'intérêt : **bon**.

### Direction 4 · Produit commercial

**Ce que c'est** : héberger les artefacts ; vendre le MCP, les boucles de retour, la configuration de la couche sémantique et du contexte, l'observabilité ; le partage d'artefacts.

- **Pour** : les coutures existent (`ArtifactStore`, auth prévue) ; un service hébergé lève l'obstacle « il faut un serveur sur Internet avec OAuth ».
- **Contre** : héberger les données ou les requêtes d'autres entreprises demande sécurité, conformité, astreinte : hors de portée d'une petite équipe à ce stade ; l'hébergement d'artefacts concurrence Claude et MotherDuck de front ; rien ne permet aujourd'hui de fixer un prix justifié.
- **Risques** : figer l'architecture sur un modèle commercial avant de savoir ce qui a de la valeur ; brouiller le message open source.
- **Ce qu'il faudrait, plus tard** : d'abord un déploiement réel auto-hébergé. Ensuite, un modèle économique réaliste pour une petite équipe (hypothèses, à confirmer par le mainteneur) :

| Modèle | Ce qu'il demande | Note pour une petite équipe |
|---|---|---|
| **Services** (intégration, configuration du moteur, de la sémantique et du contexte ; l'open source comme porte d'entrée) | Du temps, pas d'infrastructure ; un déploiement de référence | **bon** : le plus réaliste en premier |
| **Solution verticale** (distribution, à partir des besoins du premier client : mesures, calendrier, compétences d'analyse) | Un domaine maîtrisé, des mesures types | **moyen** : bon levier après un premier déploiement, risque de sur-mesure |
| **Open-core** | Une partie fermée qui vaille d'être payée | **mauvais** : rien d'évident aujourd'hui (l'auth et le stockage doivent être ouverts pour que l'open source serve) |
| **Service hébergé** | Sécurité, conformité, astreinte, données de tiers | **très mauvais** à ce stade |

- **Verdict : pas de produit commercial maintenant.** Note d'intérêt actuelle : **mauvais** ; à revoir après la direction 1. Garder les coutures propres suffit ; si un revenu est nécessaire, les services d'abord.

### Direction 5 · Open data : un démonstrateur public

**Ce que c'est** : un dépôt à part, dédié à l'analyse de données ouvertes, avec son propre serveur MCP ouvert (le même que le nôtre : DuckDB sur Parquet/CSV publics, réponses figées dans la conversation, artefacts sauvegardés), et une galerie publique d'artefacts sur unytics.io, citée comme exemple depuis BI Components. Message : « exactement la même chose chez vous, avec authentification ». Vérifié : `<source-table url="https://…">` marche depuis une page quand le serveur envoie CORS, et DuckDB-WASM se charge depuis jsDelivr.

- **Pour** : la vitrine la moins chère (pas d'auth, pas de données privées) ; elle exerce exactement le code de la direction 1, ce qui en fait un test d'usage réel ; une galerie se partage et se référence, un exemple de ventes fictives non ; un dépôt séparé qui dépend du paquet publié prouve que le paquet est réutilisable par un tiers.
- **Contre** : un MCP public ouvert coûte du calcul et attire les abus ; les données ouvertes ne ressemblent pas aux données d'entreprise (pas de droits, pas de mesures gouvernées), donc la démonstration montre surtout la forme ; les galeries « IA + DuckDB-WASM » existent déjà en morceaux (SQLRooms, Duck-UI, des Spaces Hugging Face), sans figé/vivant ni artefacts sauvegardés.
- **Risques** : devenir un second produit à entretenir ; fichiers publics qui changent ou disparaissent ; CORS absent sur beaucoup de portails (à contourner par une copie en cache, avec la licence).
- **Ce qu'il faudrait** : le serveur d'exemple tel quel (`create_app`), avec un moteur DuckDB sur des fichiers publics à la place des ventes fictives et sans playground ; en lecture seule, avec plafonds stricts (durée, octets lus, appels par minute) ; un catalogue court de jeux de données choisis (licence claire, CORS ou copie) avec quelques mesures nommées chacun ; la galerie en **pages simples** sur unytics.io (`<source-table>`, aucune dépendance à Claude) ; un lien depuis le site de BI Components.
- **Verdict : oui, priorité 2, petit périmètre.** Note d'intérêt : **bon**. Dépôt séparé, mais mince : il ne contient que la configuration, les données choisies et la galerie ; tout le code vit dans BI Components.

### Direction 6 (proposée) · Être le rendu des autres serveurs MCP

**Ce que c'est** : plutôt que posséder la sémantique, rendre les chiffres de dbt, Cube, MotherDuck, Rill ou WrenAI. Un adaptateur côté serveur (`run_queries` au-dessus de leur API) et la même règle figé / vivant.

- **Pour** : s'appuie sur la distribution des autres ; colle à la direction 3 ; les sources Cube, MetricFlow et dbt existent déjà.
- **Contre** : plusieurs ont déjà leurs visuels (Dives, Rill) ; leur intérêt est de garder le rendu.
- **Verdict : à garder en option**, comme preuve de la direction 3 (un des deux moteurs réels peut être dbt ou Cube). Note d'intérêt : **moyen**.

### Synthèse des directions

| Direction | Valeur | Différenciation | Faisable par une petite équipe | Dépendance aux plateformes | Verdict |
|---|---|---|---|---|---|
| 1 · MCP + artefacts | très bon | moyen | bon | mauvais | **Oui, d'abord** |
| 2 · Boucles de retour, contexte, compétences | bon | mauvais | mauvais (complet) / bon (minimal) | moyen | **Minimal seulement** |
| 3 · Indépendance | bon | bon | moyen | bon | **Oui, comme message de 1** |
| 4 · Commercial | moyen | mauvais | très mauvais (aujourd'hui) | moyen | **Pas maintenant** |
| 5 · Open data | bon | moyen | très bon | bon | **Oui, ensuite, petit** |
| 6 · Rendu des autres MCP | moyen | moyen | bon | moyen | **Option** |

---

## 6. Autres axes

### La confiance dans les chiffres donnés par une IA : l'axe le plus fort

**Ce qui existe déjà** : chiffres figés écrits par le serveur seul (le texte et le visuel montrent les mêmes nombres), `meta.computed_at` et l'heure affichée, `meta.certified: false` et le badge « Exploratoire » sur une vue SQL, SQL revérifié à chaque exécution, droits de qui regarde, versions des artefacts. **Ce qui manque** : montrer la requête d'un chiffre (provenance lisible par un humain), un journal d'audit (qui a demandé quoi, avec quels droits, quel résultat), des mesures certifiées signalées dans le fil comme dans l'artefact.

**Face à Claude Data** : requêtes certifiées, badge, requête visible par graphique, versions suivies. Il fait aussi bien **dans Claude**. Ce qui reste à nous : la même garantie **hors de Claude** et sur un moteur maison, et la règle « le texte ne peut pas contredire le visuel » imposée par le serveur.

**Note : très bon. Verdict : en faire le message de la direction 1**, et ajouter provenance et journal d'audit au chantier du serveur (petit coût, valeur forte pour une DSI). Le journal sert aussi de matière à la boucle de retour (direction 2).

### Les autres, en bref

| Axe | Ce qui existe fin 2026 | Note | Verdict |
|---|---|---|---|
| **Canaux de distribution** | Annuaire des connecteurs Claude : soumission par un portail, HTTPS, annotations `readOnlyHint` / `destructiveHint` sur chaque outil, OAuth seulement si le serveur authentifie, publication « Community » après un contrôle automatique, revue « Verified » possible. Annuaire des apps ChatGPT : revue, `_meta.ui.domain`. Microsoft 365 Copilot rend MCP Apps (avril 2026), Agent Store. Slack : Slackbot rend MCP Apps et AgentExchange (annoncé en avril 2026 ; disponibilité **non vérifiée**), avec des composants Chart et Data Table natifs. Registre MCP officiel : encore en preview | **bon** | Publier **le serveur open data** (sans auth, lecture seule) dans les annuaires Claude et ChatGPT : c'est le seul serveur qui s'y prête. Le serveur d'entreprise s'auto-héberge, il n'a rien à faire dans un annuaire public. Copilot et Slack : ajouter à la matrice de compatibilité, rien de plus |
| **Un standard ouvert** (balises + QuerySpec + `run_queries` comme catalogue « UI générative pour les données ») | MCP Apps est le standard qui compte. A2UI 1.0 (novembre 2026) sans catalogue de graphiques standard ; nos catalogues A2UI et json-render sont gelés. Open Semantic Interchange devenu Apache Ossie (incubation, spec 0.1.1, 0.2 en brouillon) | **mauvais** | Abandonné comme axe : un standard demande des adoptants et des partenaires qu'on n'a pas. Garder : lire des définitions Ossie ou MetricFlow quand la spec sera stable, plutôt qu'en inventer |
| **Un benchmark public** (des modèles écrivent-ils des tableaux de bord justes ?) | DashArena (arXiv 2608.10567, non relu) et Dashboard2Code (ACL 2026) évaluent la génération de tableaux de bord ; nos évaluations existent ([guide](../guides/evals.md)) | **bon** | Oui, sous une forme : le jalon 2 (balises contre code libre, sur le même serveur) publié avec son jeu de questions. Un benchmark de notre seule grammaire ne convaincrait personne |
| **Analytique intégrée pour éditeurs SaaS** (tableaux écrits par un modèle pour leurs clients, droits multi-locataires) | Luzmo IQ, Embeddable (aussi en Web Components), Explo, Cube, Metabase ; exigences citées partout : RLS multi-locataire, métriques gouvernées, audit des réponses | **moyen** | Pas une cible maintenant : marché équipé, cycles de vente longs. Le Host et `embedDashboard` le permettent déjà ; un exemple multi-locataire sur demande seulement |
| **Rapports comme artefacts** (rapports figés planifiés en PDF, courriel, Slack ; tableaux de bord en code dans git, générés depuis dbt) | Claude Data a une cadence de rafraîchissement ; Evidence et Lightdash font la BI en code | **moyen** | Plus tard. Le petit pas utile : un `ArtifactStore` qui écrit dans un dépôt git (l'artefact est déjà un fichier HTML). Le rapport planifié réutilisera les blocs d'état figés (la commande `freeze` reste « plus tard » dans la feuille de route) |
| **Local d'abord, données qui ne quittent pas le navigateur** (DuckDB-WASM) | SQLRooms, Duck-UI, pages de DuckDB-WASM | **moyen** | Utile pour l'open data et les fichiers sensibles d'un poste ; marginal en entreprise, où les données sont dans l'entrepôt. Rattaché à la direction 5, pas un axe |

---

## 7. Recommandation

### Où investir, dans l'ordre

1. **Un serveur MCP déployable** (direction 1, avec le message de la 3 et la confiance du §6). OAuth et droits par personne ; stockage persistant des résultats et des artefacts ; provenance (la requête d'un chiffre, lisible) et journal d'audit ; les pièces de `docs/examples/server` (`create_app`, moteurs, stockages, identité) sorties de l'exemple vers le paquet Python, configurées par un fichier ; vues SQL vérifiées sur un entrepôt en plus de DuckDB ; limites de coût ; matrice de compatibilité datée (Claude, ChatGPT, notre Host).
2. **La mesure qui décide** : sur le même serveur, les mêmes questions, comparer un artefact écrit avec les balises et un artefact écrit librement par le modèle (Chart.js + `run_queries`). Justesse des chiffres, validité au premier essai, poids du prompt, portabilité hors de Claude. Publiée avec son jeu de questions, elle sert aussi de benchmark public. Si les balises ne gagnent pas nettement, réduire la grammaire et garder le serveur comme produit.
3. **Le démonstrateur open data** (direction 5) : dépôt mince, serveur public plafonné, galerie de pages simples sur unytics.io, le serveur inscrit dans les annuaires de Claude et de ChatGPT.
4. **Une boucle de retour minimale** (direction 2) : journal des mesures inconnues, vues répétées et refus ; compétences servies comme prompts MCP.

### À arrêter ou ne pas faire

- Pas d'offre commerciale, pas d'hébergement d'artefacts pour des tiers, pas de prix ; si un revenu est nécessaire, des services d'intégration.
- Pas de jeu de standard (catalogue « UI générative pour les données », spec maison) : suivre MCP Apps et Apache Ossie.
- Pas d'analytique intégrée pour éditeurs SaaS, pas de rapports planifiés, sans demande nommée.
- Pas de catalogue ni de place de marché de compétences : Claude le fait pour les organisations.
- Pas de nouvelle couche sémantique : s'appuyer sur dbt, Cube ou le fichier de mesures.
- Pas de nouveaux composants, types de graphiques ou intégrations de framework ; pas d'intégration Slack sans demande.
- Ne pas recopier Claude Data (certification, *data stories*, cadence) : copier son format quand c'est utile, pas ses fonctions.
- Ne pas viser « n'importe quel connecteur » : deux moteurs et deux clients prouvés valent mieux.

### Trois jalons au 10 mars 2027

| # | Jalon | Mesure |
|---|---|---|
| 1 | Le serveur MCP s'installe sur de vraies données | Une personne hors du projet branche le serveur sur un entrepôt réel (BigQuery ou Postgres) avec OAuth, en moins d'une heure, en suivant une seule page ; il répond dans Claude **et** ChatGPT, et un artefact sauvegardé rejoue avec les droits de qui l'ouvre (test : deux personnes, deux périmètres, deux résultats) |
| 2 | La grammaire est mesurée contre le code libre | 30 questions réelles, deux modèles, balises contre artefact libre sur le même serveur ; résultats publiés dans le guide des évaluations, avec la décision qui en découle (garder, réduire) |
| 3 | La vitrine open data est en ligne | Le dépôt open data, son serveur public plafonné, inscrit dans l'annuaire des connecteurs Claude, et 10 artefacts de la galerie sur unytics.io, chacun aussi ouvrable comme page simple sans Claude |

### Questions ouvertes pour le mainteneur

1. **Pour qui, d'abord ?** Des personnes qui ont déjà Claude ou ChatGPT au travail (où Claude Data est en face), ou des lecteurs sans compte dans l'application de l'entreprise (la niche de la [stratégie](strategy.md#la-niche-et-son-epaisseur)) ? Le même serveur sert les deux, mais pas le même message ni le même premier chantier.
2. **Le terrain du jalon 1** : le moteur du premier client, ou un entrepôt de démonstration ? Et sur quel client d'abord (Claude, ChatGPT, Open WebUI, notre Host) ?
3. **Les données vers le fournisseur du modèle** : `query_data` envoie des extraits au modèle. Quelle position par défaut, et faut-il un modèle auto-hébergé dès le départ ?
4. **Le dépôt open data** : sous quel nom, quel budget de calcul pour le serveur public, quels jeux de données en premier ?
5. **Le modèle économique d'Unytics** : service d'intégration, produit, ou ni l'un ni l'autre pour l'instant ? La réponse change la place des directions 2 et 4.
6. **La place de WrenAI** : concurrent sur le contexte, ou couche sémantique de plus à rendre (direction 6) ?

---

## Sources

Consultées le 10 décembre 2026.

- Le dépôt, à 1.12.0 : [CHANGELOG](https://github.com/unytics/bi-components/blob/main/CHANGELOG.md), guides [Conversations and artifacts](../guides/claude-chatgpt.md) et [MCP Apps](../guides/claude-chatgpt.md), exemple [A live dashboard in a Claude artifact](../reference/claude-artifacts.md), serveur d'exemple `docs/examples/server` (README, `server.py`, `tools.py`), [cadrage archivé](done/model-reads-data.md), `scripts/sizes.json`.
- Claude Data : [GA du 10 novembre 2026](https://claude.com/changelog/claude-data-generally-available), [Get started with Claude Data](https://support.claude.com/en/articles/17454700-get-started-with-claude-data).
- Compétences d'organisation dans Claude : [Provision and manage skills](https://support.claude.com/en/articles/13119606-provision-and-manage-skills-for-your-organization), [partage avec des groupes](https://claude.com/changelog/share-projects-and-skills-with-groups).
- Plafond des résultats d'outil : [MCP Apps troubleshooting](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting.md).
- MotherDuck : [artefacts Claude sur données vivantes](https://motherduck.com/docs/key-tasks/ai-and-motherduck/claude-artifacts/), [serveur MCP et Dives](https://motherduck.com/docs/sql-reference/mcp/).
- ChatGPT : [Introducing apps in ChatGPT](https://openai.com/index/introducing-apps-in-chatgpt/), [soumission des apps](https://openai.com/index/developers-can-now-submit-apps-to-chatgpt/), [MCP Apps in ChatGPT](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt), [changelog du SDK](https://developers.openai.com/apps-sdk/changelog).
- Entrepôts : [Snowflake-managed MCP server, GA](https://docs.snowflake.com/release-notes/2025/other/2025-11-04-cortex-agents-mcp) ; BigQuery et Databricks : statut non vérifié ([revue secondaire](https://dev.to/grove_chatforest/data-warehouse-lakehouse-mcp-servers-snowflake-bigquery-databricks-clickhouse-duckdb-4h2o)).
- Couches sémantiques et BI : [dbt MCP](https://docs.getdbt.com/blog/introducing-dbt-mcp-server), [Cube](https://cube.dev/articles/analytics-mcp-server), [Rill MCP](https://docs.rilldata.com/guide/ai/mcp), [Lightdash MCP](https://docs.lightdash.com/references/integrations/lightdash-mcp), [Metabase MCP](https://www.metabase.com/articles/how-to-build-mcp-for-ai-data-analytics), [Preset MCP](https://preset.io/blog/preset-mcp-25-tools/), [Evidence analytics agent](https://evidence.dev/product/analytics-agent), [Hex dans Claude](https://hex.tech/blog/hex-connector-in-claude/), [Observable, état de la BI 2026](https://observablehq.com/blog/state-of-bi-and-data-analytics-2026).
- WrenAI : [dépôt](https://github.com/Canner/WrenAI), [open context layer (22 juin 2026)](https://getwren.ai/post/genbi-for-ai-agents-open-context-layer).
- Couche de contexte : [a16z, Your data agents need context](https://a16z.com/your-data-agents-need-context/), [Alation, context gets stale](https://www.alation.com/blog/perspective-context-gets-stale/), [dbt, business context layer](https://www.getdbt.com/blog/business-context-layer-ai-agents-dbt-mcp), [Atlan](https://atlan.com/context-layer/).
- DuckDB-WASM dans le navigateur : [SQLRooms](https://github.com/Tarekk/sqlrooms), [Duck-UI](https://github.com/caioricciuti/duck-ui), [DuckDB, analyses locales sans serveur](https://duckdb.org/2026/11/12/local-analytics-without-a-database-server).
- MCP Apps : [annonce du 26 janvier 2026](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/) ; [Microsoft 365 Copilot](https://devblogs.microsoft.com/microsoft365dev/mcp-apps-now-available-in-copilot-chat/) ; [Slack](https://slack.com/blog/news/slack-is-where-agents-work).
- Distribution : [soumission à l'annuaire des connecteurs Claude](https://claude.com/docs/connectors/building/submission), [critères de revue](https://claude.com/docs/connectors/building/review-criteria), [registre MCP (preview)](https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/).
- Standards : [Apache Ossie (ex-Open Semantic Interchange)](https://ossie.apache.org/), [Tableau, août 2026](https://www.tableau.com/it-it/blog/alliance-to-apache-next-chapter-for-open-semantics), [A2UI 1.0](https://developers.googleblog.com/en/a2ui-10-build-delightful-fast-reliable-agentic-experiences/).
- Benchmarks : [DashArena](https://arxiv.org/pdf/2608.10567), [Dashboard2Code (ACL 2026)](https://aclanthology.org/2026.acl-long.1750.pdf), [VisEval](https://arxiv.org/abs/2407.00981v2).
- Analytique intégrée : [Luzmo](https://luzmo.com/product/embedded-analytics), [Embeddable, agentic analytics](https://embeddable.com/blog/best-agentic-analytics-solutions-customer-facing-products), [Cube, embedded 2026](https://cube.dev/articles/best-embedded-analytics-platforms-2026).
