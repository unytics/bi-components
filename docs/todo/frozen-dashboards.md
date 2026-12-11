---
title: Dashboards figés (analyse)
search:
  exclude: true
robots: noindex, nofollow
---

# Dashboards figés : des pages et des rapports qui n'interrogent plus le moteur

*Analyse du 8 décembre 2026, faite sur `origin/main` (da6baed). Aucun code n'a été modifié. Elle répond à une question de l'utilisateur : comment produire une page de documentation ou un rapport dont les graphiques sont rendus, sans connexion au moteur ni à l'API au moment de la lecture ?*

## 0. En bref

Les deux idées de départ se rejoignent. « Exécuter la page une fois et garder les réponses dans la page » (A) et « faire tourner les requêtes côté outil et donner du JSON à un connecteur » (B) sont la même chose, **à condition que ce soit un outil qui exécute les requêtes, jamais le modèle qui écrit les chiffres**. La forme à retenir :

1. **Le cœur : enregistrer puis rejouer (A).** Un outil (`bi-components freeze`) ouvre la page dans un navigateur sans écran, laisse les composants envoyer leurs requêtes au vrai moteur, et range chaque réponse `{ rows, meta }` sous une **clé canonique** de la requête. Les réponses vont dans la page, dans un `<script type="application/json">`. Un **connecteur de rejeu** répond ensuite aux composants depuis ce bloc. Une requête absente affiche un état clair : « pas dans l'instantané ».
2. **Pas de `<source-json>` que le modèle remplirait (B tel quel).** Rien ne garantirait que les chiffres viennent des mesures certifiées. Le modèle écrit la page, l'outil la fige.
3. **Deux extensions, plus tard.** Des **états bornés** (quelques valeurs de filtres pré-calculées, avec des plafonds). Un **mode extrait** (un petit fichier agrégé, interrogé par DuckDB-WASM), réservé aux mesures ré-agrégeables et vérifié contre le moteur au moment du gel.
4. **Une sortie sans aucun script** pour les courriels, les wikis qui retirent les scripts et le PDF. Elle réutilise presque tout le chemin d'impression qui existe déjà : le rendu SVG d'ECharts côté serveur, `snapshotHtml` et `sanitizeSnapshot`.

Beaucoup de pièces sont déjà dans le dépôt (§1). Le premier PR est petit (S) : la clé canonique en JS et en Python, le connecteur de rejeu et le format du bloc. L'outil `freeze` suit (M), en réutilisant le rendu sans écran de `bi-components eval`.

## 1. Ce qui existe déjà

