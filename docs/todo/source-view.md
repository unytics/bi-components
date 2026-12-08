---
title: La balise source-view dans le bac à sable (analyse)
search:
  exclude: true
robots: noindex, nofollow
---

# `<source-view>` dans le bac à sable : analyse et avis

*Analyse du 8 décembre 2026.*

!!! note "Depuis cette analyse"
    - Le gel de la grammaire dont parle cette page (« no new tag, attribute or value without an evaluation case that needs it ») a été levé par le mainteneur le 8 décembre 2026.
    - Le bug du `date_column` perdu dans le bac à sable (§1.4) a été corrigé dans [#91](https://github.com/unytics/bi-components/pull/91) : le `date-column` des composants en mode table est maintenant gardé.

*Analyse faite sur `origin/main` (f71fe36, puis 261d96d pour la couche moteur #86, 2026-12-08). Aucun code n'a été modifié. Les §2.5 et §11 intègrent les remarques de l'utilisateur : le schéma est hors périmètre, la vue est « une table comme une autre » pour la couche moteur, et l'idée d'une table matérialisée.*

## 0. En bref

L'intuition est juste. Les API de mesures (Cube, MetricFlow, dbt SL, le moteur maison d'un grand réseau de distribution) répondent à « combien ? par quoi ? sur quelle période ? ». Elles ne savent pas répondre à « quelle part des clients de janvier rachète dans les 90 jours ? », « le top 3 des produits par magasin », « le panier moyen des commandes contenant un produit X », « l'écart à la moyenne glissante sur 4 semaines ». Ces questions demandent des jointures, des fenêtres et des CTE. Or c'est justement ce qu'on demande à un modèle dans un chat. Sans cette ouverture, le bac à sable restera un très bon afficheur de KPI certifiés, et l'exploration partira dans un autre outil (Snowflake Intelligence, Hex, un notebook).

Mais **tel quel, `<source-view>` dans le HTML exécuté par le frame est la mauvaise forme**. Elle casse la promesse centrale du projet : « no generated query runs on your server » (security.md, CHANGELOG, analyse stratégique §2 et §5). Elle ouvre aussi un canal d'exfiltration et de coût côté entrepôt, que l'iframe ne couvre pas.

**Recommandation : oui, sous une forme précise** (révisée après l'idée de la table matérialisée, §11).

1. **Une seule balise, `<source-view>`.** La requête de la vue reste dans la sortie du modèle, côté serveur. Le serveur l'extrait du HTML avant tout affichage (ou la reçoit par un outil), la vérifie (sqlglot, une seule requête `SELECT`, liste blanche de tables) et l'enregistre pour ce dashboard. **Le frame n'envoie jamais de SQL de vue** : il envoie `table="ma_vue"` et des expressions, comme aujourd'hui.
2. **Pour les composants et la couche moteur, la vue est une table.** Le serveur résout le nom logique en une *relation* physique ; tout le reste (compilation, `plan`/`compose`, filtres, comparaisons) ignore d'où vient la table (§2.5).
3. **Stratégie d'exécution choisie par le Host, pas par le modèle.** Par défaut sur un entrepôt : **matérialisation** dans un schéma dédié, sous un nom haché (SQL normalisé + dialecte + périmètre de droits du viewer), en `CREATE TABLE IF NOT EXISTS … AS SELECT`, avec expiration (§11). La requête complexe tourne une fois ; les composants interrogent une petite table. En option : vue inline en CTE (DuckDB, Postgres, vues bon marché) et extraction vers DuckDB pour l'interactivité.
4. Opt-in explicite du moteur, via les capabilities. Marquage visuel « exploratoire » des composants. Pas de mélange avec les mesures certifiées dans une même requête.

Taille totale réaliste : de 4 à 6 semaines-personne pour les phases 1 et 2, plus l'évaluation. Détail au §10.

---

## 1. Ce qui existe aujourd'hui

### 1.1 `<source-view>` : page statique seulement

- `src/components/source_tables.js` : l'élément lit son `textContent` (le SQL), le vide, puis appelle `dashboard.registerSource({ name, sql, dateColumn })`.
- `src/connectors/duckdb-wasm.js` : `registerSource` appelle `createView(name, sql)`, qui exécute `create or replace view <name> as <sql>` dans DuckDB-WASM, **dans le navigateur, sans aucune vérification** (normal : en page statique, l'auteur est le propriétaire de la page). Une vue s'interroge en `table="name"` (le mode table, via `compileSQL`) ou comme requête nommée (`dashboard.query('name')`, qui fait `select * from name`). Les capabilities du connecteur listent les vues dans `tables` avec leurs colonnes, `dialect: 'duckdb'`.
- `src/manifest.js` : `'source-view': { kind: 'source', sandbox: 'refused', content: 'sql', attributes: { name, 'date-column' } }`. Le JSON (`dashboard_json.js`) le traite comme du texte (`TEXT_CONTENT`).
- Docs : `static-page.md` (« A SQL view prepares the data once for several components »), `api.md` (`registerSource`, requêtes nommées, code `not-allowed-in-sandbox`).
- Mesure d'usage (`docs/todo/grammar-reduction.md`) : 300 caractères dans la référence, **0 usage par les modèles**. « The sources and the explore tags are for pages written by hand, which a sandboxed dashboard refuses. »

### 1.2 Le refus dans le bac à sable : pourquoi

Il y a deux refus distincts, aux raisons différentes.

**a) `<source-table>`, `<source-view>`, `<source-api>` → `not-allowed-in-sandbox`**

Ce refus est apparu avec le validateur (1b7b4b0, #12, puis le port Python 1794dcd, #71). Le message en donne la raison : « does not work in a sandboxed dashboard: the frame has no network, its data comes from the Host ». C'est une raison **technique** avant d'être une raison de sécurité :

- dans le frame, `bi-components.js` lit le marqueur posé par `embedDashboard` et **ne démarre jamais DuckDB-WASM** (security.md, « The marker says where the components run ») ;
- la CSP du frame (`connect-src 'none'`) interdit de télécharger DuckDB-WASM ou un fichier ;
- les éléments `source-*` ne sont même pas définis dans le frame (commentaire en tête de `source_tables.js`).

Une `<source-view>` dans le frame n'aurait donc nulle part où s'exécuter. Le refus ne dit pas « le SQL de vue est dangereux ». Il dit « ici, il n'y a pas de moteur ».

**b) `where` → `not-allowed-in-sandbox`**

C'est un refus de **sécurité et de positionnement**. Dans `host-bridge.js` (`sanitizeSpec`) : `fail('Raw "where" clauses are not allowed from an iframe')`, avec le commentaire du validateur « free SQL from an untrusted page ». `checkTableSpec` et `validateTableSpec` le refusent aussi. Ce refus date du port Python et de l'organisation par setups (3977aff, 0e1c3a8). Une condition `where` n'est pourtant qu'une expression, que `checkExpression` saurait vérifier. Le refus tient à deux choses : (1) les filtres et `sum(case when …)` couvrent le besoin ; (2) la doctrine selon laquelle le frame envoie des noms, des valeurs et, au mieux, **des expressions isolées, jamais une requête ni une clause**.

**c) La doctrine générale**

Elle tient en trois phrases de `security.md` :

- « The browser isolates the code. »
- « **No generated query runs on your server.** The frame sends names, values and, if your engine accepts them, single SQL expressions. Your engine writes the query. »
- « Your engine decides what is answered. »

L'analyse stratégique (§2, §5) en fait l'argument différenciant face aux « data agents » où « le LLM écrit du SQL ou du Python exécuté côté serveur ». Elle reformule déjà le message : « le LLM écrit des noms par défaut, des expressions quand vous l'autorisez, **jamais une requête** ».

**Ces raisons tiennent-elles encore ?**

- La raison technique (a) tombe si la vue est exécutée par le Host ou le serveur, et non par le frame.
- La raison de sécurité (b) **tient pour le frame à l'exécution** : un frame contrôlé par un auteur malveillant ne doit pas pouvoir pousser du SQL arbitraire. Elle **ne s'applique pas** à du SQL que le serveur reçoit du modèle, vérifie et enregistre avant de rendre le dashboard. Ce n'est pas le même canal.
- La doctrine (c) est une promesse produit. `<source-view>` la contredit littéralement (« jamais une requête »). Il faut la reformuler honnêtement, par exemple : « des noms par défaut ; des expressions ou une vue quand votre moteur l'autorise ; la vue est vérifiée et exécutée par votre serveur, sous un rôle en lecture seule, jamais envoyée par le dashboard ». Elle doit rester **opt-in**.
- Je recommande de **garder le refus de `where`**. Avec des vues, il devient encore moins utile : la vue filtre ce qu'elle veut.

### 1.3 Le mode table côté serveur aujourd'hui

- **Le contrat** (`schema/query-spec.schema.json`, `$defs/table`) : `{ mode: 'table', table, metrics, dimensions, breakdown, attributes, filters, date_range, date_column, sort_by, limit, date_granularity, bins, normalized }`. « The dialect is the one the engine names in its capabilities. »
- **Le Host** (`sanitizeSpec`) reconstruit le spec et appelle `checkTableSpec` : nom de table simple (`a`, `a.b`, `a.b.c`), une expression par champ, aucun mot interdit (`select`, `with`, `join`, `union`, `pivot`, `attach`, `pragma`, `current_user`…), aucune fonction hors `SAFE_WORDS`.
- **Le serveur** : `compile_sql` en Python (`python/src/bi_components/sql.py`), port caractère pour caractère de `compileSQL` (`src/connectors/sql_compiler.js`), testé sur les mêmes fixtures. Avec `pip install "bi-components[sqlglot]"` :
  - `check="ast"` vérifie chaque expression sur l'arbre (`syntax_tree.py`, `validate_expression_tree`) : colonnes de la table, littéraux, opérateurs, fonctions de la liste ; refus des sous-requêtes, fenêtres, lambdas, JSON, index ;
  - `check_statement` relit la requête produite (une seule requête `SELECT`, aucune autre table que celle de la requête et les CTE internes `__by__`, `__breakdown__`, `__groups__`) ;
  - `dialect="snowflake"` (ou `bigquery`, `postgres`) **réécrit la requête depuis l'arbre vérifié**. Les expressions restent écrites en DuckDB, « la langue de la bibliothèque ».
- **Les capabilities** (`src/capabilities.js`) ont déjà `dialect` et `tables: { name: [columns] }`, et `componentsReference` s'adapte aux `modes` (`accepted()` : `sources: !modes`, donc jamais de source quand un moteur répond).
- **Le playground** est en mode sémantique seulement (measures.yaml sur DuckDB, ou MetricFlow). La sécurité par ligne passe par `row_level_filters` : des filtres sur des **dimensions** (`country`) ajoutés par le moteur.
- **Le fichier de mesures** accepte déjà `sql:` au lieu de `table:` (`measures.py`, l. 283 : `self.source = f"({sql}) as source"`). C'est exactement une vue en sous-requête, mais **écrite par le propriétaire du moteur**. Le mécanisme de composition existe donc déjà ; ce qui change, c'est l'auteur de la vue.

### 1.4 Constat annexe (bug probable)

`sanitizeSpec` (JS) et `validate_spec` (Python) **ne recopient pas `date_column`** dans un spec de mode table. Vérifié : un `date_column: 'order_date'` envoyé par le frame disparaît du spec nettoyé, alors que le schéma du contrat le décrit et que `checkTableSpec` prévoit de le vérifier. Dans le bac à sable, un `date-column` posé sur un composant est donc ignoré sans erreur. Le Host doit connaître la colonne de date par table (`date_columns`). C'est sans doute volontaire (le Host connaît ses tables), mais ce n'est ni documenté ni signalé par le validateur. Pour les vues, ce point compte : la colonne de date doit venir de l'enregistrement de la vue côté serveur (son `date-column`), pas du frame.

---

## 2. Où s'exécute le SQL de la vue, et comment il se compose

### 2.1 Le canal : qui transporte le SQL ?

| Option | Le SQL voyage… | Avis |
|---|---|---|
| A. Le frame envoie le SQL (nouveau message `REGISTER_VIEW`, ou `mode: 'view'`) | du frame au Host, à l'exécution | **Non.** Un dashboard sauvegardé et rouvert, ou un viewer avec les devtools, peut envoyer n'importe quel SQL. C'est exactement ce que le refus de `where` empêche. |
| B. Le serveur extrait les `<source-view>` de la sortie du modèle, avant le rendu | du modèle au serveur, dans `Conversation.ask` | **Oui.** Même grammaire que la page statique, même validateur, boucle de correction existante. Le frame ne connaît que le nom. |
| C. Le modèle appelle un outil serveur `create_view(name, sql, date_column)` avant d'écrire le HTML | du modèle au serveur, par tool call | **Oui aussi**, et c'est plus propre pour le MCP (`bi-components mcp`, MCP Apps). La réponse de l'outil donne au modèle les colonnes de sortie et le coût estimé, pour corriger tout de suite. |

B et C sont deux habillages du même mécanisme serveur : un **registre de vues** par dashboard (ou par conversation). Je recommande de construire le registre une fois et d'offrir les deux entrées. B sert au chemin « le modèle écrit du HTML » (`Conversation`, playground). C sert aux agents à outils (MCP, A2UI). Avec B, le serveur peut **retirer** les `<source-view>` du HTML avant `embedDashboard` (le frame ne les définit pas de toute façon) ou les laisser, inertes, pour l'onglet « Code ».

**Liaison au dashboard.** Le registre est indexé par l'identifiant du dashboard que le serveur a validé et stocké, éventuellement avec un hash du HTML. Une requête `{ mode: 'table', table: 'top_stores' }` arrive avec cet identifiant (le Host le connaît ; le frame n'a pas à le fournir). Un viewer qui forge un autre identifiant n'obtient que les vues d'un dashboard qu'il a le droit d'ouvrir, exécutées avec ses propres droits. C'est acceptable.

