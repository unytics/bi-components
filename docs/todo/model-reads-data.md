---
title: Le modèle lit les chiffres (cadrage)
search:
  exclude: true
robots: noindex, nofollow
---

# Le modèle lit les chiffres, puis les dessine : document de cadrage

*9 décembre 2026, sur `origin/main` (1ecc92a), après 1.11.0. Cadrage du [pari 1](strategy.md#pari-1-le-modele-lit-les-chiffres-puis-les-dessine) et de l'[item 1 de la feuille de route](index.md#1-le-modele-lit-les-chiffres-decisions-et-brief). Aucun code n'a été modifié. **Révision du même jour** : le mainteneur a décidé de copier la façon dont Claude fait (« ça me paraît beaucoup plus simple »). Le §1 décrit ce modèle ; le §3 l'adopte et réécrit les décisions ; le §5 garde ce qui reste ouvert, chaque point avec une recommandation ; le §6 remplace la liste a–i de l'item 2.*

## 0. En bref

1. **Dans la conversation**, l'agent demande les chiffres par un outil, `query_data` : du SQL (cas exploratoire) ou une requête certifiée avec ses paramètres. Le serveur vérifie et exécute **avec les droits de la personne qui converse**. Les lignes (bornées) entrent dans l'historique ; le modèle lit, analyse, commente. La conversation est jetable : c'est l'atelier.
2. **Le tableau de bord est un objet à part**, que le **Host** enregistre. Il contient le HTML (des balises sans SQL : `<bar-chart query="q_7f3a9c2b" measure="revenue" by="store">`) et **la définition de chacune de ses requêtes, signée par notre serveur**. Pas les données. Supprimer la conversation ne casse aucun tableau de bord.
3. **À l'ouverture**, chaque requête est rejouée **avec les droits de la personne qui regarde** (la session de l'application). Les résultats peuvent venir d'un **cache côté moteur**, dont la clé est le hash de **la requête effective** (la définition, ses paramètres, et les filtres et droits ajoutés pour cette personne), avec l'heure affichée (« chiffres de 10 h ») et une cadence de rafraîchissement. « Figé » n'est plus un mode : c'est un cache qui ne se rafraîchit pas tout seul, daté, actualisable à la demande.
4. **Libellés et formats déclarés une fois**, avec la requête, dans le vocabulaire du fichier de mesures. Le serveur vérifie la vraisemblance (un `pct` à 8 au lieu de 0,08).
5. **Requêtes certifiées** au format de Claude Data ; badges « Exploratoire » et « Certifié ».
6. **Ce qu'on ne copie pas** : le partage avec les droits du partageur. Chez nous, c'est toujours la personne qui regarde, par sa session d'application.
7. **`<source-view>` dans le bac à sable est déprécié**, retiré à la version suivante. **Opt-in** par `capabilities`.

## 1. Comment fait Claude

Le modèle de référence. Les sources : la documentation publique de Claude Data et des artefacts, et la description des outils `Claude_Data` (résumées dans l'état de l'art, §2.1). Ce qui est déduit, et pas écrit, est marqué *[déduction]*.

**Dans la conversation.** Claude appelle l'outil du connecteur (SQL ou appel MCP). Le résultat entre dans la conversation ; le modèle le lit, l'analyse, le commente. La conversation est l'atelier : on peut la jeter.

**Le tableau de bord est un artefact.** Un objet distinct de la conversation : son propre identifiant, ses versions, son partage. Il survit à la conversation. Il contient :

- le code de la page ;
- des *datasets* : pour chaque graphique, la **définition** de sa requête (connecteur, outil, arguments), avec des paramètres `{{nom}}` bornés par une règle JSON Schema (`enum`, `pattern`, `minimum`/`maximum`).

Il ne contient **pas les données**.

**À l'ouverture.** La page rejoue chaque requête **avec les identifiants de la personne qui regarde**. Une personne sans accès au connecteur voit la page sans ses parties vivantes.