| Pièce | Où | Ce qu'elle apporte au gel |
|---|---|---|
| Un connecteur n'est qu'un objet `query(spec) → { rows, meta }` | `src/dashboard.js` (`createDashboard(engine)`) | Le connecteur de rejeu est un moteur comme un autre. Les composants ne changent pas. |
| Lots, dernière requête par composant, délais, événements `bic:event` | `src/connectors/http-api.js` (`createBatchConnector(send)`) | Le rejeu est un `send` qui cherche chaque requête dans le bloc : environ 60 lignes. |
| Rendu sans écran d'un dashboard, collecte de chaque requête, réponses du moteur ou de DuckDB, détection de la fin du chargement, horloge fixée | `bin/eval.mjs` (`startRenderer`) | C'est déjà la boucle d'enregistrement. `freeze` = ce rendu + écrire les réponses. |
| Enregistrement puis rejeu, clé = JSON aux clés triées + profil du viewer, ré-enregistrement par variable d'environnement, refus explicite d'une requête absente | `tests/e2e/run.mjs` (« playground with Cube », `tests/fixtures/cube_playground.json`, `CUBE_RECORD`) | Le prototype exact de A, au niveau du protocole de Cube. Il manque une clé au niveau du contrat, pas du fil. |
| Données en ligne pour DuckDB-WASM | `registerSource({ data })`, `<source-table>` + `element.data` puis `load(true)` | Le mode extrait existe déjà, mais par script. |
| Mesures certifiées calculées dans le navigateur | `<source-table measures-file="...">`, `src/connectors/measures_engine.js` | Un extrait peut être interrogé avec les définitions du fichier de mesures. |
| Copie statique de la page, chaque composant remplacé par son `print_html()`, graphiques en SVG par le rendu serveur d'ECharts (`renderToSVGString`) | `src/print.js`, `src/components/echarts.js` (`print_figure`) | La sortie sans script est presque écrite : elle sert aujourd'hui à l'impression. |
| Nettoyage par liste blanche d'une copie HTML (pas de script, pas d'adresse sauf `data:`) et document d'impression avec sa CSP | `src/snapshot.js` (`sanitizeSnapshot`), `buildPrintDocument` de `host-bridge.js` | La garantie « aucun script » de la sortie statique. |
| L'état de départ posé avant la première requête | `installDashboard` / `applyAddress` (`<url-state>`) | Le rejeu peut poser l'état figé (filtres, période, options) de la même façon. |
| « Aujourd'hui » des préréglages fixé par un attribut | `<period-filter max="2026-12-08">` (`presetRange(preset, today)`) | Une page figée garde « 90 derniers jours » au sens du jour du gel. |
| Forme propre d'une requête | `sanitizeSpec` (JS), `validate_spec` (Python) | La base de la clé canonique. |
| Validateur qui dérive les requêtes des attributs, sans navigateur | `python/src/bi_components/validate.py` (niveau `engine`), `_attributes.py` | Utile pour vérifier, insuffisant pour énumérer toutes les requêtes (§3.1). |