### 2.2 Exécution : CTE à chaque requête, ou matérialisation

**Mode « pushdown » (CTE).** Pour chaque requête du frame : `with <vue> as (<sql de la vue>) <requête compilée from <vue>>`.

- `compile_sql` écrit `from <table>` : il suffit d'envelopper. Avec sqlglot, on parse la vue dans le dialecte de l'entrepôt, la requête compilée en DuckDB transpilée vers ce dialecte, puis on attache la CTE à l'arbre (`exp.With`). Les CTE internes du breakdown (`__by__`…) cohabitent, à condition d'interdire ces noms pour une vue. La vue elle-même peut avoir des CTE : sqlglot sait les imbriquer, ou on les remonte en tête.
- Avantages : sans état, toujours frais, la sécurité de l'entrepôt s'applique à chaque requête avec l'identité du moment.
- Inconvénients : **chaque composant réexécute la vue** (§4). Le filtre de période s'applique *après* la vue : les fenêtres et agrégats de la vue bloquent souvent la poussée du prédicat jusqu'aux partitions. Résultat, des scans complets.

**Mode « extraire puis explorer »** (mon premier choix par défaut ; désormais un accélérateur optionnel, la matérialisation dans l'entrepôt du §11 prenant la place par défaut). La vue est exécutée une fois (plafond de lignes et d'octets, timeout). Le résultat (Arrow) est chargé dans un DuckDB côté serveur, par conversation ou par dashboard, avec un TTL. Toutes les requêtes en mode table de ce dashboard s'exécutent sur DuckDB avec le `compile_sql` actuel, **sans transpilation**.

