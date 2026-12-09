---
title: Le modèle lit les chiffres (cadrage)
search:
  exclude: true
robots: noindex, nofollow
---

# Le modèle lit les chiffres, puis les dessine : document de cadrage

*9 décembre 2026, sur `origin/main` (6937112), après 1.11.0. Cadrage du [pari 1](strategy.md#pari-1-le-modele-lit-les-chiffres-puis-les-dessine) et de l'[item 1 de la feuille de route](index.md#1-le-modele-lit-les-chiffres-decisions-et-brief). Aucun code n'a été modifié. Les décisions du §2 sont prises par le mainteneur ; celles du §4 restent ouvertes, chacune avec une recommandation. Le §5 remplace la liste a–f de l'item 2.*

## 0. En bref

1. **L'agent demande les chiffres par un outil**, `query_data` : du SQL (cas exploratoire) ou une requête certifiée avec ses paramètres. Le serveur vérifie, enregistre, signe, exécute **avec les droits de la personne qui converse**, et rend un **identifiant**, le **schéma** du résultat et des **lignes bornées**.
2. **L'agent lit, analyse, commente**, puis écrit un tableau de bord **sans SQL** : `<bar-chart query="q_7f3a9c" measure="revenue" by="store">`. `measure` et `by` nomment des **colonnes du résultat**.
3. **Libellés et formats déclarés une fois**, avec la requête, dans le vocabulaire du fichier de mesures. Le serveur vérifie la vraisemblance des valeurs (un `pct` à 8 au lieu de 0,08).
4. **Figé et daté**, ou **vivant** avec les droits de celui qui regarde. Badge « Exploratoire » ou « Certifié ».
5. **`<source-view>` dans le bac à sable est déprécié** dès que l'identifiant existe, retiré à la version suivante. Son mécanisme (vérifications, droits par table, signature, rejeu) devient celui de l'identifiant.
6. **Opt-in** : rien ne part vers le modèle si le moteur ne le déclare pas dans `capabilities`.

## 1. Ce qui existe déjà

| Pièce | Où | Ce qu'elle devient |
|---|---|---|
| Vérification du SQL sur l'arbre syntaxique (sqlglot) : un seul `SELECT`, CTE et `UNION` permis, pas de `WITH RECURSIVE`, rien qui écrit, tables de la liste seulement, pas de fonction de table, pas de fonction qualifiée ni inconnue, pas de fonction qui lit un fichier, l'environnement, un secret ou appelle un modèle. Le SQL exécuté est celui que sqlglot réécrit, jamais le texte du modèle | `python/src/bi_components/views.py`, `check_view` | **Inchangée** : c'est la vérification du SQL exploratoire de `query_data` |
| Signature HMAC-SHA256 des vues, clé dérivée du secret, du dialecte et de la liste des tables ; rien n'est stocké (le jeton porte les vues) ; revérification à chaque lecture (`resolve`) | `ViewRegistry.register` / `resolve` | La signature de l'identifiant, et le jeton « sans état » de la requête pour le rejeu vivant |
| Droits par table : chaque table lue par la vue est remplacée par ses lignes permises (`{colonne: valeurs}` des droits, sur les tables qui ont la colonne) | `_secured` | **Inchangé** : appliqué à chaque exécution de `query_data` et à chaque rejeu vivant |
| La vue en CTE d'une requête en mode `table`, filtres de la page limités aux colonnes de la vue, `meta.certified: false`, `meta.view` | `views_engine`, `applicable_filters` | Le rejeu vivant d'un identifiant : la requête enregistrée en CTE, filtrée par la page |
| `<source-view>` retiré du HTML avant le frame | `extractViews` (`src/views.js`), `extract_views` ; `embedDashboard` l'appelle dans `load()` (`src/connectors/host-bridge.js`) | Déprécié dans le bac à sable (§2.6) |
| Requêtes nommées : `{ mode: "named", name, filters, date_range, params }`, `dashboard.query('nom')` dans un script | `src/events.js`, `host-bridge.js`, `http-api.js` ; moteurs Python : `named_queries=` (`measures.py` `DuckDBEngine.resolve`, `metricflow.py`, `cube.py`, `dbt_semantic_layer.py` avec les *saved queries*) ; `capabilities.modes` contient `named` | Les requêtes certifiées, au format aligné sur Claude Data (§2.1). **Aucune balise n'a d'attribut `query` aujourd'hui** : le tableau des noms de `semantic-layers.md` écrit `query="category_mix"`, mais seuls les scripts peuvent demander une requête nommée. L'attribut est donc libre |
| Vocabulaire des formats : `eur`, `pct`, `int`, `dec`, une devise ISO 4217 (`usd`, `currency:USD`), un motif de tableur (`#,##0.00`) pour une carte | `src/format.js` (`NAMED_FORMATS`, `CURRENCIES`), `measures.py`, `docs/guides/measures-and-sql.md` | Le vocabulaire des colonnes déclarées. **Pas de format `date`** aujourd'hui : une date s'affiche telle quelle, ou comme un axe de temps |
| Badge « Exploratory » / « Exploratoire » quand `meta.certified === false` | `src/components/base_chart.js`, `src/i18n.js` | Gardé ; un badge « Certifié » s'y ajoute |
| La boucle `Conversation` : le modèle rend du texte, le validateur renvoie les problèmes, au plus `max_corrections` fois. **Pas d'outils** | `python/src/bi_components/conversation.py`, `src/conversation.js` | Gagne une boucle d'outils (`query_data`) |
| Serveur MCP : `bi_components_reference`, `show_dashboard` (modèle), `run_queries` (le tableau de bord seulement) | `src/mcp_server.js` | Gagne `query_data`, qu'il transmet au moteur |
| Open WebUI : un serveur d'outils FastAPI, `bi_components_reference` et `show_dashboard`, droits tirés de l'adresse de la personne | `docs/examples/open-webui/server.py` | Le premier Host (§4.5) |
| La clé canonique et le connecteur de rejeu, analysés, pas écrits | [frozen-dashboards.md](frozen-dashboards.md), §3.2, §3.4, §3.8 | La clé de l'identifiant et le rejeu figé |

**Ce qu'attend `pct`, dans le code** : une **fraction**. `pct` devient `Intl.NumberFormat` en style `percent` (`formatOptions` de `src/format.js`), qui multiplie par 100 : `0.08` s'affiche « 8 % », `8` s'affiche « 800 % ». Le guide le dit (`customization.md` : « the value is a ratio: `0.123` »), et les seuils s'écrivent aussi en fraction (`pct:bad<0.1`).

## 2. Les décisions, et pourquoi

### 2.1 Deux cas : exploratoire et certifié

- **Exploratoire, le cas principal.** Les questions que personne n'a encore modélisées : « quels magasins perdent le plus sur la famille X le samedi, comparés à leur moyenne ? ». L'agent écrit son SQL ; les colonnes sont des agrégats qu'il nomme lui-même (`revenue`, `share_saturday`, `delta_vs_avg`). C'est la raison d'être du pari : une question nouvelle, pas une mesure déjà dans le dictionnaire.
- **Certifié.** Une requête nommée du dictionnaire, au **format des requêtes certifiées de Claude Data** : un appel exact, des paramètres `{{nom}}` bornés par une règle JSON Schema (`enum`, `pattern`, `minimum`/`maximum`), une description, des *hints* (« comment tracer ou expliquer le résultat »). Une valeur hors des règles est refusée. Elle n'est certifiée que tant que l'appel et ses règles sont exactement ceux-là.

**Pourquoi.** Le cas exploratoire est celui que personne ne sert aujourd'hui dans une application ; c'est lui qui fait dire au modèle « le magasin perd 8 % sur la famille X, surtout le samedi ». Le cas certifié copie ce qui est éprouvé plutôt que d'inventer un format : une organisation qui a déjà certifié chez Claude Data retrouve les mêmes notions, et le badge veut dire la même chose.

### 2.2 Le flux

1. L'agent appelle `query_data` avec :
    - **exploratoire** : `{ sql, columns? }` ;
    - **certifié** : `{ name, params, columns? }`.
2. Le serveur :
    - vérifie le SQL sur son arbre syntaxique (`check_view`, inchangé) ;
    - l'enregistre et le signe ;
    - l'exécute **avec les droits de la personne qui converse** (`_secured`), par le même chemin que les requêtes des balises, **jamais avec un compte de service** ;
    - rend : un **identifiant signé, lié au périmètre de droits** ; le **schéma** du résultat (nom et type de chaque colonne, avec libellé et format, §2.4) ; des **lignes bornées** (quelques centaines au plus, ou un résumé) ; les avertissements de vraisemblance (§2.5).
3. **Mode « schéma seul »**, en option : le schéma et le nombre de lignes, aucune valeur. Pour les clients qui refusent que des chiffres partent chez le fournisseur du modèle. L'agent dessine alors sans commenter les chiffres.

Exemple de réponse :

```json
{ "id": "q_7f3a9c2b",
  "certified": false,
  "computed_at": "2026-12-09T08:14:00Z",
  "columns": [
    { "name": "store", "type": "text", "label": "Magasin" },
    { "name": "revenue", "type": "decimal", "label": "Chiffre d'affaires", "format": "eur" },
    { "name": "share_saturday", "type": "decimal", "label": "Part du samedi", "format": "pct" } ],
  "row_count": 42,
  "rows": [ { "store": "Lyon 2", "revenue": 184230.5, "share_saturday": 0.31 } ],
  "warnings": [] }
```

**Pourquoi.** L'agent ne peut analyser que ce qu'il voit, et il ne doit voir que ce que la personne a le droit de voir : la sécurité par ligne s'applique à ses requêtes comme à celles des balises, sinon il devient une porte dérobée. Un compte de service lirait plus que la personne. Le schéma seul garde la moitié du bénéfice (le bon graphique, les bons noms) sans que rien ne parte.

### 2.3 Le tableau de bord ne contient pas de SQL

```html
<bar-chart query="q_7f3a9c2b" measure="revenue" by="store" title="Chiffre d'affaires par magasin"></bar-chart>
<data-table query="q_7f3a9c2b" by="store" measure="revenue, share_saturday"></data-table>
```

- `query="q_…"` renvoie au résultat.
- Dans le cas exploratoire, `measure`, `by` et les autres attributs d'encodage nomment des **colonnes du résultat**, pas des mesures du dictionnaire.
- Le validateur vérifie que les colonnes existent et que les colonnes de `measure` sont numériques. En cas d'erreur, il rend au modèle **les colonnes disponibles**, avec leur type : « `share_sat` n'est pas une colonne de q_7f3a9c2b. Ses colonnes : store (text), revenue (decimal), share_saturday (decimal). »

**Pourquoi.** Le SQL est vérifié une fois, au serveur, quand l'agent le demande ; il n'a rien à faire dans la page. Le frame reçoit des résultats, jamais une requête. Des colonnes nommées rendent l'erreur du modèle simple à corriger : il a vu ces noms dans la réponse de l'outil.

### 2.4 Libellés et formats : déclarés une fois, avec la requête

- Le moteur ne connaît que des **noms** et des **types**. Les libellés et les formats viennent de l'agent, **une fois par colonne, avec la requête** (`columns` de `query_data`), pas dans chaque balise.
- Les formats viennent de **notre liste courte**, le vocabulaire du fichier de mesures : `eur`, `pct` (une fraction : 0,08), `int`, `dec`, une devise ISO 4217. Pas de chaîne d3 libre.
- **Par défaut**, sans déclaration :
    - libellé : le nom de la colonne rendu lisible (`share_saturday` → « Share saturday ») ;
    - format, d'après le type : entier → `int`, décimal → `dec`, date → `date`.
- **Aucune heuristique sur les noms de colonnes** : `taux_marge` n'est pas deviné `pct`.
- Une colonne qui est **exactement une dimension connue** (détectée sur l'arbre syntaxique : `select country, …` où `country` est la colonne d'une dimension du dictionnaire) prend le libellé du dictionnaire.

**Pourquoi.** nao fait écrire une chaîne d3 libre, préfixe compris, dans chaque balise : le même chiffre peut s'afficher de trois façons dans un tableau de bord, et une faute de frappe passe le validateur. Déclarer une fois rend le format vérifiable (§2.5) et le tableau de bord cohérent. Une heuristique sur les noms se tromperait en silence ; un défaut prévisible ne se trompe jamais sur la nature du chiffre.

*Conséquence à écrire dans la PR : `date` n'est pas un format aujourd'hui (§1). Il désigne ici l'affichage par défaut d'une colonne de type date (ISO, ou l'axe de temps), pas un nouveau format de nombre.*

### 2.5 Le serveur vérifie la vraisemblance

Le serveur a les valeurs ; il vérifie qu'elles vont avec ce qui est déclaré, et renvoie un **avertissement à l'agent avant qu'il dessine** :

- une colonne déclarée `pct` dont les valeurs semblent déjà multipliées par 100 (la plupart entre 1 et 100, alors que `pct` attend 0,08 pour 8 %) ;
- `int` sur des valeurs décimales ; un format de nombre sur une colonne de texte ou de date (refusé) ;
- un libellé en double, une colonne déclarée qui n'existe pas (refusé, avec les colonnes).

Il vérifie la **vraisemblance, pas le sens** : il ne sait pas si « marge » est juste, seulement que 35 n'est pas une fraction plausible.

**Pourquoi.** L'erreur la plus fréquente d'un modèle sur un pourcentage est le facteur 100. Elle s'affiche « 3 500 % » sans que rien ne casse. Le serveur est le seul à voir à la fois la déclaration et les valeurs, et il le voit avant le dessin.

### 2.6 `<source-view>` dans le bac à sable : déprécié, puis retiré

- **Déprécié** dans la version qui livre l'identifiant : le validateur avertit et donne la nouvelle forme (`query_data`, puis `query="q_…"`).
- **Retiré** à la version suivante (il a été publié en 1.10.0) : le validateur le signale avec la nouvelle forme, comme 1.6.0 l'a fait pour les attributs renommés.
- **Restent**, comme mécanisme derrière l'identifiant : `ViewRegistry`, `check_view`, les droits par table (`_secured`), la signature, le rejeu vivant (`views_engine`).

**Pourquoi.** Deux chemins pour la même chose (du SQL écrit par le modèle, vérifié par le serveur) doubleraient la référence, le validateur et le guide de sécurité. Avec l'identifiant, le SQL ne passe plus par la page : c'est plus simple et plus sûr. Un seul chemin.

### 2.7 Vivant, ou figé et daté

- **Figé** : les lignes enregistrées, avec leur date (« chiffres du 9 décembre 2026 »), montrées **seulement à une personne du même périmètre de droits**. Une personne d'un autre périmètre déclenche une exécution vivante avec ses propres droits.
- **Vivant** : la requête signée rejouée **avec les droits de la personne qui regarde**.
- **« Actualiser »** fait passer un résultat figé en vivant.
- **Badge** : « Exploratoire » (`meta.certified: false`) pour un résultat exploratoire, « Certifié » pour une requête certifiée.

**Pourquoi.** Le texte de l'agent commente des chiffres précis ; s'ils changent le lendemain sous le texte, le tableau de bord se contredit. D'où la date, visible. Le lien au périmètre empêche qu'un résultat figé montre à quelqu'un ce qu'il n'a pas le droit de voir ([frozen-dashboards.md](frozen-dashboards.md#38-les-droits-la-fuite-de-donnees), §3.8).

### 2.8 Opt-in

La lecture des chiffres n'est active que si le moteur la déclare dans `capabilities` (par exemple `results: { modes: ["sql", "named"], rows: 200 }`, `rows: 0` pour le schéma seul). Sans elle, `query_data` n'est pas proposé au modèle, et tout marche comme en 1.11.0.

**Pourquoi.** Avec la lecture, BI Components ne peut plus dire « aucune donnée ne passe par le modèle ». C'est au propriétaire du moteur de l'accepter, pas à la bibliothèque.

## 3. Ce qui reste à nous

Ces étapes sont celles de Claude Data et de nao. Ce qui nous distingue ne change pas : les droits portés par la session **de votre application** pour des lecteurs sans compte, n'importe quel moteur par le contrat, le frame qui reçoit des résultats et jamais un accès, un modèle auto-hébergé possible.

## 4. Ce qui reste ouvert pour le mainteneur

Chaque point a une recommandation. Les deux derniers sont apparus en écrivant ce cadrage.

1. **Stockage des requêtes et des résultats.**
   *Recommandation* : deux pièces. (a) La **requête**, vérifiée et signée, dans un jeton sans état comme celui de `ViewRegistry` ; le Host le garde avec le tableau de bord. Le rejeu vivant ne dépend alors d'aucun stockage. (b) Les **lignes**, dans un magasin du serveur (mémoire, avec une interface pour une table ensuite). Durée : 24 h glissantes pour une conversation ; 30 jours pour un résultat figé gardé par un tableau de bord. Taille : 1 Mo par résultat au plus.
2. **Format de l'identifiant et clé de signature.**
   *Recommandation* : `q_` suivi de 8 caractères hexadécimaux (le modèle le recopie : court, comme `query_f0ac20cd` chez nao), qui renvoient côté serveur à la clé canonique (`frozenKey`) et au hash du périmètre de droits. L'identifiant n'est pas un secret : le serveur revérifie le périmètre à chaque lecture. **Réutiliser `BIC_VIEWS_SECRET`**, avec une clé dérivée par usage (HMAC du secret et de `"results"`), comme `ViewRegistry` dérive déjà la sienne : pas de nouveau secret à déployer.
3. **Plafonds de lignes et résumé.**
   *Recommandation* : 200 lignes ou 20 ko par appel, 5 appels par tour (la proposition de l'item 1). Au-delà : le nombre de lignes, et par colonne numérique min, max, somme, plus les 50 premières lignes par la première mesure. Refuser un `SELECT` sans agrégat au niveau supérieur (des lignes de détail), sauf si le moteur le permet (`results.detail: true`).
4. **Les identifiants d'un tour à l'autre.**
   *Recommandation* : la réponse de `query_data` (identifiant, schéma, lignes ou résumé) reste dans l'historique comme un résultat d'outil. Un identifiant expiré répond « résultat expiré, redemandez » : l'agent rappelle `query_data`. Le Host garde la correspondance identifiant → jeton pour les tableaux de bord affichés.
5. **Quel Host d'abord : Open WebUI ou le serveur MCP.**
   *Recommandation* : **Open WebUI d'abord**. Le premier client en a besoin, le modèle peut y être auto-hébergé (les chiffres ne quittent pas l'entreprise), et le serveur d'outils est en Python, comme sqlglot et `ViewRegistry`. Le serveur MCP (JavaScript) suit : il **transmet** `query_data` au moteur par le contrat, sans vérifier le SQL lui-même.
6. **Les moteurs sans SQL** (Cube, dbt Semantic Layer, MetricFlow, Supabase RPC).
   *Recommandation* : l'exploratoire y est une **requête du contrat** (mesures et dimensions nommées, filtres, période), enregistrée de la même façon ; ses colonnes sont les mesures et les dimensions, avec les libellés du dictionnaire. Le certifié y est une requête nommée (les *saved queries* de dbt). Supabase : certifié seulement (des RPC nommées), sauf moteur avec un chemin SQL. `capabilities.results.modes` dit lesquels : `sql`, `semantic`, `named`.
7. **Ce qu'on dit aux clients sur la confidentialité.**
   *Recommandation*, dans le guide de sécurité : « Avec la lecture activée, les lignes que l'outil rend au modèle, au plus 200 lignes agrégées par appel, sont envoyées au fournisseur du modèle, sous ses conditions. Pour l'éviter : le mode schéma seul (`rows: 0`), ou un modèle auto-hébergé. Les tableaux de bord, eux, n'envoient rien au modèle. »
8. **L'évaluation (pari 2).**
   *Recommandation* : vingt vraies questions qui demandent une lecture (« pourquoi ça baisse ? »), posées en trois modes : **à l'aveugle** (1.11.0), **avec lecture**, et **Claude Data** sur un moteur équivalent. Mesurer : tableau de bord valide et juste, chiffres cités dans le texte exacts, corrections, temps de réponse. `bi-components eval --read`, avec des réponses d'outil enregistrées pour que les scores se reproduisent.
9. **`<source-view>` sur une page statique.** La dépréciation vise le bac à sable : du SQL du modèle, vérifié par le serveur (1.10.0). Sur une page statique, `<source-view>` est le SQL de l'auteur, exécuté par DuckDB-WASM dans le navigateur (`static-page.md`, l'exemple *sales dashboard*), sans serveur ni droits.
   *Recommandation* : le garder hors de la dépréciation. À confirmer.
10. **Ré-agréger un résultat dans une balise ?** Un résultat par `store, channel` dessiné avec `by="store"` demanderait une somme, fausse pour un `pct`.
    *Recommandation* : pas de ré-agrégation. `by` couvre les colonnes non numériques du résultat (son grain), sinon le validateur refuse et propose de redemander groupé par `store`. En figé, un filtre de la page sur une colonne du résultat filtre les lignes (c'est exact) ; sur une autre colonne, le composant dit « non filtré par X ».

## 5. Le plan, en petites PR

Il remplace la liste a–f de l'[item 2](index.md#2-le-modele-lit-les-chiffres-les-premieres-pr). Dans cet ordre ; chacune fusionnable seule ; **aucune balise nouvelle avant la PR f**. Les points ouverts du §4 sont pris avec leur recommandation tant que le mainteneur n'a pas dit autre chose.

| PR | Contenu | Taille | Ce qu'elle teste |
|---|---|---|---|
| **a. La clé canonique** | `frozenKey(spec, options)` en JavaScript, `frozen_key` en Python ; SQL normalisé par sqlglot pour l'exploratoire. Phase 1 de [frozen-dashboards.md](frozen-dashboards.md#9-recommandation-et-plan), sans le connecteur | S | Cas communs `tests/fixtures/frozen_keys.json` dans les deux langages : ordre des clés, valeurs de filtres triées, ordre des colonnes gardé, deux SQL équivalents donnent la même clé |
| **b. Le contrat** | `capabilities.results` (`modes`, `rows`, `detail`) ; la demande `{ mode: "register", sql \| name + params, columns }` et sa réponse (`id`, `columns`, `rows` ou `summary`, `warnings`, `meta`) ; la demande `{ mode: "result", id, … }` des balises. Schémas JSON, `checkCapabilities`, cas de `test-engine`. Champs facultatifs : le contrat reste `"1"` | S | Schémas, `checkCapabilities` qui refuse une entrée mal formée, un moteur sans `results` inchangé |
| **c. Le magasin de résultats, en Python** | `ResultStore` sur `ViewRegistry` : `check_view`, `_secured`, signature (clé dérivée de `BIC_VIEWS_SECRET`), identifiant lié au périmètre, durée de vie, plafonds, résumé, schéma seul. Types de la base (`cursor.description`) ramenés à `int`, `dec`, `date`, `text`, `bool` ; libellés et formats par défaut ; libellé du dictionnaire pour une dimension détectée sur l'arbre ; vérifications de vraisemblance (§2.5) | M | Un identifiant d'un autre périmètre est refusé ; un identifiant modifié est refusé ; l'expiration ; les plafonds ; un `pct` à 8 avertit, un `pct` à 0,08 non ; une colonne `country` prend le libellé du dictionnaire ; le schéma seul ne rend aucune valeur |
| **d. Les requêtes certifiées** | Le format aligné sur Claude Data dans `named_queries=` et le fichier de mesures : `description`, appel exact, `params` en JSON Schema avec `{{nom}}`, `hints`. Refus `value-refused` hors des règles. `meta.certified: true` | S | Cas communs aux moteurs Python (mesures, MetricFlow, dbt, Cube) : paramètre hors `enum` refusé, appel modifié non certifié |
| **e. L'outil `query_data`** | Dans `Conversation` (Python d'abord, puis `src/conversation.js`) : une boucle d'outils, en option. Dans le serveur d'outils Open WebUI de l'exemple. Dans le serveur MCP : transmis au moteur avec les en-têtes de la personne. Proposé seulement si `capabilities.results` existe | M | **Une personne limitée à un magasin ne lit pas les chiffres d'un autre par l'outil** ; sans `results`, l'outil n'est pas proposé ; plafond d'appels par tour ; conversation enregistrée rejouée sans modèle |
| **f. Les balises renvoient au résultat** | L'attribut `query` ; `measure`, `by` et les autres attributs nomment des colonnes ; validateur JavaScript et Python (colonnes, types, grain, colonnes disponibles dans le message) ; manifeste et référence ; badge « Certifié » ; un cas d'évaluation | M | Colonne inconnue : erreur avec les colonnes ; `measure` sur une colonne texte refusée ; `by` plus court que le grain refusé ; budget de la référence mesuré |
| **g. Figé et vivant** | Le connecteur de rejeu (`createBatchConnector`) et `embedDashboard({ results })` ; la date visible (« chiffres du … », anglais et français) ; « Actualiser » ; périmètre différent → vivant ; filtres de la page sur les lignes figées | S | Navigateur : une page figée s'affiche sans requête au moteur ; « Actualiser » envoie la requête vivante ; un autre périmètre ne voit pas les lignes figées |
| **h. Dépréciation de `<source-view>` dans le bac à sable** | Avertissement du validateur avec la nouvelle forme ; `Conversation(views=)` et `capabilities.views` dépréciés ; guides `sandbox.md` et `security.md` | S | Le validateur avertit en bac à sable et pas sur une page statique |
| **i. Le guide** | Une section de *Generative AI* et une de *Security model* : le flux, ce qui part chez le fournisseur du modèle, le schéma seul, le texte du §4.7 | S | `mkdocs build --strict` |

**Fait quand** : chez le premier client, une conversation lit les chiffres, les commente et affiche un tableau de bord sur les mêmes résultats, avant le 31 janvier 2027. Décision sur le pari le 15 février 2027.

### Migration, CHANGELOG, Breaking

- **Version N** (celle qui livre a à i) : `### Added` pour `capabilities.results`, les modes `register` et `result`, `query_data`, l'attribut `query`, le badge « Certifié », `ResultStore`. `### Deprecated` pour `<source-view>` dans le bac à sable, `Conversation(views=)`, `answer["views"]` et `capabilities.views`. Rien de cassé : tout est en option, le contrat reste `"1"`.
- **Version N+1** : `### Breaking` : `<source-view>` est refusé dans le bac à sable ; le validateur donne la nouvelle forme (`renamed`). `Conversation(views=)` et `capabilities.views` sont retirés. `ViewRegistry`, `check_view` et `views_engine` restent publics, comme mécanisme.
- **Migrer** : là où le modèle écrivait `<source-view name="top">select …</source-view>` puis `table="top" measure="sum(revenue)"`, il appelle `query_data` avec le même SELECT, agrégé, puis écrit `query="q_…" measure="revenue"`. Côté serveur, le `ViewRegistry` existant sert tel quel au `ResultStore`, avec le même secret.
- **2.0.0** reste après les paris 1 et 2 : c'est là que la forme du contrat de lecture sera fixée.