Ce qui manque : la fonction de clé canonique, le connecteur de rejeu, le format du bloc (avec sa provenance), la commande `freeze` et la documentation. Le [guide des pages de documentation](../reference/frameworks.md#charts-in-your-docs) ne parle aujourd'hui que de pages vivantes sur un fichier ([page statique](../guides/page-or-app.md)).

## 2. Que veut dire « statique » pour l'interactivité ?

Trois niveaux, qui se combinent dans une même page :

| Niveau | Ce que le lecteur peut faire | Taille | Exactitude | Pour |
|---|---|---|---|---|
| **0. Figé** | Lire, survoler (infobulles), trier et chercher dans les lignes déjà chargées | Petite : les réponses de l'état initial (souvent 10 à 50 ko) | Les chiffres du moteur, au jour du gel | Documentation, rapport mensuel, courriel |
| **1. États bornés** | Choisir parmi quelques valeurs pré-calculées : 3 périodes, 4 canaux | Multipliée par le nombre d'états | Les chiffres du moteur | Un rapport avec un ou deux sélecteurs |
| **2. Extrait** | Filtrer, croiser, cliquer librement, dans le périmètre de l'extrait | Le fichier (de 100 ko à quelques Mo), plus DuckDB-WASM (quelques Mo) | Recalculé par le navigateur : juste seulement pour les mesures ré-agrégeables | Une page d'exploration légère |

**L'explosion combinatoire du niveau 1 est réelle.** Exemple : `<period-filter presets="30d,90d,ytd">` × `<value-filter dimension="channel">` (3 valeurs + « toutes ») × `<option-filter option="period_comparison_method">` (3 choix) donnent 36 états. Avec 10 requêtes par état, cela fait 360 réponses. Ajouter le filtre croisé (un clic sur l'une des 6 barres d'un graphique par pays) multiplie par 7. Ajouter le tri par colonne d'un tableau multiplie encore. Le niveau 1 doit donc être **explicite et plafonné** : l'auteur liste les filtres à énumérer, l'outil refuse au-delà d'un nombre d'états (50 par défaut) et d'un poids (quelques Mo). Le clic croisé et le tri n'en font pas partie.

Deux réponses qui ne coûtent rien et couvrent une partie du niveau 1 :

- **Le tri sans requête.** Le tri par en-tête de `<data-table>` renvoie une requête (`sort_by` dans le spec). Si la réponse figée sans tri a moins de lignes que la limite, le rejeu peut trier lui-même. La recherche se fait déjà sur les lignes chargées.
- **Les choix non figés désactivés.** Le rejeu sait quels états il possède. Un filtre peut griser les autres choix au lieu d'afficher une erreur au clic.

## 3. Approche A : enregistrer puis rejouer

### 3.1 Obtenir la liste des requêtes : par un rendu, pas par une lecture du HTML

Peut-on déduire les requêtes du HTML sans navigateur ? En partie seulement. Le validateur Python reconstruit le spec d'un composant à partir de ses attributs (`build_query_spec`). Mais les requêtes réellement envoyées dépendent de l'exécution :

- les choix d'un `<value-filter>` sans `choices` (une requête de valeurs distinctes) ;
- les requêtes annexes : totaux et sparklines de `<data-table>`, comparaisons et sparkline de `<score-card>` ;
- des requêtes **qui dépendent d'une première réponse** : les bornes d'un histogramme (`boundsQuery` de `chart_types.js`), puis les classes ;
- l'état de départ : `default` des filtres, filtres `required`, préréglage de période, `<url-state>`, options de la page ;
- les requêtes écrites par des scripts (`dashboard.query(...)`), que le validateur ne lit pas.

**Verdict : rendre la page.** `startRenderer` de `bin/eval.mjs` le fait déjà, avec Playwright, une horloge fixée et la détection de la fin du chargement. La lecture statique reste utile pour une vérification rapide (« cette page a-t-elle changé depuis le gel ? »), pas pour énumérer.

### 3.2 La clé canonique

Ce qui est rangé : la requête **telle que le connecteur la voit** (après `withState`, donc avec `filters` et `date_range`). Pour le bac à sable, c'est celle d'après `sanitizeSpec`. S'y ajoutent les options de la page (`dashboard.state.options`), qu'un moteur peut lire. Ce qui n'y est pas : les `variables` (qui regarde), qui vont dans la provenance.

- JSON aux clés triées. Les listes de valeurs d'un filtre sont triées (un ensemble). Les autres listes gardent leur ordre (`metrics`, `dimensions` : l'ordre des colonnes compte).
- Puis SHA-256, tronqué à 16 caractères hexadécimaux. Lisible dans un diff, sans collision en pratique.
- La même fonction en JavaScript et en Python, vérifiée sur les mêmes cas (`tests/fixtures/frozen_keys.json`), comme le dépôt le fait déjà pour les filtres et les comparaisons. Le Python permet de figer sans navigateur, quand on connaît la liste des requêtes.

Les requêtes nommées (`dashboard.query('top_days')`) ont pour clé leur nom, plus l'état.

### 3.3 Le format

```html
<script type="application/json" id="bic-frozen">
{ "version": 1, "contract": "1",
  "computed_at": "2026-12-08T06:00:00Z", "as_of": "2026-12-08",
  "frozen_by": "ci-docs@example.com", "scope": "public",
  "engine": "https://example.com/api/queries",
  "state": { "filters": {}, "dateRange": ["2026-09-10", "2026-12-08"], "options": {} },
  "answers": { "3f9a0c1d2e4b5a69": { "rows": [ ... ], "meta": { ... } } } }
</script>
```

- Un `<script type="application/json">` ne s'exécute pas. Une CSP sans `unsafe-inline` le laisse passer. L'outil remplace `</` par `<\/` dans le JSON.
- Ou un fichier à côté de la page (`page.frozen.json`) quand plusieurs pages partagent les mêmes réponses, ou quand le poids compte. Le HTML reste alors lisible.
- Un schéma JSON (`schema/frozen.schema.json`), à côté de `answer.schema.json`.

### 3.4 Le connecteur de rejeu