- Coût : une exécution par vue et par rafraîchissement, quel que soit le nombre de composants, de clics, de comparaisons ou de sparklines.
- Latence : de quelques secondes au premier chargement, puis quelques millisecondes. C'est décisif dans un chat.
- Les clics et la période ne touchent plus l'entrepôt. **La vue ne doit donc pas filtrer la période elle-même** : elle couvre l'historique utile (par exemple 25 mois pour permettre `yoy`), et le filtre de période s'applique dans DuckDB. Le plafond de lignes force le modèle à agréger raisonnablement (par jour × magasin, pas par ticket). C'est une bonne discipline.
- Limites : la fraîcheur (acceptable dans une session de chat ; bouton « rafraîchir »), la mémoire du serveur (plafond de 1 à 5 M de lignes ou de 200 à 500 Mo par vue), et les vues réellement volumineuses (au niveau du ticket sur une année), qui exigent le pushdown.
- Le playground et `DuckDBEngine` utilisent déjà DuckDB côté serveur : l'infrastructure est là.

**Table matérialisée sur l'entrepôt** : analysée en détail au §11, et recommandée par défaut.

### 2.3 Dialectes

- **Le SQL de la vue est écrit dans le dialecte de l'entrepôt**, annoncé par `capabilities.dialect` (le champ existe déjà ; aucun attribut `dialect` sur la balise : le modèle ne choisit pas l'entrepôt). Les modèles écrivent bien mieux le Snowflake natif (`QUALIFY`, `FLATTEN`, `DATEADD`) ou le BigQuery natif (`UNNEST`, `DATE_TRUNC(date, MONTH)`, `SAFE_DIVIDE`) qu'un DuckDB à transpiler. L'équipe data relit aussi plus facilement du natif.
- **Les expressions des composants restent en DuckDB**, le contrat actuel (« a dashboard does not change with the database »). En mode extraction, c'est même exactement le bon dialecte. En mode pushdown, `compile_sql(..., dialect=...)` les transpile déjà.
- Le prix : **deux dialectes dans le même dashboard** quand l'entrepôt n'est pas DuckDB. Le modèle doit l'avoir compris (« dans `<source-view>`, Snowflake ; dans `measure=`, DuckDB »). Avec le mode extraction, on peut l'expliquer simplement : « la vue est exécutée par l'entrepôt, puis les composants calculent sur son résultat ». Il faudra un cas d'évaluation dédié aux confusions (`DATEADD` dans un `measure`, `strftime` dans la vue).
- **Postgres** : même schéma, avec `statement_timeout` et `default_transaction_read_only`. **DuckDB** (moteur local ou MotherDuck) : cas trivial, les deux dialectes coïncident.
- **sqlglot** gère `snowflake`, `bigquery`, `postgres`, `duckdb`, `databricks`, `redshift`. Mais le parse d'un SQL de vue arbitraire est bien plus exigeant que celui d'une expression : constructions récentes non reconnues, et risque de **lecture divergente** (sqlglot lit une chose, l'entrepôt en exécute une autre, le problème que `syntax_tree.py` traite déjà pour DuckDB avec `_read_alike`). Deux parades : refuser ce que sqlglot ne parse pas (erreur renvoyée au modèle, qui réécrit), et **exécuter le SQL régénéré depuis l'arbre vérifié** plutôt que le texte du modèle, comme `check_statement` le fait pour `dialect != duckdb`. Ce second point coûte parfois de petites différences de sens à l'aller-retour ; à mesurer sur un corpus.

### 2.4 Colonne de date, période, comparaisons

- `<source-view name="…" date-column="order_date">` : l'attribut existe déjà. Le registre le stocke et l'utilise comme `date_columns[name]` pour `compile_sql`. C'est la seule source de vérité, puisque `sanitizeSpec` ignore le `date_column` du frame (§1.4).
- La période (`date_range`) devient `cast(order_date as date) between …` sur la sortie de la vue. Les comparaisons en mode table ne passent pas par `period_comparison_method` : `score_cards.js` envoie **la même requête sur la période précédente** (`previousRange`), donc `prev_period` et `yoy` fonctionnent sur une vue sans rien ajouter. En pushdown, cela fait **une réexécution de plus de la vue** par score card. En extraction, c'est gratuit.
- Les pièges à documenter pour le modèle :
  - une vue agrégée au mois (`date_trunc('month', …) as month`, `date-column="month"`) avec une période au jour donne des mois partiels comptés en entier ;
  - une vue qui contient déjà un filtre de période fige la comparaison (`yoy` vide) ;
  - les fenêtres (cumul, `lag`) dans la vue sont calculées **avant** le filtre de période : c'est souvent le sens voulu (le `lag` voit l'historique), mais pas toujours.
- Les comparaisons propres au moteur (4-4-5, `comparable`, calendrier fiscal du réseau de distribution) **ne s'appliquent pas** à une vue : `capabilities.comparisons` vaut pour le mode sémantique. Le validateur doit refuser `compare="comparable"` sur `table=` d'une vue ; la référence doit le dire. C'est une frontière nette, et une bonne raison de marquer « exploratoire ».

---

### 2.5 « La vue n'est qu'une table » : le cadrage par la couche moteur (#86)

La couche partagée vient d'être fusionnée (`src/connectors/engine_layer.js`, `bi_components/engine_layer.py`, guide `docs/guides/engines.md`). `plan_queries(spec, engine)` transforme une requête des composants en requêtes simples (mesures, dimensions, un grain, une période, des filtres, un ordre, une limite). `compose_answer(plan, rows)` en fait la réponse : comparaisons jointes, semaines de l'an passé regroupées depuis les jours, bins, ordre, `meta`. Le connecteur n'a qu'à traduire une requête simple en lignes (`run`).

**Le cadrage est le bon**, à condition de le poser au bon étage : celui de la **relation**, sous `run`.

- Les composants envoient `table="top_stores"`. Ils ne savent pas, et ne doivent pas savoir, s'il s'agit d'une table de base, d'une vue inline ou d'une table matérialisée.
- Le serveur résout `top_stores` (nom logique, par dashboard) en une relation physique : `analytics.orders` (table exposée), `(<sql vérifié>) as top_stores` (CTE ou sous-requête), ou `bic_tmp.v_3f9a…` (table matérialisée, §11). C'est l'unique point où la vue existe.
- Au-dessus, rien ne change : `compile_sql` écrit `from <relation>` ; la couche moteur planifie et compose comme pour toute table ; les filtres de clic, la période et les comparaisons s'appliquent à la sortie de la vue.

Ce que la relation doit fournir, et qu'une table de base fournit déjà :

| Propriété | Table de base | Vue / table matérialisée |
|---|---|---|
| Colonnes (pour `applicable_filters`, `validate_table_spec`) | `capabilities.tables` | Colonnes de sortie données par le dry run ou la création |
| Colonne de date | `date_columns` | `date-column` de la `<source-view>`, stocké au registre (le frame ne peut pas la donner, §1.4) |
| Droits du viewer | Filtres du moteur ou politiques de l'entrepôt | Appliqués **à la création** (périmètre dans la clé, §11) ou par réécriture des tables de base |
| Coût | Connu de l'équipe data | À plafonner (§4) |

Deux nuances, à dire franchement :

