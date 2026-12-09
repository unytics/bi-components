---
title: Le modèle lit les chiffres (cadrage)
search:
  exclude: true
robots: noindex, nofollow
---

# Le modèle lit les chiffres, puis les dessine : document de cadrage

*9 décembre 2026, sur `origin/main` (a04392c), après 1.11.0. Cadrage du [pari 1](strategy.md#pari-1-le-modele-lit-les-chiffres-puis-les-dessine) et des [items 1 et 2 de la feuille de route](index.md#1-le-modele-lit-les-chiffres-decisions-et-brief). Aucun code n'a été modifié. **Troisième version du même jour.** La deuxième copiait Claude : la conversation lit, le tableau de bord rejoue. Le mainteneur garde cette idée et change l'architecture. Il y a trois niveaux : le Host, **une iframe pour tout le fil**, qui garde ses chiffres dans un composant d'état, et **une iframe pour le panneau d'artefact**, à droite, sans état, réutilisée d'un artefact à l'autre, qui rejoue. `<source-view>` n'est plus déprécié : c'est la forme de l'artefact. Ce qui reste de la version précédente est repris tel quel (§3).*

## 0. En bref

1. **Dans la conversation**, l'agent demande les chiffres par un outil, `query_data` : du SQL (le cas exploratoire) ou une requête certifiée. Le serveur vérifie le SQL, l'exécute **avec les droits de la personne qui converse**, l'enregistre et le signe. Il rend un identifiant court (`q_7f3a9c2b`), le schéma et des lignes bornées. Le modèle lit, analyse et commente.
2. **Trois niveaux.** Le **Host** est la page de l'application : il tient la session, appelle le serveur et enregistre. **Une seule iframe sandboxée** affiche tout le fil de la conversation. **Une seule iframe sandboxée pour le panneau d'artefact**, à droite, affiche l'artefact ouvert ; ouvrir un autre artefact ou une autre version y charge un autre tableau de bord (`load`), comme le fait déjà le playground. Les deux iframes ne se parlent jamais : tout passe par le Host.
3. **Le fil est autonome et garde ses chiffres.** Le document de la conversation contient les messages, leurs balises (`<bar-chart table="q_7f3a9c2b" by="region" measure="ecart_panier">`) et un **composant d'état**. Pour chaque identifiant, il garde les colonnes, **toutes les lignes** et l'heure du calcul. C'est la seule copie des données. Enregistrer, c'est garder ce document tel quel. Rouvrir, c'est le charger : les graphiques lisent l'état, **sans aucune requête**. Seul le Host écrit l'état.
4. **L'artefact ne garde aucune donnée.** Il contient des balises qui interrogent : des `<source-view>` dont le SQL est **signé par le serveur**, ou des mesures nommées, comme aujourd'hui. Il rejoue **avec les droits de la personne qui regarde**, affiche l'heure du calcul (`meta.computed_at`) et propose « Actualiser » (`refresh`). Pour créer un artefact, le Host change chaque `q_…` utilisé en une `<source-view>` signée, sans les lignes. Une modification demandée donne une nouvelle version du même artefact.
5. **Des cartes dans le fil** (`<artifact-card>`), ajoutées par le Host, ouvrent l'artefact. La carte envoie `open-artifact` au Host. Le Host vérifie la demande, charge l'artefact dans l'iframe du panneau (et ouvre le panneau s'il est fermé), puis répond `artifact-opened`.
6. **Les chats qui affichent eux-mêmes des composants** (A2UI, Markdoc, json-render) restent maîtres de leur fil. Le résultat d'une requête y vit dans le message ou dans le modèle de données du protocole, que le chat conserve déjà (§9). Il reste des trous : ils sont listés.
7. **Repris de la version précédente** : les deux cas, exploratoire et certifié, et leurs badges ; les colonnes déclarées une fois ; la vraisemblance vérifiée par le serveur ; la signature HMAC ; pas de cache dans la bibliothèque ; `meta.computed_at` et `refresh`. **Pas copié de Claude** : le partage avec les droits du partageur. **Opt-in** par `capabilities`.

## 1. Comment fait Claude

Le modèle de référence. Les sources sont la documentation publique de Claude Data et des artefacts, et la description des outils `Claude_Data` (résumées dans l'état de l'art). Ce qui est déduit, et pas écrit, est marqué *[déduction]*. Ce que le mainteneur a constaté en utilisant Claude est marqué *[constat]*.

**Dans la conversation.** Claude appelle l'outil du connecteur (SQL ou appel MCP). Le résultat entre dans la conversation ; le modèle le lit, l'analyse et le commente.

**Les graphiques du fil portent leurs données.** Un graphique affiché dans le fil, entre deux paragraphes, garde ses chiffres dans le message. Relire une vieille conversation réaffiche les mêmes chiffres, sans rien rejouer. *[constat]*

**Le tableau de bord est un artefact.** Il s'ouvre dans un panneau à droite et c'est un objet distinct de la conversation, avec son identifiant, ses versions et son partage. C'est le seul objet durable qui rejoue ses requêtes. Il contient :

- le code de la page ;
- des *datasets* : pour chaque graphique, la **définition** de sa requête (connecteur, outil, arguments), avec des paramètres `{{nom}}` bornés par une règle JSON Schema (`enum`, `pattern`, `minimum`/`maximum`).

Il ne contient **pas les données**.

**À l'ouverture.** La page rejoue chaque requête **avec les identifiants de la personne qui regarde**. Une personne sans accès au connecteur voit la page sans ses parties vivantes.

**Le cache.** Les résultats sont rangés sous une clé de l'appel exact (`key`) et des valeurs des filtres (`params_key`). La page montre le cache tout de suite et le rafraîchit selon une cadence propre à chaque tableau de bord. Elle affiche l'heure du résultat (`storedAt`). *[Déduction : le cache est côté plateforme. Les outils nomment les résultats par `key` et `params_key`, et disent qu'un résultat « that can be stored reaches the artifact's page ».]*

**Le partage en direct (bêta).** Le partageur approuve une liste d'appels exacts, avec leurs règles. Les lecteurs choisissent les valeurs des filtres, refusées hors des règles. Les appels s'exécutent **avec les droits du partageur**. Si le partage est en pause, la page montre les derniers résultats.

**Les requêtes certifiées.** Ce sont des fichiers JSON dans une bibliothèque de l'organisation. Chacun donne l'appel exact, les règles des paramètres, une description, des filtres typés et des *hints* (comment tracer ou expliquer le résultat). Les graphiques qui s'en servent portent un badge. Une requête n'est certifiée que tant que l'appel est exactement celui-là.

**Ce qu'on en retient.** Il y a deux sortes d'objets. Le fil garde ses chiffres et ne rejoue rien ; l'artefact ne garde rien et rejoue tout. Les deux sections centrales de ce document en découlent (§5 et §6).

## 2. Ce qui existe déjà