`bi-components.js` choisit déjà son connecteur selon la page (`<source-api>`, `<source-cube>`, sinon DuckDB-WASM). Il prendrait le rejeu quand la page contient `#bic-frozen` : `createBatchConnector(send)`, où `send` répond depuis le bloc. Il pose `state` comme `<url-state>` le fait, avant la première requête. La commande `freeze` écrit aussi `max="<as_of>"` sur les `<period-filter>`, pour que les préréglages gardent leur sens.

**Une balise ou pas ?** Trois formes possibles :

| Forme | Avantage | Inconvénient |
|---|---|---|
| Nouvelle balise `<source-snapshot src="...">` | Explicite, se lit dans la page | Une balise de plus dans la grammaire et dans le validateur |
| Un attribut `frozen` sur `<source-api>` / `<source-cube>` | Une page peut revenir au direct (`fallback`) | Mélange deux rôles dans une balise |
| **Rien dans la grammaire : le bloc `#bic-frozen` suffit** | Zéro caractère dans la référence (`REFERENCE_BUDGET` inchangé). Le modèle n'a rien à apprendre : c'est l'outil qui écrit le bloc | Moins visible pour un humain qui écrit la page |

**Recommandation : la troisième.** Le modèle ne fige jamais rien lui-même. L'outil réécrit la page : il retire `<source-api>` (ou le garde comme repli, voir §3.5) et ajoute le bloc.

### 3.5 Une requête qui n'est pas dans l'instantané

Le composant affiche un état propre, traduit (anglais et français) : « Pas dans l'instantané du 8 décembre 2026 », avec la requête dans le détail. Ce n'est pas une erreur rouge. L'événement `query_refused` part avec `refused_by: "snapshot"`, comme pour les autres connecteurs.

Option `fallback` : si la page garde son `<source-api>` et que le lecteur y a accès (un site interne, un lecteur connecté), le rejeu passe la requête absente au direct. Une même page sert alors de rapport figé pour tous et de dashboard vivant pour ceux qui ont des droits. C'est une phase ultérieure.

### 3.6 La fraîcheur

- Au niveau de la page : `computed_at` et `as_of`. L'outil peut écrire une ligne visible (« Données au 8 décembre 2026, 6 h 00 »), avec une classe que l'auteur peut cacher.
- Au niveau de chaque réponse : un champ facultatif `meta.computed_at` dans `answer.schema.json`. Un champ facultatif nouveau ne change pas la version du contrat. Un moteur avec cache peut aussi le remplir en direct.

### 3.7 Le poids

Une page de documentation typique (4 cartes, 3 graphiques, un tableau de 50 lignes) pèse de 10 à 50 ko de réponses : négligeable. Le risque vient des tableaux. `<data-table>` peut demander jusqu'à 10 000 lignes, comme le plafond du serveur MCP (`MAX_ROWS`). Plafonds proposés : un nombre de lignes par réponse, un poids total (5 Mo par défaut). Au-delà, l'outil refuse avec un message qui nomme le composant. Rappel : un HTML servi compressé divise ce poids par 5 à 10.

### 3.8 Les droits : la fuite de données

**Un instantané contient les droits de l'identité qui l'a figé.** Si un administrateur fige une page publique avec son jeton, la page publie ce qu'il voit. Règles :