1. **La couche moteur sert aujourd'hui le mode sémantique** (mesures par nom, avec leurs `parts`). Le mode table n'y passe pas : `compile_sql` compile directement, et les comparaisons d'une score card en mode table sont deux requêtes envoyées par le composant (`previousRange` dans `score_cards.js`). Dire « la couche moteur s'applique à la vue comme à une table », c'est donc dire « la vue s'applique au mode table comme une table », ce qui est vrai sans rien changer. Si le mode table passe un jour par `plan`/`compose` (en déduisant les `parts` des expressions : `sum`/`count` → `add: sum`, `min`/`max`, `count(distinct)` et `avg` → `None`), les vues en profitent sans travail de plus. C'est un argument pour ce chantier, pas un prérequis.
2. **Une vue peut aussi devenir un petit moteur sémantique.** C'est l'idée du fichier de mesures, qui accepte `sql:` à la place de `table:`. Une vue enregistrée avec quelques mesures nommées (`{ revenue: sum(revenue), parts: add }`) répondrait en mode sémantique, avec les comparaisons de la couche moteur. C'est tentant, mais c'est faire écrire un mini-modèle sémantique au modèle de langage, et donc brouiller la frontière certifié / exploratoire. **À ne pas faire** : la vue reste en mode table, avec des expressions.

## 3. Sécurité

### 3.1 Ce qui ne change pas

L'iframe (`sandbox="allow-scripts"`, CSP sans réseau, frame imbriqué `frame-src 'none'`) continue d'empêcher le code généré de lire l'application ou d'envoyer des données dehors. Une vue ne donne au frame **aucune** capacité réseau nouvelle : il reçoit toujours des lignes via le Host.

### 3.2 Ce qui change : le SQL du modèle s'exécute sur l'entrepôt

Le modèle de menace de `security.md` reste valable : « a malicious author writes a dashboard, another person opens it ; the dashboard runs with the rights of the person looking at it ». Ce qui s'élargit :

1. **L'étendue de ce qui est interrogeable.** Avant : le dictionnaire (mesures et dimensions) et les tables exposées en mode table, colonne par colonne. Après : tout ce que la vue peut lire. Il faut donc une **liste blanche de tables** (idéalement les marts certifiés, pas le brut), vérifiée sur l'arbre : chaque `exp.Table` du SQL doit être dans `capabilities.tables` (ou une liste dédiée `views.tables`), et tout le reste est refusé (fonctions-tables, `@stage`, `RESULT_SCAN`, `INFORMATION_SCHEMA`, `EXTERNAL_QUERY`, `READ_PARQUET`, `TABLE(...)`).
2. **Une exfiltration par l'entrepôt, que l'iframe ne voit pas.** Une requête `SELECT` peut appeler une *external function* Snowflake ou une UDF avec *external access integration* (appel HTTP sortant avec les données en argument), une *remote function* BigQuery, `EXTERNAL_QUERY`, ou `dblink` sous Postgres. **C'est le risque nouveau le plus sérieux** : l'auteur malveillant envoie les données du viewer vers son serveur, par l'entrepôt. Parades, en couches :
   - **un rôle sans `USAGE` sur aucune intégration, external function ou UDF non vérifiée** (la vraie barrière, côté entrepôt) ;
   - dans sqlglot, une liste de fonctions autorisées ou au minimum une liste de refus (`system$*`, fonctions inconnues `exp.Anonymous` hors liste, UDF qualifiées `db.schema.fn`) ;
   - la journalisation des requêtes de vue.
3. **Les écritures.** Une seule requête `SELECT` (CTE et `UNION` admis), vérifiée par le parseur : `len(parse()) == 1` et racine `exp.Select`/`exp.Union`/`exp.With→Select`, ni `INSERT`, `MERGE`, `CALL`, `COPY INTO`, `EXPORT DATA`, `CREATE`, ni `SET`/`USE`. **Et** un rôle en lecture seule, plus une transaction en lecture seule sous Postgres. Le parseur seul ne suffit jamais (lecture divergente) ; le rôle seul ne suffit pas contre le coût ni contre l'exfiltration par les fonctions.
4. **La sécurité par ligne.** C'est le point le plus délicat.
   - Aujourd'hui (playground, `restrict_filters`), la sécurité s'applique par des **filtres sur des dimensions** ajoutés par le moteur. Sur une vue, cela ne marche plus : la colonne `country` peut avoir disparu (agrégation), être renommée, ou être filtrée *après* une fenêtre qui a déjà vu toutes les lignes.
   - **Option 1, la meilleure** : l'entrepôt applique ses propres politiques (row access policies Snowflake, row-level security BigQuery, RLS Postgres) avec **l'identité du viewer** (OAuth par utilisateur vers Snowflake ou BigQuery, ou rôle secondaire par viewer). C'est ce qu'il faut viser chez un client comme le grand réseau de distribution.
   - **Option 2** : le serveur **réécrit chaque référence de table** de la vue en sous-requête filtrée (`orders` devient `(select * from orders where country in (…)) as orders`) avec sqlglot, avant exécution. C'est faisable et testable, mais il faut que chaque table listée déclare ses colonnes de sécurité.
   - **Interdit** : exécuter la vue avec un compte de service global et filtrer ensuite.
   - **En mode extraction**, l'extrait est **par viewer** (clé de cache = identité ou ensemble de droits) : jamais partagé entre deux viewers aux droits différents.
5. **Pas de secret dans la page.** Rien ne change : les identifiants de l'entrepôt restent côté serveur, et le frame ne voit que des noms. Le SQL de la vue n'a pas besoin d'atteindre le frame. Si on le laisse dans le HTML pour l'affichage, il ne contient rien de secret, mais il révèle des noms de tables (acceptable : le viewer interne les voit dans le prompt).
6. **L'injection de prompt par les données.** Dans le bac à sable actuel, le modèle ne voit pas les lignes : le frame les affiche. Avec les vues, trois canaux apparaissent :
   - les **échantillons** que l'application donnerait au modèle pour écrire la vue (le schéma est hors périmètre de la bibliothèque, mais le risque existe) ;
   - les **messages d'erreur de l'entrepôt** renvoyés dans la boucle de correction (« Numeric value 'IGNORE PREVIOUS…' is not recognized ») ;
   - la **réponse de l'outil `create_view`** (colonnes et échantillon).

   Le risque reste modéré : le modèle ne peut produire qu'un HTML vérifié et une vue vérifiée, sous les mêmes barrières. Mais une donnée hostile pourrait lui faire écrire une vue d'exfiltration, que les parades du point 2 arrêtent. Il faut traiter ces textes comme non fiables : tronquer, ne pas inclure d'échantillons de colonnes libres (commentaires clients, libellés), et préférer des statistiques (distinct count, min/max) pour celles-là.
7. **Le déni de service et le coût**, dans les mêmes termes : un produit cartésien écrit par erreur ou par malveillance coûte de l'argent réel. Voir §4. C'est le risque le plus probable au quotidien, loin devant l'attaque.

### 3.3 Bilan

Avec un rôle en lecture seule sans intégrations, une liste blanche de tables vérifiée sur l'arbre, une seule requête `SELECT`, l'identité du viewer (ou la réécriture des tables pour la sécurité par ligne), des plafonds de coût et le SQL qui ne passe jamais par le frame, le risque résiduel est comparable à celui du mode table actuel. Il reste deux écarts : le coût, et la confiance qu'on accorde au parseur sur les dialectes d'entrepôt. Sans ces conditions, **ne pas le faire**.

---

## 4. Coût et performance

**Le multiplicateur en pushdown.** Un dashboard typique de modèle, c'est 4 score cards (chacune requête + période précédente + sparkline, soit 3 requêtes), 2 graphiques et une table, donc environ 15 requêtes au rendu. Chaque clic de filtre ou changement de période en relance autant. Avec une vue en CTE, **chaque requête réexécute la vue entière**.

- BigQuery à la demande (environ 6,25 $/To) : une vue qui scanne 50 Go coûte environ 0,30 $ par requête, soit environ 4,50 $ par rendu, et autant par clic.
- Snowflake : chaque requête occupe le warehouse ; 15 requêtes concurrentes sur un XS font la queue. Le cache de résultats (24 h, texte identique, données inchangées, même rôle) aide pour les rechargements, pas pour les clics (le texte change).
- Le cache BigQuery fonctionne aussi au texte identique, et ne s'applique pas, sauf erreur de ma part, aux tables avec row-level security : à vérifier.