| Pièce | Où | Ce qu'elle devient |
|---|---|---|
| Vérification du SQL sur l'arbre syntaxique (sqlglot) : un seul `SELECT`, des tables de la liste, aucune fonction inconnue ni dangereuse. Le SQL exécuté est celui que sqlglot réécrit | `python/src/bi_components/views.py`, `check_view` | **Inchangée** : elle vérifie `query_data`, puis chaque rejeu d'artefact |
| Signature HMAC-SHA256 des vues, clé dérivée du secret ; rien n'est stocké, car le jeton porte les vues ; revérification à chaque lecture | `ViewRegistry.register` / `resolve` | Elle signe chaque définition **séparément** (§6.2), pour qu'un artefact assemble des requêtes venues de plusieurs tours |
| Droits par table : chaque table lue est remplacée par ses lignes permises | `_secured` | **Inchangé**, à chaque `query_data` et à chaque rejeu |
| Une vue en CTE sous une requête en mode `table`, filtres limités aux colonnes de la vue, `meta.certified: false` | `views_engine`, `applicable_filters` | Le rejeu d'un artefact |
| `<source-view>` dans le bac à sable (`sandbox: 'engine'` dans `src/manifest.js`), écrit par le modèle depuis 1.10.0 | `src/manifest.js`, `extractViews` (`src/views.js`), `extract_views` | **La forme de l'artefact**, avec une signature (§6). N'est plus déprécié |
| `embedDashboard.load()` retire les `<source-view>` avant le frame… | `src/connectors/host-bridge.js` | …mais il ne passe pas les vues à `resolveQuery`. Le Host doit les extraire lui-même : le playground garde le jeton que le serveur lui a rendu (`answer.views`) et le joint à chaque lot. À reprendre (§6.2) |
| Le frame est une iframe dans une iframe : un document extérieur avec sa CSP (`connect-src 'none'`), qui relaie les messages au document du tableau de bord | `buildSrcdoc`, `buildDashboardDocument` (marqueur `<meta name="bi-components" content="embedded">`) | Le même montage pour l'iframe de la conversation, avec un autre marqueur (§5.3) |
| `window.dashboard = createDashboard(engine)` : un « moteur » n'est qu'un `query(spec) → { rows, meta }` ; les composants appellent `window.dashboard.query(spec)` | `src/dashboard.js`, `src/components/base_chart.js` | Le **moteur instantané** du fil est un moteur comme un autre (§5.4) |
| Requêtes nommées (`mode: "named"`), `named_queries=` des moteurs Python | `src/events.js`, `host-bridge.js`, `measures.py`, `metricflow.py`, `cube.py`, `dbt_semantic_layer.py` | Les requêtes certifiées, au format de Claude Data (§3.1) |
| Vocabulaire des formats : `eur`, `pct` (une **fraction** : `0.08` s'affiche « 8 % »), `int`, `dec`, devises ISO 4217 | `src/format.js`, `measures.py` | Le vocabulaire des colonnes déclarées. Pas de format `date` |
| Badge « Exploratory » / « Exploratoire » quand `meta.certified === false` | `base_chart.js`, `src/i18n.js` | Gardé ; un badge « Certifié » s'y ajoute |
| La boucle `Conversation` : **un** bloc HTML par réponse, « answer with the whole dashboard again », pas d'outils | `python/src/bi_components/conversation.py`, `src/conversation.js` | Elle gagne des outils (`query_data`, l'enregistrement d'un artefact) et rend un message, des entrées d'état et, s'il y a lieu, un artefact (§7) |
| Le playground : le Host dessine lui-même le fil (des paragraphes échappés et une carte « Dashboard »). Le panneau de droite est **une** iframe `embedDashboard` ; chaque réponse est une nouvelle version | `docs/examples/playground/frontend/playground_ui.js` | Réécrit (§10) |
| Open WebUI : le serveur d'outils rend une page HTML par appel de `show_dashboard` (`Content-Disposition: inline`), affichée dans une iframe **du message**, avec un jeton de droits valable 8 heures | `docs/examples/open-webui/server.py` | Un cas à part (§11, décision 13) |
| A2UI : le `Dashboard` écrit l'état des filtres dans le modèle de données (`/dashboard`) ; json-render : dans son magasin d'état ; Markdoc : rendu en HTML | `packages/a2ui/lit.js`, `packages/json-render/react.js`, `packages/markdoc/index.js` | Le résultat d'une requête peut y vivre de la même façon (§9) |

## 3. Ce qui reste de la version précédente

Ces décisions ne changent pas ; le détail et le pourquoi sont dans l'[historique de ce fichier](https://github.com/unytics/bi-components/commits/main/docs/todo/model-reads-data.md) (version a04392c).

### 3.1 `query_data`, et les deux cas

- L'agent appelle `query_data` :
    - **exploratoire**, le cas principal : `{ sql, params?, columns? }`. Ce sont les questions que personne n'a encore modélisées ;
    - **certifié** : `{ name, params, columns? }`, au **format des requêtes certifiées de Claude Data** (appel exact, paramètres `{{nom}}` sous règles JSON Schema, description, filtres typés, *hints*).
- Le serveur vérifie le SQL (`check_view`) ou les paramètres. Il exécute **avec les droits de la personne qui converse** (`_secured`), jamais avec un compte de service. Il enregistre et **signe** la définition.
- Il rend au **modèle** l'identifiant `q_…`, le schéma (nom, type, libellé, format), **des lignes bornées** (200 lignes ou 20 ko), l'heure du calcul et les avertissements. Il rend au **Host**, à part, l'entrée d'état complète (§5.2) et la définition signée.
- Un **mode « schéma seul »** (`rows: 0`) existe pour qui refuse que des chiffres partent chez le fournisseur du modèle.
- Les badges : « Exploratoire » (`meta.certified: false`) et « Certifié ».

### 3.2 Colonnes déclarées une fois, vraisemblance

- Le libellé et le format sont déclarés **une fois par colonne**, avec la requête (`columns`), et font partie de la définition signée. Le format vient de notre liste courte : `eur`, `pct` (une fraction : 0,08), `int`, `dec`, une devise ISO 4217.
- Sans déclaration, le libellé est le nom rendu lisible et le format suit le type. Le serveur ne devine rien d'après les noms de colonnes. Une colonne qui est exactement une dimension du dictionnaire en prend le libellé.
- **Le serveur vérifie la vraisemblance**, pas le sens, et avertit l'agent avant qu'il dessine. Par exemple : un `pct` dont les valeurs semblent déjà multipliées par 100, `int` sur des décimales, une colonne déclarée qui n'existe pas.

### 3.3 Signature, droits de qui regarde, pas de cache

- **Signature** HMAC-SHA256, clé dérivée de `BIC_VIEWS_SECRET` par usage (`"definitions"`), avec un numéro de clé. Le serveur n'exécute que ce qu'il a signé, et revérifie le SQL à chaque rejeu.
- **Un artefact rejoue avec les droits de la personne qui regarde**, par les cookies signés de la session de l'application. Jamais avec ceux du partageur (§3.4).
- **Pas de cache dans la bibliothèque.** Chacun garde ses résultats où il veut, ou s'en remet au cache de son moteur ; le moteur du premier client en a un. La documentation montre un exemple, dans un serveur d'exemple : un `dict` en mémoire, **clé = hash de la requête effective**, calculée après l'ajout des droits. Deux personnes aux droits différents ont donc deux entrées.
- **Le contrat** porte `meta.computed_at` (l'heure du calcul, affichée : « chiffres de 10 h ») et `refresh: true` dans la demande (un résultat frais, si le moteur le peut).

### 3.4 Ce qu'on ne copie pas

Le partage en direct avec les droits du partageur. Chez nous, un artefact s'exécute toujours avec les droits de la personne qui regarde, par sa session d'application. Un fil, lui, montre les chiffres calculés pour son auteur (§5.6).

### 3.5 Opt-in

La lecture n'est active que si le moteur la déclare : `capabilities.results` (`modes`, `rows`, `detail`). Sans elle, `query_data` n'est pas proposé, et tout marche comme en 1.11.0.

## 4. Le modèle : trois niveaux

```text
┌───────────────────────────── Host : la page de l'application ──────────────────────────────┐
│ session de la personne · appels à query_data et au serveur · enregistrement                │
│ garde : le texte du document de chaque conversation, les définitions signées,              │
│         les artefacts et leurs versions                                                    │
│                                                                                            │
│   embedConversation(…)                              embedDashboard(…) puis load(html)      │
│   ┌──────── iframe du fil (une seule) ─────────┐    ┌─ iframe du panneau (une seule) ──┐   │
│   │ <bi-message> … <bar-chart table="q_7f…">   │    │ l'artefact ouvert, un à la fois :│   │
│   │ <artifact-card ref="a_3" version="2">      │    │ <bar-chart table="q_7f…">        │   │
│   │ <script type="application/json"            │    │ <score-card measure="revenue">   │   │
│   │   data-bi-state="q_7f…"> colonnes, lignes  │    │ aucune donnée, aucun SQL : les   │   │
│   │ moteur instantané : aucune requête         │    │ <source-view> signées restent    │   │
│   │                                            │    │ chez le Host                     │   │
│   └────────────────────────────────────────────┘    └──────────────────────────────────┘   │
│        ▲ conversation, message, state,              ▲ STATE_SYNC, QUERY_RES                │
│        │ artifact-opened                            │                                      │
│        ▼ open-artifact, OPEN_REQ, DOWNLOAD_REQ      ▼ QUERY_REQ (mode table, sans SQL)     │
│                                                                                            │
│   open-artifact → le Host vérifie → load(html de l'artefact) dans l'iframe du panneau      │
│   (ouverte si fermée) → artifact-opened vers l'iframe du fil                               │
└────────────────────────────────────────────────────────┬───────────────────────────────────┘
                                                         │ requête + définitions signées
                                                         │ + session (cookies signés)
                                                         ▼
                                        serveur : vérifie la signature, check_view,
                                        _secured (droits de qui regarde), computed_at
```

- **Le Host** est le seul à avoir une session, un accès réseau et le droit d'écrire. Il appelle `query_data` pour le modèle, garde le texte des documents, ajoute les entrées d'état et les cartes, construit les artefacts, et répond aux requêtes des artefacts.
- **L'iframe du fil** reçoit des messages et des entrées d'état, et n'envoie aucune requête de données. Elle n'a pas de réseau (`connect-src 'none'`), comme le frame d'un tableau de bord.
- **L'iframe du panneau d'artefact**, c'est le frame d'aujourd'hui : une seule, à droite, créée par `embedDashboard`. Elle affiche un artefact à la fois ; ouvrir un autre artefact ou une autre version y charge un autre document (`dashboard.load(html, …)`), qui rejette les requêtes en vol, garde le thème et la personne qui regarde, et remet la sélection à zéro. Elle envoie des requêtes en mode `table` ou sémantique, jamais de SQL. Le Host y ajoute les définitions signées et la session.
- **Les deux iframes ne se parlent jamais directement.** Une carte du fil demande au Host d'ouvrir un artefact ; le Host décide.

**Pourquoi une iframe pour le fil.** Les messages contiennent du HTML écrit par le modèle. Le Host ne doit jamais le mettre dans sa propre page : le playground le dit déjà (« it never puts dashboard HTML in the page itself »), et c'est pour cela qu'il n'affiche aujourd'hui aucun graphique dans le fil. Une iframe par message chargerait la bibliothèque et ECharts autant de fois qu'il y a de messages. Une seule iframe pour le fil les charge une fois.

**Pourquoi une seule iframe de panneau.** On ne regarde qu'un artefact à la fois, et `embedDashboard` sait déjà recharger un autre tableau de bord dans la même iframe sans fuite entre les deux (les réponses tardives du précédent sont jetées). Plusieurs iframes chargeraient la bibliothèque autant de fois, pour rien.

**Pourquoi pas d'état dans l'artefact.** L'artefact est fait pour être partagé et rouvert par d'autres personnes, avec leurs droits. Des lignes enregistrées dedans seraient celles de l'auteur : une fuite dès qu'une autre personne l'ouvre. Il rejoue donc tout, et l'heure affichée dit de quand sont les chiffres.

## 5. Le fil : autonome, avec son état

### 5.1 Le document de la conversation

Le document est du HTML. Le Host le tient et l'enregistre ; l'iframe en affiche une copie.

```html
<bi-conversation lang="fr" title="Pourquoi le panier baisse ?">
  <bi-message role="user" id="m1"><p>Pourquoi le panier moyen baisse dans le Nord ?</p></bi-message>
  <bi-message role="assistant" id="m2">
    <p>L'écart vient surtout de trois magasins, et surtout le samedi.</p>
    <bar-chart table="q_7f3a9c2b" by="magasin" measure="ecart_panier" title="Écart du panier moyen"></bar-chart>
    <p>Lille 2 perd 8 % sur la famille X.</p>
  </bi-message>
  <bi-message role="assistant" id="m3">
    <p>Voici le tableau de bord.</p>
    <artifact-card ref="a_3" version="1" title="Panier moyen, Nord"></artifact-card>
  </bi-message>
  <script type="application/json" data-bi-state="q_7f3a9c2b">
  { "columns": [ { "name": "magasin", "type": "text", "label": "Magasin" },
                 { "name": "ecart_panier", "type": "decimal", "label": "Écart du panier", "format": "pct" } ],
    "rows": [ { "magasin": "Lille 2", "ecart_panier": -0.08 }, … ],
    "row_count": 42, "computed_at": "2026-12-09T10:00:00Z", "certified": false,
    "definition": { "sql": "select …", "columns": [ … ], "dialect": "duckdb", "signature": "v1.k3.…" } }
  </script>
</bi-conversation>
```

- **Les balises du fil citent un identifiant** : `table="q_7f3a9c2b"`. Pour un identifiant, `measure`, `by` et les autres attributs nomment des **colonnes du résultat**. Plusieurs graphiques de plusieurs messages peuvent citer la même entrée.
- **Une entrée par identifiant**, dans son propre `<script type="application/json" data-bi-state="…">`. Le Host ajoute une entrée sans réécrire les autres. Le navigateur n'interprète jamais ce contenu, et `<` y est écrit `<`, comme le fait déjà le serveur d'Open WebUI, pour qu'aucun texte ne ferme l'élément.
- **L'entrée garde toutes les lignes**, pas seulement l'extrait que le modèle a vu (dans la limite de la décision 3). C'est la seule copie des données de la conversation.
- **L'entrée garde aussi la définition signée.** C'est elle qui permettra de créer un artefact plus tard, même après réouverture (§6.3). Elle ne permet rien dans le fil : le Host n'accepte **aucune requête** de l'iframe du fil (§8).

### 5.2 Qui écrit quoi

- **Le modèle** écrit le texte et les balises de ses messages. Il ne voit que l'extrait borné rendu par `query_data`.
- **Le Host** écrit tout le reste : il enveloppe les messages (`<bi-message>`), ajoute les entrées d'état (le résultat complet de `query_data`, calculé avec les droits de la personne qui converse) et les cartes d'artefact.
- **Ce que le modèle écrirait à la place du Host est retiré** avant l'affichage et l'enregistrement : `<script data-bi-state>`, `<artifact-card>`, `<bi-message>`, `<bi-conversation>`. Le validateur le signale au modèle (`host-only`).
- **Le Host garde le texte.** Il ajoute les messages et les entrées à son texte, puis les envoie à l'iframe, qui les ajoute à son DOM. Il ne relit jamais le DOM de l'iframe : un script du frame qui le modifierait ne changerait rien à ce qui est enregistré.

### 5.3 Enregistrer, rouvrir

- **Enregistrer, c'est garder le texte du document tel quel**, sans étape d'export : il est déjà complet. Le Host le range où il veut (sa base, ses fichiers).
- **Rouvrir, c'est le charger.** `embedConversation` en fait le document de l'iframe, avec le marqueur `<meta name="bi-components" content="conversation">`. Les graphiques réaffichent les chiffres de l'époque, avec leur heure, **sans aucune requête au serveur**. C'est ce que fait Claude dans son fil.
- Supprimer un artefact ne touche pas au fil : la carte reste, et le Host répond « artefact supprimé » au clic.

### 5.4 Le moteur instantané

- Dans l'iframe du fil, `bi-components.js` lit le marqueur et installe `window.dashboard = createDashboard(stateEngine)`. Ce moteur lit les `<script data-bi-state>` du document et suit ceux qui arrivent.
- Il répond **par identifiant** : une requête `{ mode: "table", table: "q_7f3a9c2b", metrics, dimensions, sort_by, limit }` est servie avec les lignes de cette entrée. Le moteur projette les colonnes, trie, coupe à `limit`, et rend `meta` avec les libellés, les formats, `certified` et `computed_at`.
- **Il ne ré-agrège pas** (décision 5) : `by` doit couvrir le grain du résultat, ses colonnes non numériques. Sinon le validateur refuse et propose de redemander groupé autrement.
- **Ce qui n'a pas de sens dans le fil est refusé par le validateur**, avec un message qui dit où le faire : les filtres et le clic croisé (décision 4), `compare` (le modèle calcule la comparaison dans son SQL), `<source-*>`, `<script>` (§8).
- C'est du JavaScript pur, sans DuckDB : quelques centaines de lignes de résultat ne demandent ni WASM ni réseau. Testable dans Node (`src/connectors/state_engine.js`).

### 5.5 Le streaming

- Le texte arrive par morceaux : le Host envoie `message` avec `{ id, delta }`, et l'iframe ajoute le texte au message en cours.
- **Une balise n'est dessinée qu'une fois son bloc fermé et validé.** Jusque-là, le message montre « graphique en cours ». Le Host ne garde dans son texte que le message final, une fois validé (`{ id, html, done: true }`).
- Une correction demandée par le validateur ne se voit pas : seul le message accepté entre dans le document.

### 5.6 Partager une conversation

**Le fil montre les chiffres de son auteur**, calculés avec ses droits, à l'heure de chaque entrée. Une personne à qui l'on montre la conversation voit donc ces chiffres-là, même si ses droits sont plus étroits. C'est le comportement d'un fil chez Claude. Il faut l'écrire dans le guide de sécurité, et le Host doit le dire à côté du fil partagé : « chiffres calculés pour Marie D., le 9 décembre à 10 h ». La bibliothèque ne partage rien ; elle fournit la mention. Pour montrer des chiffres avec les droits de qui regarde, on partage un artefact.

## 6. L'artefact : sans état, il rejoue

### 6.1 Ce qu'il contient

```html
<source-view name="q_7f3a9c2b" signature="v1.k3.Zm9v…" refresh="1h">
select magasin, avg(panier) - avg(panier_ref) as ecart_panier from tickets group by 1
</source-view>
<h1>Panier moyen, Nord</h1>
<score-card measure="avg_order_value" compare="year"></score-card>
<bar-chart table="q_7f3a9c2b" by="magasin" measure="ecart_panier" title="Écart du panier moyen"></bar-chart>
```

- Des balises qui interrogent : soit `table="q_…"` sur une `<source-view>` signée, soit des **mesures nommées**, comme aujourd'hui. Les deux se mélangent dans un même artefact.
- **Aucune ligne, aucun état.** Le contenu d'une `<source-view>` est le SQL vérifié ; la signature l'atteste ; `refresh` donne la cadence (décision 10), hors de la signature.
- Les badges, l'heure du calcul (« chiffres de 10 h »), « Actualiser » (`refresh: true`), la cadence, `manual` compris : comme dans la version précédente.

### 6.2 Où vit le SQL signé, ce que le frame envoie

**Décision proposée : le SQL signé vit en clair dans le document de l'artefact, dans `<source-view name signature>`, et ne va jamais au frame.**

1. Le Host enregistre l'artefact avec ses `<source-view>` signées. Le SQL reste lisible (la vue « Code » du panneau le montre), et l'artefact se suffit à lui-même : on peut le copier et l'enregistrer ailleurs sans perdre ses définitions.
2. À l'ouverture, `embedDashboard.load()` **retire les `<source-view>`** avant de remettre le HTML au frame. C'est le geste d'aujourd'hui (`extractViews`). Ce qui change : il **garde** les définitions et les passe à `resolveQuery(spec, { views })`. Le Host n'a plus à les extraire lui-même ni à tenir un jeton à part, comme le fait aujourd'hui le playground.
3. **Le frame envoie ce qu'il envoie déjà** : `{ mode: "table", table: "q_7f3a9c2b", metrics: ["ecart_panier"], dimensions: ["magasin"], filters, refresh? }`. `sanitizeSpec` le vérifie comme aujourd'hui (des noms, pas de `where`, pas de requête). Le frame ne peut nommer qu'une vue que le Host a extraite d'un artefact enregistré.
4. Le Host envoie au serveur la demande, les définitions signées des vues qu'elle cite et la session de la personne. Le serveur **vérifie la signature**, refait `check_view`, applique `_secured` avec les droits de **cette** personne, filtre par la page sur les colonnes de la vue, et rend les lignes avec `meta.computed_at`.
5. **Une `<source-view>` sans signature valide n'est jamais exécutée.** Le serveur répond « définition à re-signer » ; le reste de la page marche.

**Pourquoi.** Le frame ne doit jamais pouvoir faire exécuter un SQL que le serveur n'a pas signé. Le SQL ne passe donc jamais par le frame, et le serveur ne croit que sa propre signature, pas le Host ni le stockage. Ce sont exactement la doctrine et le mécanisme de [source-view.md](source-view.md#21-le-canal-qui-transporte-le-sql) (option B : le SQL va du Host au serveur, le frame ne connaît que le nom), avec deux changements : une signature par définition au lieu d'un jeton par tableau de bord, et des définitions lues dans l'artefact au lieu d'un jeton gardé à côté. Une signature par définition permet à un artefact d'assembler des requêtes venues de plusieurs tours de la conversation. Une personne qui copie une `<source-view>` signée dans un autre artefact obtient la même requête, avec ses propres droits : rien de plus que ce que l'artefact d'origine lui montrait.

**Un `measure` de `q_…` nomme une colonne, pas une expression.** En mode `table` aujourd'hui, `measure="sum(revenue)"` est une expression que le compilateur agrège. Sur une vue issue de `query_data`, le compilateur prend la colonne telle quelle, sans `group by` (pas de ré-agrégation, décision 5). Le validateur connaît la différence : la table est un identifiant `q_…` dont il a les colonnes.

### 6.3 Créer un artefact depuis la conversation

1. Le modèle appelle un outil, `save_artifact({ title, html, artifact? })` (décision 7). `html` contient des balises, avec `table="q_…"` ou des mesures nommées. Avec `artifact`, c'est une nouvelle version d'un artefact existant de la conversation.
2. Le Host vérifie (le validateur, avec les colonnes de chaque identifiant), puis **construit le document de l'artefact** : il retire toute `<source-view>` écrite par le modèle et ajoute une `<source-view>` signée pour chaque identifiant utilisé, prise dans la définition de son entrée d'état. **Sans les lignes.** La bibliothèque fournit la fonction : `buildArtifact(html, entries)` en JavaScript, `build_artifact` en Python.
3. Le Host l'enregistre, avec son identifiant et son numéro de version, puis ajoute une `<artifact-card>` au message (§7).
4. **Une modification demandée donne une nouvelle version du même artefact.** Le modèle réécrit l'artefact en entier, comme aujourd'hui. Les versions précédentes restent ouvrables depuis leur carte.

**Les artefacts écrits à la main ou par 1.10.0** gardent leurs `<source-view>` non signées, écrites par le modèle. Le serveur les vérifie et les signe au moment de la réponse (`Conversation(views=)`, inchangé) ; à partir de cette version, il écrit la signature dans la balise. Rien n'est cassé.

## 7. Les cartes d'artefact, et le protocole

### 7.1 La carte

`<artifact-card ref="a_3" version="2" title="Panier moyen, Nord">` est **ajoutée par le Host**, jamais par le modèle, quand un artefact est créé ou modifié. Elle montre un titre, un numéro de version et « Ouvrir ».

1. Au clic, l'iframe du fil envoie `open-artifact` `{ ref, version }` au Host.
2. Le Host vérifie que l'artefact appartient à cette conversation et que la personne a le droit de l'ouvrir. Il charge le HTML de l'artefact demandé (la version demandée) dans **l'iframe du panneau**, avec `dashboard.load(html, …)`, et ouvre le panneau s'il est fermé. C'est la même iframe pour tous les artefacts : celle du fil n'est jamais touchée.
3. Il répond `artifact-opened` `{ ref, version }` à l'iframe du fil, qui met la carte en évidence (« ouvert »).

**Sans Host**, par exemple un document exporté ouvert seul, la carte reste lisible (titre, version) mais n'ouvre rien ; elle dit « s'ouvre dans l'application » (décision 9).

### 7.2 Le protocole entre le fil et le Host

| Sens | Message | Contenu |
|---|---|---|
| Host → fil | `conversation` | Après `BRIDGE_READY` : `{ id, title, lang, theme, readOnly }` |
| Host → fil | `message` | `{ id, role, delta }` pendant le streaming ; `{ id, role, html, done: true }` pour le message validé |
| Host → fil | `state` | `{ id, entry }` : une entrée d'état, ajoutée au DOM avant le message qui la cite |
| Host → fil | `artifact-opened` | `{ ref, version }` une fois l'artefact chargé dans l'iframe du panneau, ou `{ ref: null }` quand le panneau se ferme |
| Host → fil | `STATE_SYNC` | Le thème, la langue : le message existant |
| fil → Host | `BRIDGE_READY`, `RUNTIME_ERROR`, `SIZE` | Les messages existants |
| fil → Host | `open-artifact` | `{ ref, version }`, vérifié par le Host |
| fil → Host | `OPEN_REQ`, `DOWNLOAD_REQ` | Les messages existants, sous les mêmes options : un lien ; le CSV des lignes d'une entrée, que la personne voit déjà |
| fil → Host | `QUERY_REQ` | **Refusé** : le fil ne demande jamais de données |

Dans le code, les noms suivront la convention de `host-bridge.js` (`OPEN_ARTIFACT_REQ`, `MESSAGE`, `STATE_ENTRY`…) ; ceux du tableau sont ceux de la discussion.

### 7.3 `embedConversation`, symétrique d'`embedDashboard`

```js
const conversation = embedConversation(container, {
  document: saved,                        // le texte enregistré, ou rien pour une nouvelle conversation
  onOpenArtifact: ({ ref, version }) => …, // le Host vérifie, panel.load(html) dans l'iframe du panneau, rend true ou false
  onChange: (text) => store(text),         // le texte du document a changé : à enregistrer
  downloads, links, lang, theme, resources, css,
});
conversation.addMessage({ role: 'user', html });
const id = conversation.startMessage({ role: 'assistant' });
conversation.appendText(id, delta);              // streaming
conversation.addState('q_7f3a9c2b', entry);      // seul chemin vers l'état
conversation.finishMessage(id, html);            // validé ; les balises Host-only sont retirées
conversation.addArtifactCard(id, { ref, version, title });
conversation.artifactOpened({ ref, version });
conversation.text;                               // le document, à enregistrer tel quel
conversation.definitions();                      // { q_…: définition signée }, pour buildArtifact
conversation.destroy();
```

Le même découpage qu'`embedDashboard` : la bibliothèque crée l'iframe, tient le pont et vérifie les messages ; le Host décide (`onOpenArtifact`) et stocke (`onChange`). Elle ne stocke rien et ne parle à aucun serveur.

## 8. Sécurité

**Qui écrit l'état.** Seul le Host, par `addState`, avec le résultat que le serveur lui a rendu pour la personne qui converse. Ce que le modèle écrit à la place est retiré (§5.2). Le Host ne relit jamais le DOM de l'iframe : le document enregistré est son texte à lui. Les entrées ne sont pas signées (décision 15) : le stockage du Host fait foi, comme pour le texte des messages.

**Le fil ne demande rien.** Le Host refuse `QUERY_REQ` de l'iframe du fil : aucune requête, pas même rejouée. La définition signée qu'une entrée contient n'y sert à rien. Ailleurs, elle ne fait exécuter que la même requête, avec les droits de qui la présente.

**Pas de script dans le fil.** Le validateur refuse `<script>` et les graphiques sur mesure dans un message. Ils restent permis dans un artefact. Un script du fil lirait toutes les entrées de la conversation et pourrait réécrire l'affichage des autres messages : des chiffres faux, présentés comme ceux de l'outil. Il n'a pas de réseau, mais le fil doit montrer ce que le serveur a calculé, rien d'autre.

**Signature.** Le serveur n'exécute une `<source-view>` d'artefact que si sa signature est la sienne, et refait `check_view` à chaque fois. Le frame d'un artefact n'envoie jamais de SQL, seulement des noms (§6.2). Sans la signature, l'adresse du serveur deviendrait une console SQL pour toute personne connectée.

**Droits.** Dans le fil, ce sont ceux de **l'auteur**, figés au calcul (§5.6). Dans un artefact, ce sont **toujours** ceux de la personne qui regarde, tirés des cookies signés de la session de l'application ; jamais ceux du partageur. Le cache d'exemple calcule sa clé après les droits.

**`open-artifact`.** C'est une demande, pas un ordre. Le Host vérifie que l'artefact est celui de la conversation et que la personne peut l'ouvrir. Un frame qui forgerait la demande n'ouvre rien de plus que ce que les cartes du Host proposent.

**Ce qui part chez le fournisseur du modèle.** L'extrait borné que rend `query_data`, pas l'état complet, que le modèle ne voit jamais. Le texte du guide est celui de la décision 14.

**Un document exporté contient des données.** Il contient les lignes de la conversation : c'est un fichier de données, à traiter comme tel. Le Host peut refuser l'export. À l'import d'un document venu d'ailleurs, le Host retire l'état ou le marque « non vérifié » (décision 15).

## 9. Les chats qui affichent eux-mêmes des composants : A2UI, Markdoc, json-render

**Le principe.** Un composant BI est un composant comme les autres de ces protocoles. Le chat existant affiche le texte et les composants ; on ne lui impose ni notre iframe de fil ni notre document. Ce qu'il faut, c'est que **le résultat lu par l'agent vive dans le message**, ou dans ce que le protocole conserve avec lui, pour que le chat le garde avec le fil. Les règles du §5 s'appliquent : l'entrée est écrite par le serveur de l'agent (le « Host » de ce chat), jamais par le modèle, et les balises citent l'identifiant.

**Ce que dit le code aujourd'hui** (vérifié dans `packages/` et `docs/examples/generative-ui/`) :

- les composants y tournent **dans la page**, pas dans un frame sandboxé ; ils restent déclaratifs (pas de script), ce qui est acceptable ;
- ils interrogent **une connexion par page** : « one connection per page: the components of every surface of the page ask the engine of the last Dashboard shown » (`packages/a2ui/lit.js`). Dans les exemples, une seule `<source-table>` sert toutes les réponses, et « a filter of one answer filters all » ;
- le `Dashboard` d'A2UI écrit déjà l'état des filtres dans le **modèle de données** de la surface (`dataModel.set('/dashboard', …)`). Celui de json-render l'écrit dans le **magasin d'état** (`useStateStore`, `STATE_PATH = '/dashboard'`). Markdoc rend du HTML et n'a pas de modèle de données.

**Ce que ça implique, protocole par protocole.**

| Protocole | Où vit l'entrée | Comment les composants la lisent | Conservée par le chat ? |
|---|---|---|---|
| **A2UI 1.0** | Un message `updateDataModel` `{ surfaceId, path: "/bi/results/q_7f3a9c2b", value: entrée }`, envoyé par le serveur de l'agent après `query_data`. A2UI sépare déjà les mises à jour des données des composants, et les lie par chemin | Le `Dashboard` lit `/bi/results` dans le modèle de données de sa surface et installe le moteur instantané ; les composants écrivent `"table": "q_7f3a9c2b"` | Oui, si le chat garde les messages A2UI, ce qu'il fait pour réafficher les surfaces |
| **json-render** | `spec.state.bi.results.q_7f3a9c2b` : la spec a un état initial (`initialState: spec.state` dans l'exemple) et des liaisons `$state` | Le `Dashboard` lit l'état du magasin et installe le moteur instantané ; `"table": "q_7f3a9c2b"` dans les props | Oui : l'état est dans la spec, la spec est dans le message |
| **Markdoc** | À côté du texte du message, dans le stockage du chat (`{ markdoc, results: { q_…: entrée } }`). Au rendu, le Host ajoute un `<script type="application/json" data-bi-state>` au HTML. Markdoc refuse le HTML brut : le modèle **ne peut pas** écrire cet élément, ce qui règle « seul le Host écrit l'état » | Le même moteur instantané que dans notre fil, qui lit les éléments de la page | Oui, si le chat garde le champ `results` avec le message. C'est à lui de le faire |

**Où vit l'état** : dans le message, ou dans le modèle de données du protocole, donc conservé par le chat comme le reste du fil. Rien chez nous.

**Les artefacts.** Aucun de ces protocoles n'a d'artefact au sens de Claude. L'équivalent est un tableau de bord que l'application enregistre : `a2uiToDashboardJson` donne déjà les balises d'une surface, et `buildArtifact` y ajoute les `<source-view>` signées. Ouvrir l'artefact reste l'affaire du chat (un panneau, une page), avec une iframe `embedDashboard` qu'il recharge d'un artefact à l'autre.

**On est bon ? Oui pour le principe, non pour le code tel qu'il est.** Les trois protocoles ont un endroit conservé avec le message pour y mettre l'entrée, et ce sont les mêmes balises. Les trous, franchement :

1. **Une connexion par page.** Le moteur instantané doit être celui de la page et réunir les entrées de toutes les surfaces ou de tous les messages. C'est possible, puisque les identifiants sont uniques. Mais un `Dashboard` qui a aussi une `source` vivante (des mesures nommées) devient un moteur mixte : `table="q_…"` va à l'état, le reste à la source. Ce n'est pas écrit.
2. **Les filtres partagés entre les réponses.** Un filtre `region` d'une réponse filtrerait toutes les entrées qui ont une colonne `region`. La décision 4 (pas de filtre dans le fil) le règle aussi ici, mais le validateur des catalogues doit l'appliquer.
3. **`deleteSurface` emporte le modèle de données** de la surface. Une entrée citée par une autre surface disparaît. Il faut écrire l'entrée dans chaque surface qui la cite, ou la refuser hors de sa surface.
4. **La taille.** Des milliers de lignes dans un message A2UI ou une spec json-render alourdissent le transport et l'historique du chat. Les plafonds de la décision 3 s'appliquent, et certains chats auront besoin de plus bas.
5. **Personne ne vérifie qui a écrit l'entrée.** Dans A2UI et json-render, le modèle peut écrire `updateDataModel` ou `state` lui-même. Le serveur de l'agent doit retirer ce que le modèle écrit sous `/bi/results`. Nos validateurs (`validateA2ui`, `validateSpec`) devront le signaler.
6. **Le gel.** La [stratégie](strategy.md#5-le-gel-ce-qui-est-gele-ce-qui-ne-lest-pas) gèle les catalogues A2UI et json-render : pas de fonction nouvelle sans un utilisateur qui la demande. Les points 1 à 5 sont des fonctions nouvelles. Markdoc n'est pas gelé. D'où la décision 16.

## 10. Le playground réécrit

### 10.1 Aujourd'hui

- `playground_ui.js` (601 lignes) dessine lui-même le fil : des paragraphes de texte échappé (`paragraphs`) et une carte « Dashboard · Version n » par réponse qui a un tableau de bord. **Aucun graphique dans le fil.**
- Le panneau de droite est **une** iframe `embedDashboard`. Une carte, ou les flèches de version, y chargent le tableau de bord d'une réponse : chaque réponse en est une nouvelle version. Les vues « Code » et « Prompt » sont à côté.
- Les conversations enregistrées (`core/conversations.py`, huit) sont des listes `{ role, text, dashboard: { title, html } }`. Leurs tableaux de bord interrogent les moteurs du serveur (le fichier de mesures, MetricFlow, le dbt Semantic Layer) ou Cube depuis la page, avec les droits du profil choisi (« Viewing as »). La conversation « Exploration » contient des `<source-view>` écrites par le modèle. Le serveur les signe à l'ouverture (`views_token`), et la page joint le jeton à chaque lot.
- Avec un modèle branché, `POST /api/ask` rend une réponse entière (pas de streaming), vérifiée par `Conversation`.
- Les tests : `test_playground.py` (837 lignes : le bundler, la validation des requêtes, les droits, les moteurs, les conversations enregistrées, le modèle, Cube). Côté navigateur, il n'y a **aucun test de l'interface du playground** : `tests/e2e/run.mjs` teste « playground with Cube » sur une page à part (`tests/e2e/pages/cube_sandbox_host.html`), et `tests/apps.e2e.mjs` se sert seulement de son serveur FastAPI pour les apps d'exemple.

### 10.2 Ce qu'il devient

- **Le fil devient une iframe**, créée par `embedConversation`, qui occupe la colonne du milieu. Le Host garde la barre latérale (les conversations, le profil, le moteur, le thème), l'en-tête et la zone de saisie. `renderThread` disparaît : le Host appelle `addMessage`, `addState` et `addArtifactCard`.
- **Le panneau de droite devient le panneau d'artefact** : la même et unique iframe `embedDashboard`, rechargée par `load` comme aujourd'hui dans `renderPanel` (requêtes en vol rejetées, thème et profil gardés, sélection remise à zéro), avec ses vues « Preview », « Code » (le HTML de l'artefact, `<source-view>` signées comprises, affiché comme texte) et « Prompt ». `onOpenArtifact` y charge l'artefact demandé et ouvre le panneau s'il est fermé. Les flèches de version passent d'une version à l'autre **du même artefact**, plus d'une réponse à l'autre.
- **Les profils montrent le modèle en une manipulation.** Changer de profil fait rejouer l'artefact avec les droits du nouveau profil, et ne change pas le fil, qui garde les chiffres de son auteur. Une mention le dit au-dessus du fil (« chiffres calculés pour : tous les pays, le … »). Changer de moteur fait de même pour l'artefact.
- **Le streaming** : `POST /api/ask` devient un flux (SSE) de `delta`, d'entrées d'état et du message validé, que le Host passe à `appendText`, `addState` et `finishMessage`. Les conversations enregistrées n'ont pas besoin de streaming.

### 10.3 Les conversations enregistrées

- **Elles deviennent des documents** : le texte d'une conversation, avec ses messages, ses entrées d'état et ses cartes. Les artefacts sont rangés à côté, avec leurs versions.
- **Migration** des huit conversations : chaque `dashboard` d'un message devient une version d'un artefact (les tableaux de bord successifs d'une conversation sont les versions du même artefact), et le message reçoit une `<artifact-card>`. Le texte devient un `<bi-message>`. Ces tableaux de bord, faits de mesures nommées, n'ont pas besoin d'état : ce sont des artefacts du mode existant. Un script fait la conversion une fois, puis `conversations.py` produit les documents.
- **« Exploration »** devient la conversation qui montre `query_data` : le modèle lit les chiffres, dessine dans le fil (avec des entrées d'état), puis enregistre un artefact dont les `<source-view>` sont signées. **Une nouvelle conversation enregistrée** montre la lecture de bout en bout : « pourquoi le panier baisse ? ».
- **Les lignes des entrées enregistrées sont celles que le SQL donne sur les données d'exemple.** Un test les recalcule à chaque exécution et échoue si elles changent : l'enregistrement ne peut pas dériver des données.
- **Les signatures** ne peuvent pas être écrites dans les fichiers, puisque le secret du serveur déployé n'est pas dans le dépôt. Le serveur signe les définitions des documents enregistrés au démarrage, comme `views_token` le fait aujourd'hui.

### 10.4 Ce qui casse, ce qui est réutilisé

- **Casse** : `renderThread`, la carte « Dashboard · Version n », les versions comptées par réponse, le jeton de vues gardé à côté (`inst.views`, `answer.views`, le champ `views` des lots), le format des conversations enregistrées et les tests qui le lisent (`ConversationsTest`, une partie de `ModelTest`). L'adresse `?c=<id>` reste.
- **Réutilisé** : le squelette, la barre latérale, le menu (profils, moteurs, thème), le panneau et ses vues, les lots de requêtes et `resolveQuery` (Cube compris), les deux serveurs (FastAPI et Streamlit, qui sert la même page dans un composant), les moteurs, les droits, `exploration.py`, le bundler.
- **Les tests à adapter ou à écrire** :
    - `test_playground.py` : chaque document enregistré passe le validateur, chaque `table="q_…"` a son entrée, chaque artefact rejoue sans erreur sur chaque moteur, aucune entrée n'est écrite par le « modèle », les lignes enregistrées égalent celles du SQL, `ask` rend un message, des entrées et un artefact ;
    - **un premier test navigateur du playground** (Playwright, dans `tests/e2e/run.mjs`, sur le serveur FastAPI comme `tests/apps.e2e.mjs`) : le fil s'affiche dans une iframe sans aucune requête de données ; un clic sur une carte ouvre l'artefact et met la carte en évidence ; un clic sur une autre carte recharge la **même** iframe du panneau, sans réponse tardive du précédent ; changer de profil change l'artefact, pas le fil ; le frame du fil n'a pas de réseau ;
    - « playground with Cube » reste valable : il teste le panneau, qui ne change pas.

### 10.5 La taille

- Dans la bibliothèque (PR f à i du §12) : environ une semaine et demie, dont `embedConversation` et le runtime du fil (L).
- Dans le playground (PR j) : **M à L**, deux à quatre jours. Environ un tiers de `playground_ui.js` est remplacé (le fil, les versions, le jeton), la migration des huit conversations se fait par script, il y a une conversation nouvelle, le SSE dans FastAPI (Streamlit peut rester sans streaming), et le premier test navigateur.

## 11. Ce que ça implique ailleurs

- **La bibliothèque** : `src/connectors/state_engine.js` ; le runtime du fil (`bi-message`, `artifact-card`, la lecture de l'état, le streaming) derrière le marqueur `conversation` ; `embedConversation` dans `bi-components-host.js` ; `embedDashboard` qui passe les vues à `resolveQuery` ; `buildArtifact` ; `refresh` dans `sanitizeSpec` ; `meta.computed_at` affiché ; le badge « Certifié ».
- **Le pont du Host** (`host-bridge.js`) : un second pont, celui du fil, avec la liste fermée des messages du §7.2 ; `QUERY_REQ` refusé ; le pont des artefacts inchangé, sauf les vues et `refresh`.
- **Le validateur** (JavaScript et Python) : `table="q_…"` (identifiant connu, colonnes, types, grain), les éléments Host-only refusés (`host-only`), ce qui est refusé dans le fil (filtres, `compare`, `<script>`, `<source-*>`), `<source-view>` signée dans un artefact.
- **Le manifeste et la référence du modèle** : la règle « une table `q_…` : `measure` et `by` nomment ses colonnes » ; les éléments Host-only marqués comme tels, absents de la référence ; `query_data` et `save_artifact` décrits dans la référence quand `capabilities.results` existe ; le budget de la référence mesuré (`scripts/sizes.json`).
- **Les évaluations** : des cas avec des réponses d'outil enregistrées (`bi-components eval --read`) ; des balises du fil qui citent les bonnes colonnes ; un artefact qui reprend les bons identifiants. Les trois modes de la décision 17.
- **La documentation** : *Generative AI* (le fil et l'artefact), *Security model* (§8, la mention du partage, le texte de la décision 14), *Sandbox* (`<source-view>` signée, plus de jeton à part), *API* (`embedConversation`, le protocole, `buildArtifact`, `resolveQuery(spec, { views })`).
- **Les apps d'exemple** : rien pour celles qui affichent un tableau de bord sans conversation. **Open WebUI** est un cas à part (décision 13) : il affiche le HTML renvoyé par un outil dans une iframe du message. Nous ne contrôlons ni son fil ni ses panneaux.
- **Le serveur MCP** : `query_data` transmis au moteur ; un client MCP Apps affiche lui aussi une interface par résultat d'outil, dans le message. C'est le même cas qu'Open WebUI.

## 12. Les décisions ouvertes

Chacune a une recommandation, prise par défaut tant que le mainteneur n'a pas dit autre chose.

1. **`table="q_…"` ou `query="q_…"` ?**
   *Recommandation* : **`table=`**. La même balise marche dans le fil et dans l'artefact, où `q_…` est le nom d'une `<source-view>`, sans rien réécrire. Pas d'attribut nouveau, et le validateur sait qu'un identifiant `q_…` a des colonnes, pas des expressions. Le coût : `measure` ne veut pas dire la même chose sur `table="orders"` (une expression) et sur `table="q_…"` (une colonne) ; le validateur et la référence le disent.
2. **La forme du composant d'état.**
   *Recommandation* : un `<script type="application/json" data-bi-state="q_…">` **par entrée**, plutôt qu'un `<bi-state>` ou un seul bloc. Inerte, lu par `JSON.parse`, ajouté sans réécrire les autres entrées.
3. **Les plafonds.**
   *Recommandation* : pour le modèle, 200 lignes ou 20 ko par appel et 5 appels par tour (inchangé). Pour l'état, 5 000 lignes ou 1 Mo par entrée et 20 Mo par conversation. Au-delà, l'entrée est coupée (`truncated: true`) et les graphiques qui la citent disent « résultat coupé à 5 000 lignes ». Refuser les lignes de détail sans agrégat, sauf `results.detail: true`.
4. **Filtres et interactions dans le fil.**
   *Recommandation* : **aucun**. Pas de composant de filtre, pas de clic croisé, pas de `compare` dans un message. Le fil sert à lire ; on filtre dans un artefact. C'est aussi ce qui évite qu'un filtre d'un message filtre les autres, ici comme dans A2UI ou Markdoc.
5. **Ré-agréger un résultat ?**
   *Recommandation* : non, dans le fil comme dans l'artefact. `by` couvre le grain du résultat, sinon le validateur propose de redemander groupé autrement. Dans un artefact, un filtre de la page sur une colonne du résultat entre dans la requête rejouée ; sur une autre colonne, le composant dit « non filtré par X ».
6. **Signatures dans le document du fil.**
   *Recommandation* : garder la définition signée dans l'entrée, visible du frame (une « Voir la requête » devient possible). Elle n'ouvre aucun chemin : le fil ne peut rien demander, et ailleurs elle s'exécute avec les droits de qui la présente.
7. **Comment le modèle crée ou modifie un artefact.**
   *Recommandation* : un outil, `save_artifact({ title, html, artifact? })`, comme les artefacts de Claude, et puisque `Conversation` gagne de toute façon une boucle d'outils. Pour les Hosts sans outils, un bloc ` ```html artifact ` reconnu par `Conversation`.
8. **Ce que devient `Conversation.ask`.**
   *Recommandation* : il rend `message` (le HTML validé du message), `state` (les entrées calculées pendant le tour), `artifact` (`{ ref?, title, html }` construit par `build_artifact`) et `history`. Il garde `html` tant qu'il y a un artefact, pour les Hosts de 1.11.0.
9. **La carte sans Host.**
   *Recommandation* : un lien seul (titre, version, « s'ouvre dans l'application »), pas de copie figée. Une copie figée mettrait des lignes dans un objet fait pour ne pas en avoir.
10. **Les champs du contrat et la cadence.**
    *Recommandation* : `meta.computed_at` (ISO 8601, UTC) et `refresh: true`, comme avant. La cadence est un attribut `refresh` de chaque `<source-view>` de l'artefact, hors de la signature (`15m`, `1h` par défaut, `1d`, `manual`). Une requête de mesures nommées prend la cadence de l'artefact (`<meta name="bi-refresh" content="1h">`, écrit par le Host).
11. **Clé, identifiant, rotation, taille.**
    *Recommandation*, inchangée : `BIC_VIEWS_SECRET`, clé dérivée par usage, numéro de clé ; `q_` et 8 caractères hexadécimaux du hash de la définition ; les anciennes clés acceptées pendant une période (`BIC_VIEWS_SECRET_PREVIOUS`), puis « définition à re-signer », re-signature réservée à qui peut modifier l'artefact, avec un `check_view` refait ; 20 ko de SQL par définition, 50 définitions par artefact.
12. **Les moteurs sans SQL** (Cube, dbt Semantic Layer, MetricFlow, Supabase RPC).
    *Recommandation* : la `<source-view>` d'un tel moteur contient la **requête du contrat** en JSON au lieu de SQL, avec `kind="semantic"` ou `kind="named"`, signée de la même façon. Les colonnes du résultat sont les mesures et les dimensions, avec les libellés du dictionnaire. Le fil n'y voit aucune différence.
13. **Quel Host d'abord, et Open WebUI.**
    *Recommandation* : le premier client a besoin d'Open WebUI. Là, **chaque message est un document autonome** : la page renvoyée par l'outil contient ses balises et ses propres entrées d'état, et la relire réaffiche les chiffres sans requête. C'est notre fil réduit à un message, avec le même moteur instantané. Un artefact y est une page du serveur d'outils (`/artifacts/{id}`), ouverte dans un nouvel onglet, qui rejoue avec les droits de la session sur ce serveur. Le modèle complet à trois niveaux arrive d'abord dans le playground, qui sert de démonstration et de référence.
14. **Ce qu'on dit sur la confidentialité.**
    *Recommandation*, dans le guide de sécurité : « Avec la lecture activée, les lignes que l'outil rend au modèle, au plus 200 lignes agrégées par appel, sont envoyées au fournisseur du modèle, sous ses conditions. Le résultat complet reste dans votre application, dans le document de la conversation. Pour éviter tout envoi : le mode schéma seul (`rows: 0`) ou un modèle auto-hébergé. Les artefacts n'envoient rien au modèle : ils rejouent leurs requêtes au serveur, avec les droits de qui regarde. »
15. **Signer les entrées d'état ?**
    *Recommandation* : non. Le Host est le seul à écrire le document, et son stockage fait foi, comme pour le texte des messages. À l'import d'un document venu d'ailleurs, le Host retire l'état ou le marque « non vérifié ». À revoir si un Host doit accepter des documents qu'il n'a pas écrits.
16. **A2UI, Markdoc, json-render.**
    *Recommandation* : écrire la forme du §9 dans le guide (où mettre l'entrée, qui l'écrit, les trous), sans code dans les catalogues gelés tant qu'un utilisateur ne le demande pas. Si un protocole doit être fait avant, que ce soit Markdoc, qui n'est pas gelé et règle « seul le Host écrit l'état » par construction.
17. **L'évaluation (pari 2).**
    *Recommandation*, inchangée : vingt vraies questions qui demandent une lecture, posées à l'aveugle (1.11.0), avec lecture, et à Claude Data sur un moteur équivalent. Mesurer : balises valides et justes, chiffres cités exacts, corrections, temps de réponse. `bi-components eval --read`, avec des réponses d'outil enregistrées.
18. **Reprendre une conversation enregistrée avec le modèle.**
    *Recommandation* : le Host refait l'historique du modèle à partir du document : le texte des messages et, pour chaque entrée, l'extrait que le modèle avait vu (les premières lignes, dans les plafonds de la décision 3, d'où un champ `shown_rows` dans l'entrée). Le document suffit : pas de seconde copie.

## 13. Le plan, en petites PR

Il remplace la liste a–i de l'[item 2](index.md#2-le-modele-lit-les-chiffres-les-premieres-pr). Chacune est fusionnable seule. Deux chemins après e : celui du premier client (f, h, l) et celui du playground (g, i, j). Les décisions du §12 sont prises avec leur recommandation tant que le mainteneur n'a pas dit autre chose.

| PR | Contenu | Taille | Ce qu'elle teste |
|---|---|---|---|
| **a. La clé canonique** | `frozenKey` / `frozen_key` : le hash d'une définition (son identifiant), et la clé de l'exemple de cache. SQL normalisé par sqlglot | S | Cas communs aux deux langages (`tests/fixtures/frozen_keys.json`) : deux SQL équivalents donnent la même clé |
| **b. Le contrat** | `capabilities.results` ; la réponse de `query_data` (extrait pour le modèle, entrée complète et définition pour le Host) ; le mode `table` sur une définition signée ; `meta.computed_at`, `refresh`. Champs facultatifs : le contrat reste `"1"` | S | Schémas, `checkCapabilities`, un moteur sans `results` inchangé |
| **c. Définitions signées, en Python** | Une signature par définition sur `ViewRegistry`, vérification, rotation, revérification à chaque rejeu ; types, libellés et formats par défaut ; vraisemblance ; plafonds (extrait et entrée) ; schéma seul | M | Une définition modifiée est refusée ; une ancienne clé acceptée puis refusée ; un `pct` à 8 avertit ; l'extrait respecte 200 lignes, l'entrée 5 000 |
| **d. Les requêtes certifiées** | Le format de Claude Data dans `named_queries=` et le fichier de mesures ; badge « Certifié » | S | Paramètre hors `enum` refusé, appel modifié non certifié |
| **e. L'outil `query_data`** | Boucle d'outils dans `Conversation` (Python, puis JavaScript) ; `answer["state"]` ; le serveur d'outils Open WebUI ; le serveur MCP | M | **Une personne limitée à un magasin ne lit pas les chiffres d'un autre** ; le modèle ne voit que l'extrait ; sans `results`, pas d'outil |
| **f. L'état et le moteur instantané** | `state_engine.js` ; la lecture des `<script data-bi-state>` ; `table="q_…"` au validateur (colonnes, grain, refus du fil) ; les éléments Host-only retirés et signalés ; manifeste et référence | M | Une balise sur une colonne inconnue : erreur avec les colonnes ; une entrée écrite par le modèle est retirée ; `by` plus court que le grain refusé ; pas de ré-agrégation ; budget de la référence |
| **g. L'iframe du fil et `embedConversation`** | Le marqueur `conversation`, `bi-message`, `artifact-card`, le protocole du §7.2, le streaming, `embedConversation` | L | Node : le texte du document ne contient que ce que le Host a ajouté ; Playwright : un document rouvert s'affiche **sans aucune requête** ; `QUERY_REQ` du fil refusé ; le frame n'a pas de réseau ; un `open-artifact` forgé n'ouvre rien ; le streaming n'affiche une balise qu'une fois validée |
| **h. L'artefact** | `buildArtifact` / `build_artifact` ; `<source-view signature refresh>` ; `embedDashboard` passe les vues de chaque document chargé (`load`) à `resolveQuery`, dans l'unique iframe du panneau ; l'heure visible, « Actualiser », la cadence ; « définition à re-signer » | M | **Le frame ne reçoit jamais le SQL** ; une `<source-view>` non signée n'est pas exécutée ; une personne aux autres droits voit ses propres chiffres ; l'artefact ne contient aucune ligne |
| **i. Enregistrer un artefact** | L'outil `save_artifact`, les versions, la carte ajoutée par le Host, `ask` qui rend `message`, `state`, `artifact` | S | Une modification donne la version 2 du même artefact ; une carte écrite par le modèle est retirée |
| **j. Le playground réécrit** | §10 | M à L | §10.4, dont le premier test navigateur du playground |
| **k. L'exemple de cache** | Un `dict` en mémoire dans un serveur d'exemple, clé calculée après les droits | S | **Deux personnes aux droits différents n'obtiennent jamais la même entrée** ; `refresh` recalcule |
| **l. Open WebUI : le message autonome** | La page de `show_dashboard` avec ses entrées d'état ; `/artifacts/{id}` qui rejoue | M | Une conversation relue réaffiche les chiffres sans requête ; l'artefact rejoue avec les droits de qui l'ouvre |
| **m. Les guides** | *Generative AI*, *Security model*, *Sandbox*, *API* ; la forme A2UI / Markdoc / json-render (décision 16) | S | `mkdocs build --strict` |

**Fait quand** : chez le premier client, avant le 31 janvier 2027, une conversation lit les chiffres et les commente avec des graphiques dans le fil. Rouverte le lendemain, elle réaffiche les mêmes chiffres sans requête. Un artefact créé depuis elle rejoue ses requêtes avec les droits de qui l'ouvre, et affiche l'heure des chiffres. Le playground réécrit est en ligne à la même date, pour les démonstrations du pari 3. Décision sur le pari le 15 février 2027.

### Migration, CHANGELOG

- **Version N** (celle qui livre a à m) : `### Added` pour `capabilities.results`, `query_data`, le composant d'état et le moteur instantané, `table="q_…"`, `embedConversation` et le protocole du fil, `<artifact-card>`, `buildArtifact`, les attributs `signature` et `refresh` de `<source-view>`, `resolveQuery(spec, { views })`, `meta.computed_at` et `refresh`, le badge « Certifié ». **Rien de déprécié, rien de cassé** : tout est en option et le contrat reste `"1"`.
- **`<source-view>` n'est plus déprécié.** La version précédente de ce cadrage prévoyait de le retirer du bac à sable. Il devient la forme de l'artefact, désormais signé. Une `<source-view>` écrite par le modèle (1.10.0) continue de marcher : le serveur la vérifie et la signe à la réponse. `Conversation(views=)`, `capabilities.views`, `ViewRegistry`, `check_view` et `views_engine` restent.
- **Migrer un Host** qui tenait le jeton des vues à côté du tableau de bord (comme le playground) : enregistrer l'artefact avec ses `<source-view>` signées, et lire les vues dans le second argument de `resolveQuery`. L'ancien chemin marche toujours.
- **2.0.0** reste après les paris 1 et 2 : c'est là que la forme du contrat de lecture et du protocole du fil sera fixée.