- figer avec une **identité de service dédiée**, dont le périmètre est celui du public de la page ;
- écrire `frozen_by` et `scope` dans le bloc. La commande refuse de figer sans `--as <identité>` explicite quand le moteur renvoie des variables d'utilisateur ;
- retirer `meta.sql` par défaut (elle décrit le schéma de l'entrepôt).

En contrepartie, un instantané ne contient **que des agrégats**, les réponses de la page. C'est moins que la [page statique](../guides/page-or-app.md) actuelle, qui publie le fichier brut (« whoever opens the page can download the files »). Pour une documentation publique sur des données internes, le gel est **plus sûr** que le fichier.

### 3.9 Reproductibilité et intégration continue

- Le jour est fixé (`as_of`), l'horloge du navigateur aussi pendant le gel, et les réponses sont rangées par clé triée. Deux gels sur les mêmes données donnent le même fichier : un diff montre ce qui a changé dans les données.
- `bi-components freeze --check page.html` : rend la page **sur l'instantané seul**, sans moteur, et échoue si une requête manque. La CI d'un site de documentation vérifie ainsi qu'une page modifiée a bien été figée à nouveau, sans accès au moteur.
- Régénération planifiée (« reconstruire la doc chaque nuit ») : une tâche de CI avec le jeton de l'identité de service lance `freeze` sur les pages marquées, puis publie le site. Le jeton ne quitte jamais la CI.

## 4. Approche B : une source JSON en ligne

**Ce qui existe.** `<source-table>` accepte des enregistrements par script (`element.data`) ou une adresse JSON. DuckDB-WASM les interroge, et un fichier de mesures peut s'y appliquer. Il n'y a pas d'attribut pour mettre des données en ligne sans script.

**Deux variantes, deux verdicts.**

- **B1 : un outil exécute les requêtes et fournit le JSON.** C'est A sans navigateur, si l'outil connaît la liste des requêtes : il les envoie au moteur avec la clé canonique (en Python : `validate_spec` puis la clé, puis `answer_batch` ou le moteur). Elle est utile pour un serveur qui génère des pages, par exemple l'outil `show_dashboard` du serveur MCP, qui renverrait une page déjà figée. **À garder, comme une autre entrée du même format.**
- **B2 : le modèle fournit les données.** Il peut inventer, mal recopier, tronquer ou arrondir. Si les composants agrègent ensuite côté client des données déjà agrégées, une moyenne de moyennes, un comptage distinct additionné ou un ratio sommé donnent des chiffres faux sans erreur visible. C'est le schéma des « graphiques de LLM » dont le projet se distingue (voir l'[analyse stratégique](done/analyse-strategique-2026-12.md)). **À ne pas faire**, ou alors avec un marquage « données fournies, non certifiées » que la grammaire n'a pas aujourd'hui.

**La provenance, si on veut la prouver.** Le moteur peut signer chaque réponse : HMAC ou Ed25519 sur `(clé, réponse, computed_at)`. Un Host vérifie côté serveur sans difficulté. Une vérification dans le navigateur (WebCrypto, clé publique dans la page) est possible mais ne protège que contre une modification après coup, pas contre un auteur qui contrôle la page. À garder pour une phase ultérieure, pour le Host.

**Piège du bac à sable.** Une page écrite par un modèle pourrait contenir un faux bloc `#bic-frozen`, avec des chiffres inventés. Dans un frame d'`embedDashboard`, l'instantané doit donc venir **des options du Host**, jamais du HTML. Le validateur refuse le bloc en `setup: sandbox` (`not-allowed-in-sandbox`, comme `<source-table>`), et le connecteur du frame l'ignore.

## 5. Le mode extrait

La [page statique](../guides/page-or-app.md) le fait déjà : un fichier, DuckDB-WASM, et un fichier de mesures pour des mesures nommées. Ce qui manque, c'est de produire l'extrait depuis le moteur certifié :

- l'outil demande au moteur **une** requête sémantique : les mesures de la page, par l'union des dimensions de la page et le grain de temps le plus fin, sans limite. Il écrit le résultat en Parquet ou en JSON ;
- **seules les mesures ré-agrégeables** sont justes après coup : sommes et comptages. Une moyenne doit être livrée en somme et comptage. Un comptage distinct, un percentile ou un ratio de ratios ne le sont pas. Le fichier de mesures devrait déclarer l'additivité ;
- **vérification au gel** : l'outil exécute les requêtes de l'état initial deux fois, sur le moteur et sur l'extrait, et compare. Une mesure qui diffère est refusée en mode extrait (elle reste figée, niveau 0). C'est la seule garantie honnête que le navigateur calcule les mêmes chiffres que le moteur.