**Le cache.** Les résultats sont rangés sous une clé de l'appel exact (`key`) et des valeurs des filtres (`params_key`). La page montre le cache tout de suite, le rafraîchit quand il est trop vieux selon une cadence propre à chaque tableau de bord, et affiche l'heure du résultat (`storedAt`). *[Déduction : le cache est côté plateforme, d'après la description des outils, qui nomment les résultats par `key` et `params_key` et disent qu'un résultat « that can be stored reaches the artifact's page ».]*

**Le partage en direct (bêta).** Le partageur approuve une liste d'appels exacts, avec leurs règles. Les lecteurs choisissent les valeurs des filtres (refusées hors des règles) et les appels s'exécutent **avec les droits du partageur**. Si le partage est en pause (le partageur se déconnecte ou perd l'accès), la page montre les derniers résultats.

**Les requêtes certifiées.** Des fichiers JSON dans une bibliothèque de l'organisation : l'appel exact, les règles des paramètres, une description, des filtres typés (avec valeurs permises), des *hints* (comment tracer ou expliquer le résultat). Claude les réutilise pour les nouveaux tableaux de bord ; les graphiques qui s'en servent portent un badge. Une requête n'est certifiée que tant que l'appel est exactement celui-là.

## 2. Ce qui existe déjà

| Pièce | Où | Ce qu'elle devient |
|---|---|---|
| Vérification du SQL sur l'arbre syntaxique (sqlglot) : un seul `SELECT`, CTE et `UNION` permis, pas de `WITH RECURSIVE`, rien qui écrit, tables de la liste seulement, pas de fonction de table, pas de fonction qualifiée ni inconnue, pas de fonction qui lit un fichier, l'environnement, un secret ou appelle un modèle. Le SQL exécuté est celui que sqlglot réécrit, jamais le texte du modèle | `python/src/bi_components/views.py`, `check_view` | **Inchangée** : la vérification du SQL exploratoire de `query_data`, refaite à chaque rejeu |
| Signature HMAC-SHA256 des vues, clé dérivée du secret, du dialecte et de la liste des tables ; rien n'est stocké (le jeton porte les vues) ; revérification à chaque lecture (`resolve`) | `ViewRegistry.register` / `resolve` | **La signature des définitions** embarquées dans le tableau de bord. Le jeton porte la définition, jamais des lignes |
| Droits par table : chaque table lue par la vue est remplacée par ses lignes permises (`{colonne: valeurs}` des droits, sur les tables qui ont la colonne) | `_secured` | **Inchangé** : appliqué à chaque exécution de `query_data` et à chaque rejeu |
| La vue en CTE d'une requête en mode `table`, filtres de la page limités aux colonnes de la vue, `meta.certified: false`, `meta.view` | `views_engine`, `applicable_filters` | Le rejeu d'une définition : la requête signée en CTE, filtrée par la page |
| `<source-view>` retiré du HTML avant le frame | `extractViews` (`src/views.js`), `extract_views` ; `embedDashboard` l'appelle dans `load()` (`src/connectors/host-bridge.js`) | Déprécié dans le bac à sable (§3.10). Le même geste retire le bloc des définitions avant le frame (§3.7) |
| Requêtes nommées : `{ mode: "named", name, filters, date_range, params }`, `dashboard.query('nom')` dans un script | `src/events.js`, `host-bridge.js`, `http-api.js` ; moteurs Python : `named_queries=` (`measures.py` `DuckDBEngine.resolve`, `metricflow.py`, `cube.py`, `dbt_semantic_layer.py` avec les *saved queries*) ; `capabilities.modes` contient `named` | Les requêtes certifiées, au format de Claude Data (§3.2). **Aucune balise n'a d'attribut `query` aujourd'hui** : le tableau des noms de `semantic-layers.md` écrit `query="category_mix"`, mais seuls les scripts peuvent demander une requête nommée. L'attribut est donc libre |
| Vocabulaire des formats : `eur`, `pct`, `int`, `dec`, une devise ISO 4217 (`usd`, `currency:USD`), un motif de tableur (`#,##0.00`) pour une carte | `src/format.js` (`NAMED_FORMATS`, `CURRENCIES`), `measures.py`, `docs/guides/measures-and-sql.md` | Le vocabulaire des colonnes déclarées. **Pas de format `date`** aujourd'hui : une date s'affiche telle quelle, ou comme un axe de temps |
| Badge « Exploratory » / « Exploratoire » quand `meta.certified === false` | `src/components/base_chart.js`, `src/i18n.js` | Gardé ; un badge « Certifié » s'y ajoute |
| La boucle `Conversation` : le modèle rend du texte, le validateur renvoie les problèmes, au plus `max_corrections` fois. **Pas d'outils** | `python/src/bi_components/conversation.py`, `src/conversation.js` | Gagne une boucle d'outils (`query_data`) |
| Serveur MCP : `bi_components_reference`, `show_dashboard` (modèle), `run_queries` (le tableau de bord seulement) | `src/mcp_server.js` | Gagne `query_data`, qu'il transmet au moteur |
| Open WebUI : un serveur d'outils FastAPI, `bi_components_reference` et `show_dashboard`, droits tirés de l'adresse de la personne | `docs/examples/open-webui/server.py` | Le premier Host (§5.7) |
| La clé canonique, analysée, pas écrite | [frozen-dashboards.md](frozen-dashboards.md), §3.2 | La clé du cache (§3.8) |

**Ce qu'attend `pct`, dans le code** : une **fraction**. `pct` devient `Intl.NumberFormat` en style `percent` (`formatOptions` de `src/format.js`), qui multiplie par 100 : `0.08` s'affiche « 8 % », `8` s'affiche « 800 % ». Le guide le dit (`customization.md` : « the value is a ratio: `0.123` »), et les seuils s'écrivent aussi en fraction (`pct:bad<0.1`).

## 3. Les décisions, et pourquoi

### 3.1 Le modèle de Claude, adopté

| Claude | BI Components |
|---|---|
| La conversation : l'outil du connecteur, le résultat dans l'historique, jetable | `query_data` rend des lignes bornées au modèle, dans l'historique. Jetable. Sert à l'analyse, pas à l'affichage (§3.3) |
| L'artefact, objet distinct qui survit à la conversation | Le tableau de bord, objet durable que **le Host enregistre** (§3.7) |
| Les *datasets* : la définition de chaque requête, paramètres `{{nom}}` sous règles JSON Schema, pas les données | Le tableau de bord **embarque** la définition de ses requêtes (SQL ou appel nommé, paramètres sous règles JSON Schema, colonnes avec libellé et format), **signée par notre serveur**. Pas les données (§3.7) |
| Rejeu avec les identifiants de la personne qui regarde | Rejeu avec les droits de la personne qui regarde, par sa session d'application, comme aujourd'hui (§3.8) |
| Cache de la plateforme (`key`, `params_key`), heure affichée (`storedAt`), cadence par tableau de bord Cache **côté moteur**, facultatif (un moteur qui a déjà son cache s'en passe), clé = hash de la requête effective, une fois les droits de la personne ajoutés ; heure affichée, cadence par tableau de bord. « Figé » = pas de rafraîchissement automatique (§3.8) |
| Requêtes certifiées : appel exact, règles, description, filtres typés, *hints*, badge | Nos requêtes nommées prennent la même forme (§3.2) |
| Partage en direct avec les droits du partageur | **Pas copié** (§3.9) |

**Pourquoi.** Une seule idée tient tout : la conversation sert à comprendre, le tableau de bord à regarder, et chacun a sa durée de vie. Le modèle précédent (des lignes figées rangées avec le tableau de bord, un mode figé et un mode vivant, des identifiants qui expirent avec la conversation) demandait un magasin de lignes par tableau de bord et des règles pour passer d'un mode à l'autre. Celui-ci n'a qu'un chemin : une définition, rejouée, mise en cache. Il est éprouvé, et une organisation qui connaît Claude Data y retrouve les mêmes notions.

**Ce qui change par rapport à Claude.** Chez Claude, la plateforme garde l'artefact ; personne d'autre n'y écrit. Chez nous, le HTML du tableau de bord passe par le modèle, le Host et le navigateur. Le serveur ne doit exécuter que des définitions qu'il a lui-même vérifiées : d'où la **signature**.

### 3.2 Deux cas : exploratoire et certifié

- **Exploratoire, le cas principal.** Les questions que personne n'a encore modélisées : « quels magasins perdent le plus sur la famille X le samedi, comparés à leur moyenne ? ». L'agent écrit son SQL ; les colonnes sont des agrégats qu'il nomme lui-même (`revenue`, `share_saturday`, `delta_vs_avg`). C'est la raison d'être du pari : une question nouvelle, pas une mesure déjà dans le dictionnaire.
- **Certifié.** Une requête nommée du dictionnaire, au **format des requêtes certifiées de Claude Data** : un appel exact, des paramètres `{{nom}}` bornés par une règle JSON Schema (`enum`, `pattern`, `minimum`/`maximum`), une description, des filtres typés, des *hints* (« comment tracer ou expliquer le résultat »). Une valeur hors des règles est refusée. Elle n'est certifiée que tant que l'appel et ses règles sont exactement ceux-là ; un badge « Certifié » le montre.

**Pourquoi.** Le cas exploratoire est celui que personne ne sert aujourd'hui dans une application ; c'est lui qui fait dire au modèle « le magasin perd 8 % sur la famille X, surtout le samedi ». Le cas certifié copie ce qui est éprouvé plutôt que d'inventer un format : une organisation qui a déjà certifié chez Claude Data retrouve les mêmes notions, et le badge veut dire la même chose.

### 3.3 Dans la conversation : `query_data`

1. L'agent appelle `query_data` avec :
    - **exploratoire** : `{ sql, params?, columns? }` ;
    - **certifié** : `{ name, params, columns? }`.
2. Le serveur :
    - vérifie le SQL sur son arbre syntaxique (`check_view`, inchangé), ou l'appel et ses paramètres contre les règles ;
    - l'exécute **avec les droits de la personne qui converse** (`_secured`), par le même chemin que les requêtes des balises, **jamais avec un compte de service** ;
    - met le résultat en cache, si le moteur en a un (§3.8) ;
    - rend : un **identifiant court** ; le **schéma** du résultat (nom et type de chaque colonne, avec libellé et format, §3.5) ; des **lignes bornées** (quelques centaines au plus, ou un résumé) ; l'heure ; les avertissements de vraisemblance (§3.6) ; et, à part, la **définition signée**.
3. Le Host **garde la définition signée de son côté** (identifiant → définition, pour la conversation) et ne la montre pas au modèle. Le modèle ne voit que l'identifiant, le schéma, les lignes.
4. **Mode « schéma seul »**, en option : le schéma et le nombre de lignes, aucune valeur. Pour les clients qui refusent que des chiffres partent chez le fournisseur du modèle. L'agent dessine alors sans commenter les chiffres.

Ce que voit le modèle :

```json
{ "id": "q_7f3a9c2b",
  "certified": false,
  "stored_at": "2026-12-09T10:00:00Z",
  "columns": [
    { "name": "store", "type": "text", "label": "Magasin" },
    { "name": "revenue", "type": "decimal", "label": "Chiffre d'affaires", "format": "eur" },
    { "name": "share_saturday", "type": "decimal", "label": "Part du samedi", "format": "pct" } ],
  "row_count": 42,
  "rows": [ { "store": "Lyon 2", "revenue": 184230.5, "share_saturday": 0.31 } ],
  "warnings": [] }
```

**Les lignes servent à l'analyse, pas à l'affichage.** Elles restent dans l'historique de la conversation, comme tout résultat d'outil, et disparaissent avec elle. Le tableau de bord ne les reprend jamais : il rejoue la définition.

**Pourquoi.** L'agent ne peut analyser que ce qu'il voit, et il ne doit voir que ce que la personne a le droit de voir : la sécurité par ligne s'applique à ses requêtes comme à celles des balises, sinon il devient une porte dérobée. Un compte de service lirait plus que la personne. La définition signée n'a rien à faire dans le contexte du modèle : elle est longue, et il n'a pas à la recopier.

### 3.4 Le tableau de bord ne contient pas de SQL dans ses balises

```html
<bar-chart query="q_7f3a9c2b" measure="revenue" by="store" title="Chiffre d'affaires par magasin"></bar-chart>
<data-table query="q_7f3a9c2b" by="store" measure="revenue, share_saturday"></data-table>
```

- `query="q_…"` renvoie à une définition.
- Dans le cas exploratoire, `measure`, `by` et les autres attributs d'encodage nomment des **colonnes du résultat**, pas des mesures du dictionnaire.
- Le validateur vérifie que l'identifiant est connu du Host, que les colonnes existent et que les colonnes de `measure` sont numériques. En cas d'erreur, il rend au modèle **les colonnes disponibles**, avec leur type : « `share_sat` n'est pas une colonne de q_7f3a9c2b. Ses colonnes : store (text), revenue (decimal), share_saturday (decimal). »

**Pourquoi.** Le modèle recopie un identifiant court, pas une requête. Des colonnes nommées rendent son erreur simple à corriger : il a vu ces noms dans la réponse de l'outil.

### 3.5 Libellés et formats : déclarés une fois, avec la requête

- Le moteur ne connaît que des **noms** et des **types**. Les libellés et les formats viennent de l'agent, **une fois par colonne, avec la requête** (`columns` de `query_data`), pas dans chaque balise. Ils font partie de la définition signée.
- Les formats viennent de **notre liste courte**, le vocabulaire du fichier de mesures : `eur`, `pct` (une fraction : 0,08), `int`, `dec`, une devise ISO 4217. Pas de chaîne d3 libre.
- **Par défaut**, sans déclaration :
    - libellé : le nom de la colonne rendu lisible (`share_saturday` → « Share saturday ») ;
    - format, d'après le type : entier → `int`, décimal → `dec`, date → `date`.
- **Aucune heuristique sur les noms de colonnes** : `taux_marge` n'est pas deviné `pct`.
- Une colonne qui est **exactement une dimension connue** (détectée sur l'arbre syntaxique : `select country, …` où `country` est la colonne d'une dimension du dictionnaire) prend le libellé du dictionnaire.

**Pourquoi.** nao fait écrire une chaîne d3 libre, préfixe compris, dans chaque balise : le même chiffre peut s'afficher de trois façons dans un tableau de bord, et une faute de frappe passe le validateur. Déclarer une fois rend le format vérifiable (§3.6) et le tableau de bord cohérent. Une heuristique sur les noms se tromperait en silence ; un défaut prévisible ne se trompe jamais sur la nature du chiffre.

*Conséquence à écrire dans la PR : `date` n'est pas un format aujourd'hui (§2). Il désigne ici l'affichage par défaut d'une colonne de type date (ISO, ou l'axe de temps), pas un nouveau format de nombre.*

### 3.6 Le serveur vérifie la vraisemblance

Le serveur a les valeurs ; il vérifie qu'elles vont avec ce qui est déclaré, et renvoie un **avertissement à l'agent avant qu'il dessine** :

- une colonne déclarée `pct` dont les valeurs semblent déjà multipliées par 100 (la plupart entre 1 et 100, alors que `pct` attend 0,08 pour 8 %) ;
- `int` sur des valeurs décimales ; un format de nombre sur une colonne de texte ou de date (refusé) ;
- un libellé en double, une colonne déclarée qui n'existe pas (refusé, avec les colonnes).

Il vérifie la **vraisemblance, pas le sens** : il ne sait pas si « marge » est juste, seulement que 35 n'est pas une fraction plausible.

**Pourquoi.** L'erreur la plus fréquente d'un modèle sur un pourcentage est le facteur 100. Elle s'affiche « 3 500 % » sans que rien ne casse. Le serveur est le seul à voir à la fois la déclaration et les valeurs, et il le voit avant le dessin.

### 3.7 Le tableau de bord : un objet durable, avec ses définitions signées

- **Le Host l'enregistre**, où il veut (sa base, ses fichiers), avec son propre identifiant et, s'il le souhaite, ses versions et son partage. Supprimer la conversation ne casse aucun tableau de bord.
- **Il embarque la définition de ses requêtes**, pas les données. Une définition : le SQL vérifié (ou l'appel nommé), les paramètres `{{nom}}` avec leurs règles JSON Schema, les colonnes (nom, type, libellé, format), le dialecte, et la **signature du serveur**.
- **À l'enregistrement**, le Host joint la définition signée de chaque identifiant utilisé par les balises, prise dans sa table de la conversation (§3.3), dans un bloc du tableau de bord :

```html
<script type="application/bi-queries">
{ "q_7f3a9c2b": { "sql": "select store, sum(…) as revenue, …", "params": {}, "columns": [ … ],
                  "dialect": "duckdb", "sig": "v1.k3.…" } }
</script>
```

- Un identifiant sans définition est une erreur du validateur, rendue au modèle. Un bloc `application/bi-queries` écrit par le modèle lui-même est retiré : seul le Host l'ajoute.
- **Le frame ne voit jamais le SQL.** `embedDashboard` retire le bloc avant de remettre le HTML au frame, comme il retire `<source-view>` aujourd'hui. Le frame demande `{ mode: "result", query: "q_7f3a9c2b", filters, params }`, c'est-à-dire seulement ce que le serveur peut vérifier. C'est **la page du Host** (le pont, `host-bridge.js`) qui ajoute la définition signée et l'envoie au serveur, avec la session de la personne, par son connecteur habituel.

**Pourquoi la signature, que Claude n'a pas.** Chez Claude, l'artefact ne sort pas de la plateforme. Chez nous, le HTML passe par le modèle, par le stockage du Host et par le navigateur : chacun pourrait y glisser une autre requête. La signature dit « ce SQL a passé `check_view` sur ce serveur, avec ce dialecte et ces tables ». Sans elle, l'adresse du serveur deviendrait une console SQL pour toute personne connectée. Avec elle, le serveur n'exécute que ce qu'il a vérifié, et revérifie quand même à chaque rejeu.

### 3.8 Rejeu avec les droits de qui regarde, et cache côté moteur

- **À l'ouverture**, chaque définition est rejouée **avec les droits de la personne qui regarde**, par sa session d'application, comme les balises aujourd'hui. Le serveur ajoute les droits et les restrictions de filtres à partir des cookies signés de la session.
- **Le cache appartient au côté moteur du contrat**, pas au tableau de bord ni au Host. Ni le Host, ni le pont, ni le serveur MCP ne gardent de résultats.
- **Sa clé est le hash de la requête effective** : la définition, ses paramètres et filtres, **et les filtres et droits ajoutés pour cette personne**. Elle ne peut donc se calculer qu'**après** l'ajout des restrictions : c'est le SQL réécrit par `_secured` et filtré par la page, normalisé par sqlglot ([frozen-dashboards.md](frozen-dashboards.md), §3.2, pour la forme canonique), avec ses paramètres liés. Il n'y a pas de « périmètre » à nommer ni à sérialiser à part : deux personnes aux droits différents ont deux requêtes effectives différentes, donc deux entrées, et une personne ne reçoit **jamais** le résultat restreint d'une autre.
- **Le cache est facultatif.** La bibliothèque fournit un cache **en mémoire**, simple, dans ses moteurs Python (`cache=ResultCache()` au constructeur), pour les serveurs de référence et les exemples ; rien de plus : pas de magasin externe, pas de table. Il est **désactivé par défaut**. **Un moteur qui a déjà son cache** (c'est le cas du moteur du premier client, qui fait exactement ce cache) le déclare (`capabilities.results.cache: true`) et la bibliothèque n'en ajoute jamais un second autour de lui.
- **La fraîcheur passe par le contrat**, quel que soit le cache : la page demande `{ mode: "result", …, max_age }` ; le moteur rend `meta.stored_at`. La page montre l'heure (« chiffres de 10 h », anglais et français). La cadence du tableau de bord donne `max_age` ; « Actualiser » envoie `max_age: 0`. Un moteur sans cache exécute toujours et rend l'heure de l'exécution.
- **« Figé » n'est plus un mode à part** : c'est une cadence `manual` (`max_age` sans limite). Rien ne se rafraîchit tout seul ; l'heure est affichée ; « Actualiser » recalcule à la demande.
- Quand la personne qui regarde est celle qui a conversé, la requête effective est la même que celle de `query_data` : avec un cache, le tableau de bord montre à la première ouverture exactement les chiffres du texte, à la même heure.
- **Badge** : « Exploratoire » (`meta.certified: false`) ou « Certifié ».

**Pourquoi.** Le texte de l'agent commente des chiffres précis ; l'heure affichée dit de quand ils sont, et la cadence `manual` les garde tels quels tant qu'on ne demande pas mieux. Une clé calculée après l'ajout des droits rend la fuite impossible par construction ([frozen-dashboards.md](frozen-dashboards.md#38-les-droits-la-fuite-de-donnees), §3.8) : on ne compare pas des étiquettes de droits, on compare les requêtes qui s'exécutent vraiment. Le cache est au moteur parce que c'est lui qui connaît la requête effective, et parce qu'un moteur qui cache déjà ne doit pas être doublé : deux caches empilés, c'est deux fraîcheurs à expliquer. Un seul chemin (rejouer, éventuellement depuis un cache) remplace le magasin de lignes figées par tableau de bord et le passage d'un mode à l'autre.

### 3.9 Ce qu'on ne copie pas : les droits du partageur

Chez Claude, un tableau de bord partagé en direct s'exécute avec les droits de celui qui partage. **Chez nous, c'est toujours la personne qui regarde**, par sa session d'application.

**Pourquoi.** Nos lecteurs ont déjà une session : celle de l'application qui affiche le tableau de bord, et c'est elle qui porte leurs droits, même sans compte BI. Le partage avec les droits d'un autre demanderait de garder l'accès d'une personne pour s'en servir au nom d'autres, une liste d'appels approuvés, un état « en pause », la reprise du connecteur : un mécanisme entier, et une façon de voir plus que ses droits. C'est plus simple sans, et c'est ce qui nous distingue : l'application décide déjà qui voit quoi.

### 3.10 `<source-view>` dans le bac à sable : déprécié, puis retiré

- **Déprécié** dans la version qui livre `query_data` : le validateur avertit et donne la nouvelle forme (`query_data`, puis `query="q_…"`).
- **Retiré** à la version suivante (il a été publié en 1.10.0) : le validateur le signale avec la nouvelle forme, comme 1.6.0 l'a fait pour les attributs renommés.
- **Restent**, comme mécanisme derrière les définitions : `ViewRegistry`, `check_view`, les droits par table (`_secured`), la signature, le rejeu (`views_engine`).

**Pourquoi.** Deux chemins pour la même chose (du SQL écrit par le modèle, vérifié par le serveur) doubleraient la référence, le validateur et le guide de sécurité. Avec les définitions, le SQL ne passe plus par le frame. Un seul chemin.

### 3.11 Opt-in

La lecture des chiffres n'est active que si le moteur la déclare dans `capabilities` (par exemple `results: { modes: ["sql", "named"], rows: 200 }`, `rows: 0` pour le schéma seul). Sans elle, `query_data` n'est pas proposé au modèle, et tout marche comme en 1.11.0.

**Pourquoi.** Avec la lecture, BI Components ne peut plus dire « aucune donnée ne passe par le modèle ». C'est au propriétaire du moteur de l'accepter, pas à la bibliothèque.

## 4. Ce qui reste à nous

Ces étapes sont celles de Claude Data et de nao. Ce qui nous distingue ne change pas : les droits portés par la session **de votre application** pour des lecteurs sans compte (jamais ceux d'un partageur), n'importe quel moteur par le contrat, le frame qui reçoit des résultats et jamais un accès ni une requête, un modèle auto-hébergé possible.

## 5. Ce qui reste ouvert pour le mainteneur

Chaque point a une recommandation.

1. **Les limites du cache en mémoire de la bibliothèque.** (Où il vit et sa clé sont décidés, §3.8 : en mémoire, côté moteur, facultatif, clé = hash de la requête effective.)
   *Recommandation* : 500 entrées au plus, la plus anciennement lue sortie en premier ; 1 Mo par résultat ; rien ne survit à un redémarrage. Une entrée disparue est recalculée, avec sa nouvelle heure : un tableau de bord `manual` montre alors des chiffres d'aujourd'hui, datés. Un moteur qui veut plus (partagé entre serveurs, durable) a son propre cache et le déclare.
2. **La cadence.**
   *Recommandation* : un attribut du tableau de bord, enregistré par le Host avec le bloc des définitions (`"refresh": "1h"`), hors de la signature : ce n'est pas une question de sécurité. Valeurs : `15m`, `1h` (par défaut), `1d`, `manual`. La page la traduit en `max_age` (§3.8). Le moteur peut fixer un minimum (`capabilities.results.min_refresh`) pour qu'une page ne martèle pas l'entrepôt ; un moteur sans cache le respecte comme il peut.
3. **La clé de signature et l'identifiant.**
   *Recommandation* : **réutiliser `BIC_VIEWS_SECRET`**, avec une clé dérivée par usage (HMAC du secret et de `"definitions"`), comme `ViewRegistry` dérive déjà la sienne. La signature porte un numéro de clé (`k3`). L'identifiant : `q_` suivi de 8 caractères hexadécimaux tirés du hash de la définition (le modèle le recopie : court, comme `query_f0ac20cd` chez nao). Ce n'est pas un secret.
4. **Un tableau de bord dont la clé a changé.**
   *Recommandation* : le serveur accepte aussi les anciennes clés listées (`BIC_VIEWS_SECRET_PREVIOUS`) pendant une période choisie par l'exploitant. Après : les parties concernées affichent « définition à re-signer », le reste de la page marche. Le Host re-signe par un appel de son serveur (`{ mode: "resign", definitions }`), réservé à une personne qui peut modifier le tableau de bord ; le serveur **revérifie** chaque SQL (`check_view`) avant de signer, il ne fait pas confiance à l'ancienne signature.
5. **La taille des définitions.**
   *Recommandation* : 20 ko de SQL par définition, 50 définitions et 256 ko de bloc par tableau de bord. Au-delà, le validateur refuse, avec le chiffre.
6. **L'API d'enregistrement du Host.**
   *Recommandation* : la bibliothèque ne stocke rien. Elle fournit `attachDefinitions(html, definitions, { refresh })` (JavaScript) et `attach_definitions` (Python) : ils retirent tout bloc écrit par le modèle, joignent les définitions des identifiants utilisés, refusent un identifiant inconnu. `Conversation` tient la table identifiant → définition de la conversation et l'expose (`answer["definitions"]`). Le Host enregistre le HTML obtenu comme il veut ; `embedDashboard` le lit.
7. **Quel Host d'abord : Open WebUI ou le serveur MCP.**
   *Recommandation* : **Open WebUI d'abord**. Le premier client en a besoin, le modèle peut y être auto-hébergé (les chiffres ne quittent pas l'entreprise), et le serveur d'outils est en Python, comme sqlglot et `ViewRegistry`. Le serveur MCP (JavaScript) suit : il **transmet** `query_data` au moteur par le contrat, sans vérifier le SQL lui-même.
8. **Plafonds de lignes et résumé.**
   *Recommandation* : 200 lignes ou 20 ko par appel, 5 appels par tour. Au-delà : le nombre de lignes, et par colonne numérique min, max, somme, plus les 50 premières lignes par la première mesure. Refuser un `SELECT` sans agrégat au niveau supérieur (des lignes de détail), sauf si le moteur le permet (`results.detail: true`). Ces plafonds valent pour ce que voit le modèle ; le rejeu d'une balise garde les plafonds d'aujourd'hui.
9. **Les moteurs sans SQL** (Cube, dbt Semantic Layer, MetricFlow, Supabase RPC).
   *Recommandation* : l'exploratoire y est une **requête du contrat** (mesures et dimensions nommées, filtres, période), signée de la même façon ; ses colonnes sont les mesures et les dimensions, avec les libellés du dictionnaire. Le certifié y est une requête nommée (les *saved queries* de dbt). Supabase : certifié seulement (des RPC nommées), sauf moteur avec un chemin SQL. `capabilities.results.modes` dit lesquels : `sql`, `semantic`, `named`.
10. **Ce qu'on dit aux clients sur la confidentialité.**
    *Recommandation*, dans le guide de sécurité : « Avec la lecture activée, les lignes que l'outil rend au modèle, au plus 200 lignes agrégées par appel, sont envoyées au fournisseur du modèle, sous ses conditions. Pour l'éviter : le mode schéma seul (`rows: 0`), ou un modèle auto-hébergé. Les tableaux de bord, eux, n'envoient rien au modèle : ils rejouent leurs requêtes au serveur. »
11. **L'évaluation (pari 2).**
    *Recommandation* : vingt vraies questions qui demandent une lecture (« pourquoi ça baisse ? »), posées en trois modes : **à l'aveugle** (1.11.0), **avec lecture**, et **Claude Data** sur un moteur équivalent. Mesurer : tableau de bord valide et juste, chiffres cités dans le texte exacts, corrections, temps de réponse. `bi-components eval --read`, avec des réponses d'outil enregistrées pour que les scores se reproduisent.
12. **`<source-view>` sur une page statique.** La dépréciation vise le bac à sable : du SQL du modèle, vérifié par le serveur (1.10.0). Sur une page statique, `<source-view>` est le SQL de l'auteur, exécuté par DuckDB-WASM dans le navigateur (`static-page.md`, l'exemple *sales dashboard*), sans serveur ni droits.
    *Recommandation* : le garder hors de la dépréciation. À confirmer.
13. **Ré-agréger un résultat dans une balise ?** Un résultat par `store, channel` dessiné avec `by="store"` demanderait une somme, fausse pour un `pct`.
    *Recommandation* : pas de ré-agrégation. `by` couvre les colonnes non numériques du résultat (son grain), sinon le validateur refuse et propose de redemander groupé par `store`. Un filtre de la page sur une colonne du résultat entre dans la requête rejouée (la définition en CTE, filtrée) ; sur une autre colonne, le composant dit « non filtré par X ».

## 6. Le plan, en petites PR

Il remplace la liste a–i de l'[item 2](index.md#2-le-modele-lit-les-chiffres-les-premieres-pr). Dans cet ordre ; chacune fusionnable seule ; c′ est facultative (elle sert les serveurs de référence et les exemples) ; **aucune balise nouvelle avant la PR f**. Les points ouverts du §5 sont pris avec leur recommandation tant que le mainteneur n'a pas dit autre chose.

| PR | Contenu | Taille | Ce qu'elle teste |
|---|---|---|---|
| **a. La clé canonique** | `frozenKey(spec, options)` en JavaScript, `frozen_key` en Python ; SQL normalisé par sqlglot ; le hash d'une définition (son identifiant). Phase 1 de [frozen-dashboards.md](frozen-dashboards.md#9-recommandation-et-plan), sans le connecteur | S | Cas communs `tests/fixtures/frozen_keys.json` dans les deux langages : ordre des clés, valeurs de filtres triées, ordre des colonnes gardé, deux SQL équivalents donnent la même clé |
| **b. Le contrat** | `capabilities.results` (`modes`, `rows`, `detail`, `cache`, `min_refresh`) ; la demande `{ mode: "register", sql \| name + params, columns }` et sa réponse (`id`, `definition` signée, `columns`, `rows` ou `summary`, `stored_at`, `warnings`, `meta`) ; la demande `{ mode: "result", definition, filters, params, max_age? }` et sa réponse (lignes, `meta.stored_at`). Schémas JSON, `checkCapabilities`, cas de `test-engine`. Champs facultatifs : le contrat reste `"1"` | S | Schémas, `checkCapabilities` qui refuse une entrée mal formée, un moteur sans `results` inchangé |
| **c. Définitions signées, en Python** | Sur `ViewRegistry` : `check_view`, `_secured`, signature des définitions (clé dérivée de `BIC_VIEWS_SECRET`, numéro de clé, anciennes clés), revérification à chaque rejeu, règles JSON Schema des paramètres, `stored_at` dans la réponse. Plafonds, résumé, schéma seul. Types de la base (`cursor.description`) ramenés à `int`, `dec`, `date`, `text`, `bool` ; libellés et formats par défaut ; libellé du dictionnaire pour une dimension détectée sur l'arbre ; vérifications de vraisemblance (§3.6) | M | Une définition modifiée est refusée ; une signature d'une ancienne clé acceptée puis refusée après la période ; les plafonds ; un `pct` à 8 avertit, un `pct` à 0,08 non ; une colonne `country` prend le libellé du dictionnaire ; le schéma seul ne rend aucune valeur |
| **c′. Le cache en mémoire, facultatif** | `ResultCache` dans les moteurs Python (`cache=`, désactivé par défaut, activé dans les serveurs de référence et les exemples) ; clé = hash de la requête effective, calculée après `_secured` et les filtres ; `max_age`, `stored_at` ; jamais ajouté autour d'un moteur qui déclare `results.cache` | S | **Deux personnes aux droits différents ont deux entrées, et l'une ne reçoit jamais le résultat de l'autre** ; `max_age: 0` recalcule ; `manual` jamais tout seul ; plafond d'entrées ; sans `cache=`, rien n'est gardé |
| **d. Les requêtes certifiées** | Le format de Claude Data dans `named_queries=` et le fichier de mesures : `description`, appel exact, `params` en JSON Schema avec `{{nom}}`, filtres typés, `hints`. Refus `value-refused` hors des règles. `meta.certified: true` | S | Cas communs aux moteurs Python (mesures, MetricFlow, dbt, Cube) : paramètre hors `enum` refusé, appel modifié non certifié |
| **e. L'outil `query_data`** | Dans `Conversation` (Python d'abord, puis `src/conversation.js`) : une boucle d'outils, en option ; la table identifiant → définition, gardée hors du contexte du modèle. Dans le serveur d'outils Open WebUI de l'exemple. Dans le serveur MCP : transmis au moteur avec les en-têtes de la personne. Proposé seulement si `capabilities.results` existe | M | **Une personne limitée à un magasin ne lit pas les chiffres d'un autre par l'outil** ; la définition signée n'apparaît pas dans ce que voit le modèle ; sans `results`, l'outil n'est pas proposé ; plafond d'appels par tour ; conversation enregistrée rejouée sans modèle |
| **f. Les balises renvoient aux définitions, et l'enregistrement** | L'attribut `query` ; `measure`, `by` et les autres attributs nomment des colonnes ; validateur JavaScript et Python (identifiant connu, colonnes, types, grain, colonnes disponibles dans le message) ; `attachDefinitions` / `attach_definitions` et le bloc `application/bi-queries` (bloc du modèle retiré, tailles) ; manifeste et référence ; badge « Certifié » ; un cas d'évaluation | M | Colonne inconnue : erreur avec les colonnes ; identifiant sans définition refusé ; bloc écrit par le modèle retiré ; `measure` sur une colonne texte refusée ; `by` plus court que le grain refusé ; budget de la référence mesuré |
| **g. Le rejeu dans la page** | `embedDashboard` lit le bloc et le retire avant le frame ; le pont envoie la définition signée au serveur avec la session ; l'heure visible (« chiffres de 10 h », anglais et français) ; « Actualiser » (`max_age: 0`) ; la cadence traduite en `max_age`, `manual` compris ; « définition à re-signer » | M | Navigateur : le frame ne reçoit jamais le SQL ; avec un moteur qui cache, une page s'affiche sans exécuter la requête ; « Actualiser » la recalcule et change l'heure ; une personne aux autres droits voit ses propres chiffres ; supprimer la conversation ne change rien à la page |
| **h. Dépréciation de `<source-view>` dans le bac à sable** | Avertissement du validateur avec la nouvelle forme ; `Conversation(views=)` et `capabilities.views` dépréciés ; guides `sandbox.md` et `security.md` | S | Le validateur avertit en bac à sable et pas sur une page statique |
| **i. Le guide** | Une section de *Generative AI* et une de *Security model* : la conversation et le tableau de bord, ce qui part chez le fournisseur du modèle, le schéma seul, la signature, le cache côté moteur et sa clé, le texte du §5.10, l'enregistrement par le Host | S | `mkdocs build --strict` |

**Fait quand** : chez le premier client, une conversation lit les chiffres, les commente et enregistre un tableau de bord qui rejoue les mêmes requêtes, avec l'heure des chiffres, avant le 31 janvier 2027. Décision sur le pari le 15 février 2027.

### Migration, CHANGELOG, Breaking

- **Version N** (celle qui livre a à i) : `### Added` pour `capabilities.results`, les modes `register` et `result`, `query_data`, l'attribut `query`, le bloc `application/bi-queries` et `attachDefinitions`, le cache en mémoire facultatif (`cache=`), le badge « Certifié ». `### Deprecated` pour `<source-view>` dans le bac à sable, `Conversation(views=)`, `answer["views"]` et `capabilities.views`. Rien de cassé : tout est en option, le contrat reste `"1"`.
- **Version N+1** : `### Breaking` : `<source-view>` est refusé dans le bac à sable ; le validateur donne la nouvelle forme (`renamed`). `Conversation(views=)` et `capabilities.views` sont retirés. `ViewRegistry`, `check_view` et `views_engine` restent publics, comme mécanisme.
- **Migrer** : là où le modèle écrivait `<source-view name="top">select …</source-view>` puis `table="top" measure="sum(revenue)"`, il appelle `query_data` avec le même SELECT, agrégé, puis écrit `query="q_…" measure="revenue"`. Le Host joint les définitions à l'enregistrement. Côté serveur, le `ViewRegistry` existant signe les définitions, avec le même secret.
- **2.0.0** reste après les paris 1 et 2 : c'est là que la forme du contrat de lecture sera fixée.