**En extraction :** une exécution de la vue par dashboard et par viewer (même 50 Go, 0,30 $), puis zéro.

**Plafonds indispensables (configuration du Host ou du moteur) :**

- BigQuery : `maximumBytesBilled` par requête (le job échoue au-delà, sans facturation), **dry run** avant exécution (il donne les octets estimés **et le schéma de sortie**, utiles pour le validateur et pour la réponse au modèle), quotas personnalisés par utilisateur et par jour, réservation dédiée éventuelle.
- Snowflake : un **warehouse dédié au bac à sable** (XS ou S, `AUTO_SUSPEND` court), `STATEMENT_TIMEOUT_IN_SECONDS` et `STATEMENT_QUEUED_TIMEOUT_IN_SECONDS` sur ce warehouse ou ce rôle, **resource monitor** avec quota de crédits et suspension. `EXPLAIN` donne une estimation grossière.
- Postgres : `statement_timeout`, `work_mem`, une réplique en lecture.
- Côté bibliothèque : `maxPendingQueries` vaut 200 par défaut, trop pour un entrepôt (de 8 à 16 recommandés en pushdown). `maxLimit` (10 000) borne les lignes rendues, pas les lignes scannées. Il faut un plafond de lignes d'extraction et une taille maximale du SQL de vue (par exemple 10 Ko), avec au plus 3 à 5 vues par dashboard.
- Un cache côté Host, indexé par (droits du viewer, SQL normalisé de la vue, requête compilée), avec un TTL de quelques minutes.

**Latence dans un chat.**

- Reprise d'un warehouse Snowflake suspendu : 1 à 5 s.
- Requête BigQuery : environ 1 à 3 s au minimum, même petite.
- En pushdown, 15 requêtes en parallèle sur un XS, c'est 5 à 20 s avant que tout s'affiche, puis autant à chaque clic. C'est rédhibitoire pour l'interaction.
- En extraction : 3 à 20 s au premier rendu (à afficher : « exécution de la vue… », par composant), puis environ 10 ms par interaction.

**L'extraction est le choix évident pour un chat.**

---

## 5. Certifié et exploratoire

C'est l'enjeu de gouvernance, et l'argument « vos définitions restent les vôtres » du positionnement.