Coût pour le lecteur : DuckDB-WASM (quelques Mo, gardés en cache) en plus des composants. C'est acceptable pour une page d'exploration, trop lourd pour une page qui montre trois chiffres. **Utile, mais pas d'abord.**

## 6. Les formats de sortie

| Sortie | Comment | Scripts | Pour |
|---|---|---|---|
| HTML + bloc figé | `freeze page.html` | `bi-components.js` + ECharts (environ 450 ko compressés, en cache) | Documentation, rapport en ligne : infobulles, tri, thème |
| HTML sans script | Le chemin d'impression : `print_figure()` (SVG par le rendu serveur d'ECharts), `snapshotHtml()`, puis `sanitizeSnapshot()` | Aucun | Wiki qui retire les scripts, archive, pièce jointe |
| PDF | Playwright `page.pdf()` sur le document d'impression | Aucun | Rapport mensuel |
| PNG | Capture par composant (le bouton PNG existe déjà) | Aucun | Courriel, Slack |
| Forme JSON d'un dashboard | Un champ `frozen` à côté du dashboard (`src/dashboard_json.js`) | Selon le rendu | Catalogues, applications |

Il faut être franc sur le courriel : beaucoup de clients de messagerie n'affichent pas le SVG en ligne, et aucun n'exécute de script. Le courriel demande des PNG, pas du SVG.

**Les générateurs de sites.** La primitive est la commande sur des fichiers HTML **construits** : `bi-components freeze site/**/*.html --engine <url>`. Les intégrations restent minces :

- MkDocs : un hook `on_post_build` (le dépôt en a déjà un, `scripts/mkdocs_hooks.py`) qui fige les pages dont l'en-tête dit `bic-freeze: true` ;
- Docusaurus : un plugin `postBuild`, même chose ;
- Markdoc : rien de spécial. La page rendue contient les éléments, le gel s'applique au HTML.

Figer après la construction plutôt que pendant évite de dépendre du moteur de rendu de chaque outil.

## 7. Ce que cela change