- **Deux langages, déjà distincts dans la grammaire** : sans `table=`, des mesures nommées (certifiées, celles du moteur) ; avec `table="ma_vue"`, des expressions sur une vue écrite par le modèle (exploratoires). La distinction existe ; il faut la **rendre visible**.
- **Le marquage dans la réponse** : le moteur renvoie `meta.certified: false` (ou `meta.source: { kind: 'view', name }`) dans `answer.schema.json`. Les composants affichent un discret badge « Exploratoire » (ou « Calcul ad hoc ») et une infobulle avec la vue ; l'export Excel et l'impression le reprennent. Il faut un libellé i18n et un mode « tout certifié » vérifiable par le Host (refus du mode table).
- **Deux sources dans un dashboard** : oui, et c'est le cas d'usage principal (« les KPI certifiés en haut, l'analyse ad hoc en dessous »). Les filtres sont partagés **par nom de colonne** : un clic sur `country` filtre les deux. Si la vue appelle `country` le pays de livraison et le moteur le pays du magasin, le filtre est faux en silence. Il faut une consigne au modèle (garder les noms des dimensions du dictionnaire pour les mêmes notions, sinon renommer) et un avertissement du validateur quand une colonne de vue porte le nom d'une dimension du dictionnaire sans en être la reprise (difficile à détecter ; peut-être seulement de la documentation).
- **Joindre une vue et des mesures du moteur dans une même requête : non.** Le mode sémantique et le mode table restent des requêtes séparées. L'analyse stratégique classe « une expression SQL qui utilise une mesure » comme « à étudier si l'usage le demande ». Une vue qui recalcule « le chiffre d'affaires » à sa façon, affichée à côté du CA certifié, est le vrai risque métier : deux chiffres différents sous le même nom. Parades :
  - la consigne au modèle (« ne pas recalculer une mesure du dictionnaire dans une vue ; utiliser la mesure ») ;
  - le badge ;
  - à terme, permettre à la vue de lire les **datasets certifiés** du moteur (marts dbt, vues sémantiques Snowflake via `SEMANTIC_VIEW(...)`) plutôt que le brut, pour explorer au-dessus des définitions.
- **Promotion** : une vue qui sert souvent devient une requête nommée, une mesure ou un modèle dbt, écrit par l'équipe data. Le registre de vues, journalisé, est la source de ces candidats : c'est un argument produit (« vos utilisateurs vous montrent quelles mesures manquent »).

---

## 6. Qualité du modèle

**Le schéma n'est pas le problème de BI Components.** Le modèle n'écrit pas un SQL d'entrepôt correct sans connaître les tables, les colonnes, le grain et les jointures. Mais c'est l'affaire de l'agent qui écrit le SQL et de l'application qui l'outille (catalogue, introspection, documentation dbt). Ce point est hors périmètre ; je ne le développe pas. La bibliothèque doit seulement :

- ne pas gonfler la référence des balises (`REFERENCE_BUDGET`, 16 800 caractères) : quelques lignes sur `<source-view>` et le dialecte, rien sur le schéma ;
- renvoyer de **bonnes erreurs** dans la boucle de correction existante (`Conversation.ask`, `correction_message`). Pour chaque vue : le parse sqlglot, la liste blanche, puis le dry run (BigQuery) ou un `EXPLAIN` ou un `LIMIT 0` (Snowflake, Postgres), qui donnent l'erreur précise, les **colonnes de sortie** (pour valider ensuite les `measure=`/`by=` sur `table="ma_vue"` avec `validateTableSpec`) et les **octets estimés** (refus avant exécution). C'est du ressort du registre de vues, pas du schéma.

**Les cas d'évaluation à ajouter** (la grammaire est gelée : « no new tag, attribute or value without an evaluation case that needs it » ; ici on ne crée pas de balise, mais on change son statut dans le bac à sable, donc il faut des cas) :

- un niveau `explore` d'environ 10 à 15 questions hors dictionnaire : rétention par cohorte, top N par groupe (`QUALIFY row_number()`), part dans une fenêtre glissante, délai entre premier et deuxième achat, panier contenant X, écart à la moyenne mobile, produits jamais vendus ;
- des **cas négatifs** : une question couverte par une mesure certifiée (il faut **ne pas** écrire de vue) ; une vue qui recalcule le CA (à refuser ou signaler) ; une demande de données hors liste blanche ; une vue qui filtre la période (avertissement) ; la confusion des dialectes ;
- la **notation par exécution**, pas par texte. Les évaluations actuelles comparent les requêtes attendues (`expect.queries`), ce qui ne marche pas pour du SQL libre. Il faut exécuter vue et composants sur une base DuckDB de fixtures (`orders.csv`, plus deux ou trois tables pour avoir des jointures) et comparer les lignes affichées. C'est un chantier d'outillage des évaluations en soi.

---

## 7. Changements de grammaire et de contrat

| Élément | Changement |
|---|---|
| `manifest.js`, `source-view` | `sandbox: 'refused'` devient une valeur nouvelle (par exemple `'engine'` : refusé sauf si le moteur l'accepte). La description reste à deux visages : « Static page: … » ou « Sandbox: a SELECT in the dialect of your warehouse, run by the server ». Attributs : `name`, `date-column`, rien d'autre. **Pas de `dialect`** (il vient des capabilities). Peut-être `description` plus tard, pour l'infobulle « exploratoire » ; pas en phase 1. |
| Capabilities (`capabilities.js`, `answer.schema.json`) | Un champ `views` : `{ dialect?, tables: { name: [columns] } | true, max_rows, max_views, execution: 'extract' | 'pushdown' }`. Plutôt qu'un mode `'view'` dans `modes` : une vue n'est pas un mode de requête, c'est une source, et les composants l'interrogent en mode `table`. `checkCapabilities` le vérifie. Le mode `table` doit être dans `modes`. |
| `componentsReference` (JS) et `components_reference` (Python) | `accepted()` : `sources: !modes` devient `sources: !modes`, plus `views: Boolean(capabilities?.views)`. Avec `views`, la référence montre `<source-view>` et les attributs du mode table, avec une ligne sur le dialecte. Environ +300 à 500 caractères : on reste sous `REFERENCE_BUDGET`. Le schéma vient de `dictionary_text` (étendu aux tables et colonnes de `views.tables`). |
| Validateurs JS et Python | `not-allowed-in-sandbox` pour `source-view` devient conditionnel à `capabilities.views`. `source-table` et `source-api` restent refusés. `where` reste refusé. Nouveaux contrôles : nom unique (sans collision avec une table du moteur ni avec `__by__`…), `table="x"` doit désigner une vue déclarée ou une table exposée, `date-column` présent si un composant fait une série temporelle ou une comparaison (le code `missing-date-column` le gère déjà via les sources), `compare=` limité aux méthodes génériques sur une vue. **Le SQL de la vue n'est vérifié qu'en Python avec sqlglot** (nouvelle fonction `check_view(sql, dialect, tables)` dans `syntax_tree.py`) ; le JS fait des contrôles de forme (non vide, taille, pas de `;` en dehors des chaînes). Le serveur reste l'autorité. |
| Host (`host-bridge.js`) | Rien côté frame : les requêtes restent en mode `table`. Seule la recommandation sur `maxPendingQueries` change. Optionnel : une aide `extractViews(html)` (JS) / `extract_views(html)` (Python) qui renvoie `{ html_sans_vues, views: [{ name, sql, date_column }] }`. |
| Python (`bi_components`) | Un `ViewRegistry` (enregistrement, vérification, dry run via un connecteur fourni par l'application, extraction vers DuckDB, TTL, clé de droits) ; l'intégration dans `Conversation` (vérifier les vues dans la boucle de correction) ; `compile_sql` inchangé en mode extraction, et `with_view(sql_compilé, vue, dialect)` en pushdown. Les connecteurs d'entrepôt restent **à l'application** (pas de dépendance Snowflake ou BigQuery dans le paquet), via une interface `run(sql) -> Arrow` et `dry_run(sql) -> {columns, bytes}`. |
| Catalogues A2UI / json-render / Markdoc | Ils excluent déjà les sources (« They belong to the application »). **À garder ainsi en phase 1.** Ces agents passent par des outils : l'option C (`create_view`) est la bonne entrée pour eux, et le composant référence ensuite `table="ma_vue"` (à rendre possible dans les catalogues, qui excluent aujourd'hui `table` : « Named measures only »). Plus tard. |
| JSON (`dashboard_json.js`) | `source-view` est déjà du `TEXT_CONTENT` : rien à faire. |
| Docs | `sandbox.md` (§4 : un quatrième usage, « Views written by the model »), `security.md` (reformuler « No generated query runs on your server » ; ajouter la menace de l'exfiltration par les fonctions d'entrepôt, le rôle en lecture seule, l'identité du viewer, les plafonds), `measures-and-sql.md` (« Which one, when »), `api.md` (le code d'erreur conditionnel), le guide du moteur (le registre et les connecteurs), le playground (une table de plus, un profil « explorateur »). |
| Contrat | `meta.certified` / `meta.source` dans `answer.schema.json`. Corriger ou documenter le `date_column` perdu (§1.4). |

---

## 8. Alternatives

| Alternative | Pour | Contre | Verdict |
|---|---|---|---|
| **Le moteur expose des datasets SQL ad hoc** (l'équipe data écrit des vues ou requêtes nommées ; le modèle les utilise en mode table) | Zéro SQL généré, la gouvernance totale ; le fichier de mesures fait déjà `sql:` | Ne couvre pas la question imprévue, qui est justement le besoin | À faire en tout cas : c'est la cible de la « promotion ». Ce n'est pas une alternative. |
| **L'API SQL de Cube** (protocole Postgres, `MEASURE()`, post-traitement : sous-requêtes et une partie des fenêtres au-dessus des cubes) | Explore **au-dessus** des mesures certifiées : le meilleur des deux mondes | Réservé à Cube ; le post-traitement est partiel et à valider ; reste du SQL libre (mêmes contrôles) | Excellente cible du mode pushdown pour un client Cube : la vue s'écrit en SQL Cube, le registre l'exécute. À citer comme variante. |
| **Les saved queries de dbt SL** | Certifiées, réutilisables | Prédéfinies ; aucune jointure ou fenêtre ad hoc ; l'API JDBC n'accepte que des requêtes sur métriques | Équivalent des requêtes nommées. Ne répond pas au besoin. |
| **Les vues sémantiques Snowflake** (`SEMANTIC_VIEW(...)` utilisable dans un `SELECT`) | Une vue du modèle peut partir des métriques certifiées dans Snowflake | Spécifique à Snowflake, encore jeune | Bonne raison de ne pas interdire les fonctions-tables en bloc : à autoriser nommément quand le cas se présente. |
| **Le modèle écrit le SQL côté serveur via un outil** (`create_view`), jamais dans le HTML | Canal propre ; réponse immédiate (colonnes, coût, échantillon) ; marche pour MCP, A2UI et json-render | Demande un modèle à outils ; deux étapes | **Recommandé**, avec l'entrée HTML (B) comme second habillage du même registre. |
| **Le frame envoie le SQL** (`REGISTER_VIEW`) | Le plus simple à coder | Casse la frontière ; un dashboard rejoué ou des devtools suffisent à injecter n'importe quel SQL | **Non.** |
| **Laisser l'exploration à un autre outil** (Snowflake Intelligence, Hex, notebook) | Rien à faire | L'utilisateur quitte le produit au moment où il devient intéressant ; les deux mondes divergent | C'est le statu quo. Il coûte de plus en plus cher, d'où l'intuition de l'utilisateur. |

---

## 9. Avis franc

- **Oui, cela deviendra indispensable** pour un produit de « chat avec ses données » crédible. Le plafond actuel (mesures, dimensions, expressions sur une table) est trop bas pour les questions d'analyste, et les concurrents directs (data agents des plateformes) écrivent déjà du SQL complet. Ce qui distinguera BI Components, ce n'est pas de l'interdire. C'est de le faire **dans le bon canal** (serveur, vérifié, lecture seule, identité du viewer, plafonné), **à côté** des mesures certifiées et **visiblement distinct** d'elles.
- **Le principal risque n'est pas l'attaque, c'est le coût, puis la confusion des chiffres.** Une vue qui recalcule le CA autrement, affichée à côté du CA certifié, fera plus de dégâts chez un grand réseau de distribution qu'une tentative d'injection. Le badge, la consigne et les évaluations négatives ne sont pas optionnels.
- **Le message de sécurité doit changer**, et il faut le faire avant de livrer, pas après. « No generated query runs on your server » devient faux pour les moteurs qui activent les vues. Le dire franchement renforce la crédibilité : opt-in, lecture seule, liste blanche, identité du viewer, plafonds, jamais par le frame.
- **sqlglot sur un SQL d'entrepôt arbitraire** est moins solide que sur une expression DuckDB. Ne pas s'y fier seul : le rôle et les grants de l'entrepôt sont la vraie barrière ; le parseur sert à la qualité (messages au modèle), à la liste blanche et à la défense en profondeur.
- **Ne pas commencer par le pushdown.** C'est la forme intuitive (« la vue en CTE ») et la pire pour un chat : lente, chère, sans pushdown des filtres à travers les fenêtres.
- **L'idée de la table matérialisée est la meilleure forme pour un entrepôt** (§11). Elle corrige le défaut de mon premier choix (l'extraction vers un DuckDB en mémoire suppose une API avec état, mal adaptée à plusieurs instances sur Cloud Run). Elle garde la requête complexe à une exécution, et c'est l'entrepôt qui la sert.

---

## 10. Plan par phases

| Phase | Contenu | Taille |
|---|---|---|
| **0. Évaluations** (avant tout code produit) | 10 à 15 questions `explore` et 5 cas négatifs ; une base DuckDB de fixtures à 3 ou 4 tables jointes ; notation par exécution (résultats comparés, pas le texte SQL) | S-M (de 3 à 5 jours) |
| **1. Registre de vues et relation, sur DuckDB** | `check_view` (sqlglot : une seule requête `SELECT`, liste blanche de tables, refus des fonctions-tables, UDF qualifiées et `system$`, taille) ; `ViewRegistry` (nom logique par dashboard, résolu en relation : inline ou matérialisée, colonnes de sortie, colonne de date, clé hachée §11) ; interface de connecteur `run` / `dry_run` / `materialize` ; intégration dans `Conversation` (extraction des `<source-view>`, vérification et dry run dans la boucle de correction) ; capabilities `views` ; manifest `sandbox: 'engine'` ; `componentsReference` et validateurs JS/Python conditionnels ; `meta.certified` et badge ; docs sécurité et bac à sable ; playground avec un profil « explorateur » sur DuckDB (stratégie inline) | M-L (de 2 à 3 semaines) |
| **2. Matérialisation sur entrepôt** | Stratégie `materialize` pour Snowflake (tables TRANSIENT, schéma dédié, tâche de nettoyage), BigQuery (dataset à expiration par défaut, `CREATE TABLE IF NOT EXISTS … AS SELECT`) et Postgres (UNLOGGED, nettoyage) ; périmètre de droits dans la clé ; déduplication des créations concurrentes ; plafonds (`maximumBytesBilled`, timeouts, warehouse dédié, resource monitor) ; outil MCP `create_view` ; guide « Views on your warehouse » | M (de 1,5 à 2 semaines) |
| **3. Options** (selon les besoins constatés) | Extraction vers DuckDB ou Parquet pour l'interactivité ; fraîcheur liée au `last_modified` des tables de base ; attribut `refresh` si une évaluation le justifie ; `table=` dans les catalogues A2UI et json-render ; variante API SQL de Cube ; mode table passé par `plan`/`compose` | M-L |
| **4. Promotion** | Journal des vues, détection des vues récurrentes, export en requête nommée, en mesure ou en modèle dbt | S-M |

**Risques principaux, par ordre** : (1) coût et latence sur l'entrepôt, maîtrisés par la matérialisation et les plafonds ; (2) des chiffres « exploratoires » confondus avec les certifiés, ou contradictoires avec eux ; (3) la sécurité par ligne perdue à la matérialisation si le périmètre n'est pas dans la clé, ou si le schéma dédié est lisible au-delà de l'API (§11) ; (4) l'exfiltration par les fonctions d'entrepôt si le rôle n'est pas verrouillé ; (5) un parse sqlglot divergent sur les dialectes ; (6) l'érosion du message produit si la reformulation n'est pas faite en même temps.

---

## 11. La table matérialisée (`<source-temporary-table>` ?) : analyse

**L'idée.** L'API matérialise le SQL du modèle dans un schéma dédié, en `CREATE TABLE IF NOT EXISTS <nom> AS <sql>`. Les requêtes des composants interrogent ensuite cette table. La requête complexe tourne une fois.

**Mon avis : c'est la bonne stratégie d'exécution par défaut sur un entrepôt.** C'est mieux que mon premier choix (l'extraction vers DuckDB). Mais ce doit être une **stratégie du Host derrière `<source-view>`**, pas une nouvelle balise.

### 11.1 Pourquoi c'est mieux que la CTE et que l'extraction

- **Contre la CTE à chaque requête** : la vue tourne une fois au lieu de 15 fois par rendu, puis 15 fois par clic. Les requêtes des composants lisent une table petite, déjà agrégée : rapides et bon marché.
- **Contre l'extraction vers DuckDB** : l'API reste **sans état**. Plusieurs instances (Cloud Run) trouvent la même table par son nom, sans affinité de session ni mémoire. Il n'y a pas de plafond de RAM. Les résultats volumineux restent possibles. Le dialecte des composants est transpilé par `compile_sql(..., dialect=…)`, qui existe déjà.
- **Le prix** : chaque requête de composant reste une requête d'entrepôt (de 0,3 à 2 s, et le minimum facturé de 10 Mo par table chez BigQuery). C'est acceptable. L'extraction reste un accélérateur possible : on peut copier la table matérialisée vers du Parquet ou DuckDB **une fois**.

### 11.2 Le nom : un hash, pour l'idempotence et la sécurité

`nom = "v_" + sha256(sql_normalisé ‖ dialecte ‖ périmètre ‖ version_du_registre ‖ époque_de_fraîcheur)[:32]`

- **SQL normalisé** : régénéré par sqlglot depuis l'arbre vérifié (`parse_one(sql, read=d).sql(dialect=d)`). C'est le SQL exécuté, donc la clé correspond exactement à ce qui tourne. Deux écritures du même SQL (espaces, casse des mots-clés) partagent la table. Ne pas normaliser la casse des identifiants entre guillemets, qui change le sens.
- **Dialecte** : un même texte n'a pas le même sens partout.
- **Périmètre de droits du viewer** (voir 11.3) : sans lui, la table d'un viewer serait servie à un autre.
- **Version du registre** : un correctif des contrôles invalide les anciennes tables.
- **Époque de fraîcheur** (voir 11.5) : `floor(maintenant / TTL)`, ou mieux, la date de dernière modification des tables de base.
- **Le nom n'est jamais fourni par le frame.** Le frame envoie `table="top_stores"`, et le serveur recalcule le hash avec le périmètre **de la session**. Un viewer qui forge une requête ne peut pas désigner la table d'un autre périmètre : il n'en connaît pas le nom, et celui-ci n'est jamais accepté en entrée (le registre ne résout que des noms logiques). C'est ce qui rend le schéma partagé sûr.

### 11.3 Sécurité par ligne : perdue à la matérialisation

Une table créée n'a plus de politique de ligne : elle contient ce que **l'identité qui l'a créée** pouvait voir. Trois règles en découlent.

1. **Le périmètre fait partie de la clé.** C'est l'ensemble des droits effectifs, sous forme canonique : le rôle Snowflake, ou un hash du JSON trié des `row_level_filters` du playground, ou l'utilisateur lui-même si les politiques de l'entrepôt dépendent de `CURRENT_USER()`. Le grain se choisit :
   - **par utilisateur** : le plus sûr, aucun partage, plus de stockage ;
   - **par ensemble de droits** : les viewers aux mêmes droits partagent la table (plus de cache), à condition que les droits soient entièrement décrits par le périmètre. Si une politique dépend d'autre chose (l'heure, un attribut de session), revenir au grain utilisateur.