| Domaine | Changement |
|---|---|
| Grammaire | Aucune balise ni aucun attribut pour le modèle. `REFERENCE_BUDGET` inchangé. `max` existe déjà sur `<period-filter>`. |
| Contrat | `meta.computed_at` facultatif (même version `"1"`). Un nouveau schéma pour le bloc figé. |
| Validateur | Bloc figé refusé en `sandbox`. Avertissement si une page a un bloc et une source directe sans `fallback`. `freeze --check` pour la couverture. |
| Catalogues (A2UI, json-render, Markdoc) | Rien : ils produisent des éléments, le gel se fait au niveau de la page. |
| Host et bac à sable | Phase ultérieure : `embedDashboard(container, { frozen })`, où `resolveQuery` cherche dans l'instantané. Le frame ne change pas (`connect-src 'none'`). Le Host vérifie la forme et le poids du bloc. |
| Python | La clé canonique, et `freeze(queries, resolve)` pour B1. |
| Sécurité | Une section dans le [guide de sécurité](../guides/security.md) : droits au moment du gel, faux bloc dans le bac à sable, `meta.sql` retiré. |
| Documentation | Un guide « Pages figées », et une section dans le [guide des pages de documentation](../reference/frameworks.md#charts-in-your-docs). |

## 8. Ce que font les autres

| Outil | Ce qu'il fait | À reprendre |
|---|---|---|
| [Evidence](../compare/reports-as-code.md#evidence) | Sa première version exécutait les requêtes à la construction, écrivait des Parquet et interrogeait DuckDB-WASM dans un site statique. La version actuelle est passée à un serveur. | Requêtes à la construction, extraits par requête. Et la leçon : l'extrait seul ne suffit pas quand les données ou les droits grossissent. |
| Observable Framework | Des chargeurs de données exécutés à la construction, avec un cache invalidé quand le chargeur change | Le cache par clé, et l'idée d'une vérification sans source de données |
| Quarto, Jupyter | Les sorties sont gardées dans le document. `freeze: auto` ne ré-exécute que si la source a changé | Le nom, et `--check` comme équivalent de `freeze: auto` |
| [Rill](../compare/bi-tools.md#rill), [Metabase](../compare/embedded-analytics.md#metabase) | Leurs intégrations « statiques » restent vivantes, avec un jeton signé. Les rapports par courriel sont des PDF et des PNG planifiés | Pour le courriel, les images, pas le HTML |
| [Streamlit](../reference/python.md#streamlit-alone-or-with-bi-components) | Pas d'export statique natif. stlite fait tourner Python dans le navigateur (Pyodide) | L'équivalent du mode extrait, avec le même poids |
| Plotly `write_html` | Les données sont écrites dans la page | C'est B1 : les données viennent du programme, pas d'un modèle |

## 9. Recommandation et plan

**Recommandation : enregistrer puis rejouer, avec une clé canonique, comme cœur.** Ensuite la sortie sans script (le chemin d'impression est déjà là), puis les états bornés. Le mode extrait vient en dernier, avec sa vérification. Pas de `<source-json>` pour le modèle.

| Phase | Contenu | Taille |
|---|---|---|
| **1. Premier PR** | `src/frozen.js` : `frozenKey(spec, options)`, le connecteur de rejeu (sur `createBatchConnector`), la lecture de `#bic-frozen`, l'état « pas dans l'instantané » (anglais et français), le tri sans requête. `bi-components.js` le choisit quand le bloc est là. La clé en Python (`bi_components.frozen.frozen_key`), avec les cas communs `tests/fixtures/frozen_keys.json`. Un test dans le navigateur : une page avec son bloc s'affiche sans aucune requête réseau, et une requête absente montre l'état prévu. | S (2 jours) |
| **2. La commande** | `bi-components freeze page.html --engine <url> [--as <identité>] [--as-of <jour>] [--out]`, à partir de `startRenderer`. Une page avec `<source-api>` est rendue telle quelle, sa requête est interceptée vers le moteur. Provenance, plafonds, `meta.sql` retiré, `max` posé, `--check`. Schéma du bloc, `meta.computed_at`, validateur (refus en `sandbox`), guide « Pages figées », section sécurité. | M (4 à 5 jours) |
| **3. Sorties sans script** | `freeze --static` (HTML nettoyé avec SVG), `--pdf`, PNG par composant pour le courriel | M (3 jours) |
| **4. Sites et états bornés** | Hook MkDocs et exemple Docusaurus. Une tâche nocturne en exemple (le site du projet peut servir de démonstration). `--states channel,period` : produit cartésien plafonné, choix non figés grisés. `fallback` vers le direct. B1 en Python, et `show_dashboard` figé dans le serveur MCP. | M (5 jours) |
| **5. Optionnel** | Mode extrait avec vérification au gel et additivité dans le fichier de mesures. `embedDashboard({ frozen })`. Signature des réponses par le moteur. | L (2 semaines) |

**Ce qui reste incertain.**

- Le rendu sans écran demande Playwright et Chromium. C'est lourd pour un hook MkDocs local, mais normal en CI. Le chemin B1 (Python, sans navigateur) ne couvre que les pages dont on connaît les requêtes.
- Une page dont les scripts font des requêtes au clic ne se fige qu'en partie. Le rejeu le dira, il ne le cachera pas.
- Le connecteur de rejeu rend le connecteur de la page conditionnel au contenu (`#bic-frozen`). Il faut un ordre de priorité clair quand une page contient aussi `<source-table>`. Proposition : le bloc gagne, sauf avec `fallback`.

Voir aussi l'[analyse de `<source-view>` dans le bac à sable](source-view.md), qui pose la même question de provenance des chiffres pour le SQL écrit par un modèle.