2. **La création se fait avec les droits du viewer** : son identité (OAuth), ou la réécriture des tables de base par le serveur (§3.2.4) avec son périmètre. Jamais avec un compte de service qui voit tout.
3. **Le schéma dédié n'est lisible que par l'API** (son rôle de service), jamais par les humains ni par les outils BI. Variante quand les requêtes tournent avec l'identité du viewer : **un schéma par rôle**, avec les grants de ce rôle, ou une table appartenant au rôle du viewer (Snowflake : propriétaire = rôle créateur). Sinon, n'importe qui avec `SELECT` sur le schéma lit les données de tous les périmètres.

### 11.4 Par entrepôt

| | Table | Nettoyage | Création concurrente |
|---|---|---|---|
| **Snowflake** | Les tables `TEMPORARY` sont liées à la session : **inutilisables** avec une API sans état et un pool de connexions. Il faut des tables `TRANSIENT` (pas de fail-safe), dans un schéma `TRANSIENT`, avec `DATA_RETENTION_TIME_IN_DAYS = 0` | Une `TASK` planifiée supprime les tables plus vieilles que le TTL (via `INFORMATION_SCHEMA.TABLES.CREATED`, ou un `COMMENT` qui porte l'expiration) | `CREATE TABLE IF NOT EXISTS … AS SELECT` est une seule instruction : la table n'apparaît qu'une fois remplie. Mais deux créateurs simultanés peuvent **tous deux exécuter la requête** avant que l'un ne gagne, d'où un double coût. Parade : déduplication dans l'API, ou création sous un nom provisoire puis `ALTER TABLE … RENAME` (ou `SWAP WITH`) |
| **BigQuery** | Une table normale dans un dataset dédié | **`default_table_expiration_ms` du dataset**, ou `OPTIONS(expiration_timestamp=…)` par table : aucun job de nettoyage | `CREATE TABLE IF NOT EXISTS … AS SELECT` est atomique ; ou un job avec `writeDisposition=WRITE_EMPTY`, qui échoue proprement si la table existe déjà. Même risque de double exécution : déduplication |
| **Postgres** | `UNLOGGED`, schéma dédié | Une tâche cron, ou `pg_cron` | CTAS transactionnel ; un `pg_advisory_lock(hash)` sérialise proprement |
| **DuckDB** | Table locale | Au redémarrage, ou par TTL | Sans objet |

**Déduplication des créations** : un *single-flight* par clé dans l'instance (les 15 requêtes du premier rendu attendent la même création). Entre instances, un verrou léger (une ligne dans une table de verrous, un advisory lock, Redis) ou l'acceptation d'un double coût rare. Toujours **refaire un dry run** (coût estimé) avant la création, et appliquer les plafonds : c'est la seule requête lourde.

### 11.5 TTL, rafraîchissement, fraîcheur

- **Par défaut, une politique du Host**, pas un choix du modèle. Le modèle ignore la fraîcheur des données et le coût d'un rafraîchissement.
- **La meilleure clé de fraîcheur** est la dernière modification des tables de base (`LAST_ALTERED` dans Snowflake, `last_modified_time` dans BigQuery), intégrée au hash : la table est recalculée **exactement quand les données changent** (après le run dbt de la nuit), et jamais entre-temps. À défaut, une époque fixe (une heure, un jour).
- **L'expiration** (de 24 h à 7 jours) borne le stockage. Un dashboard rouvert après expiration recrée simplement sa table : c'est transparent, au coût d'une exécution.
- **Un bouton « rafraîchir »** du Host force une nouvelle époque.
- **Un attribut ?** `refresh="hourly|daily"` ou `ttl="1h"` sur `<source-view>` : **pas maintenant**. La grammaire est gelée sans cas d'évaluation qui l'exige, et le modèle n'a pas l'information pour bien le choisir. On pourra l'envisager si un usage le demande (« données temps réel »).
- **Montrer la date de calcul** : la réponse porte `meta.computed_at`, et le badge « exploratoire » l'affiche (« calculé à 9 h 12 »).

### 11.6 Coût de stockage

Il est négligeable par table : des résultats souvent agrégés, de quelques Mo à quelques Go ; environ 0,02 $/Go/mois chez BigQuery, environ 23 $/To/mois chez Snowflake. Le vrai risque est la **prolifération** : un hash par viewer, par époque et par variante de SQL. D'où l'expiration courte, un plafond par utilisateur (nombre de tables, octets), et le suivi (taille du schéma dédié dans l'observabilité, `onEvent`).

### 11.7 Même balise ou nouvelle balise ?

**Même balise.** `<source-view>` dit *quoi* (une requête nommée, utilisée comme une table). La matérialisation dit *comment* l'exécuter. Ce choix appartient au Host et à l'entrepôt, comme l'index ou le cache.

- Une nouvelle balise (`<source-temporary-table>`, `<source-query>`) obligerait le modèle à choisir entre deux balises selon un critère qu'il ne maîtrise pas (le coût). Elle doublerait la référence, le validateur, les catalogues et les évaluations, contre une grammaire gelée qui cherche justement à réduire.
- Un attribut `materialize` exposerait au modèle une décision d'infrastructure. Au mieux, un indice `materialize="never"` pour une vue triviale. Pas utile au départ.
- Le même HTML doit fonctionner partout : en page statique, `<source-view>` reste une vue DuckDB-WASM ; dans le bac à sable sur DuckDB, une vue inline ; sur Snowflake, une table matérialisée. **Le dashboard ne change pas avec l'exécution.** C'est le principe du projet (« a dashboard does not change with the database »).

### 11.8 Comment le Host ou l'API l'exposent, et ce que disent validateurs et capabilities

- **Capabilities** : `views: { dialect, tables: {…}, execution: 'materialize' | 'inline' | 'extract', ttl_seconds, max_rows, max_bytes, max_views }`. Le validateur et la référence ne lisent que la présence de `views` et le dialecte. `execution` et `ttl_seconds` sont informatifs (affichage, documentation), pas des choix du modèle.
- **Le registre côté serveur** : `register(dashboard_id, name, sql, date_column)` vérifie (sqlglot, liste blanche, dry run) et stocke la définition, **sans rien exécuter**. Ensuite, `resolve(dashboard_id, name, scope)` renvoie la relation : il calcule le hash, crée la table si besoin (dédupliqué, plafonné), puis renvoie `{ relation: "bic_tmp.v_3f9a…", columns, date_column, computed_at }`. La création se fait **paresseusement**, à la première requête d'un composant : un dashboard jamais ouvert ne coûte rien.
- **Les composants et la couche moteur** reçoivent une relation, comme pour une table (§2.5). `compile_sql` reçoit la relation physique (le motif `TABLE_NAME` accepte déjà `schema.table`) et `date_columns[relation]`.
- **Les validateurs** : rien de spécifique à la matérialisation. Le refus `not-allowed-in-sandbox` de `<source-view>` devient conditionnel à `capabilities.views`. Il faut aussi contrôler `table=` contre les vues déclarées, la présence de `date-column` pour les séries et comparaisons, et le SQL de la vue en Python (sqlglot).
- **Les erreurs renvoyées au modèle** (boucle de correction) : en plus des erreurs SQL, « la vue dépasse le plafond (est. 380 Go, max 50 Go) : agrégez ou réduisez la période couverte ». C'est la seule information de coût que le modèle doit recevoir.
- **Les docs** : `security.md` doit expliquer le schéma dédié, le périmètre dans la clé et les droits du schéma ; le guide du moteur, l'interface `materialize`.

### 11.9 Recommandation : vue, table matérialisée, ou les deux ?

**Les deux, mais une seule balise et un seul registre.** `<source-view>` est la seule surface pour le modèle. Le Host choisit l'exécution :

- **`materialize`, par défaut sur Snowflake, BigQuery et Databricks** : la requête complexe tourne une fois par périmètre et par époque, avec une API sans état et des requêtes de composants rapides et bon marché ;
- **`inline` (CTE)**, par défaut sur DuckDB et sur un Postgres modeste, ou pour une vue estimée bon marché par le dry run ;
- **`extract`**, en option plus tard, quand l'interactivité au clic doit descendre sous la seconde.

Les deux points qui conditionnent la sécurité, et qu'il ne faut pas négocier : **le périmètre de droits dans la clé**, avec une création sous les droits du viewer, et **un schéma dédié lisible par l'API seule** (ou un schéma par rôle).
