---
title: Le modèle lit les chiffres (cadrage)
search:
  exclude: true
robots: noindex, nofollow
---

# Le modèle lit les chiffres, puis les dessine : document de cadrage

*9 décembre 2026, sur `origin/main` (e3e0716). Cadrage du [pari 1](strategy.md#pari-1-le-modele-lit-les-chiffres-puis-les-dessine) et des [items 1 et 2 de la feuille de route](index.md#1-le-modele-lit-les-chiffres-decisions-et-brief).* **Le prototype fait foi : [une conversation qui garde ses chiffres, des artefacts qui rejouent](https://unytics.io/bi-components/examples/conversation-artifacts/)** (source : [`docs/examples/conversation-artifacts/`](https://github.com/unytics/bi-components/tree/main/docs/examples/conversation-artifacts), test navigateur « conversation and artifacts » dans `tests/e2e/run.mjs`). Ce document garde les règles, le plan et les décisions.

## 1. En bref

- **Trois niveaux.** Le **Host** (la page de l'application : session, serveur, enregistrement) ; **une** iframe sandboxée pour tout le fil de conversation ; **une** iframe sandboxée de panneau d'artefact, réutilisée : un autre artefact ou une autre version est rechargé dedans (`load`). Les deux iframes ne se parlent jamais : tout passe par le Host.
- **L'agent lit par `query_data`** : une requête sémantique (mesures, dimensions) ou du SQL exploratoire vérifié par le serveur, exécuté avec les droits de la personne qui converse. Il reçoit un identifiant `q_…`, le schéma et des lignes bornées.
- **Une seule fonction, `embedDashboard`, pour le fil et pour le panneau.** Une conversation n'est qu'un document de tableau de bord qui grandit et lit ses chiffres dans son état.
- **Le fil est un document autonome.** Le Host y ajoute les messages et une entrée d'état par résultat : `<script type="application/json" data-bi-state="q_…">` avec les colonnes (libellé, format), toutes les lignes et `computed_at`. Les réponses ordinaires (texte, graphiques, tableaux) citent l'état : `table="q_…"`, `by` et `measure` nomment des colonnes du résultat déjà agrégé, sans ré-agrégation. Aucune requête au serveur depuis le fil. Enregistrer, c'est enregistrer le document ; rouvrir, c'est les mêmes chiffres, sans requête. Une conversation partagée montre les chiffres de son auteur.
- **Les sources se résolvent seules, balise par balise.** Si la source citée (`table="q_…"`) a une entrée d'état dans le document, la balise la lit ; sinon, elle passe par le moteur, donc par le Host. Aucune option ni mode : une entrée d'état est une sorte de source de plus, comme une table ou une `<source-view>`, résolue localement. Dans le fil, toutes les balises citent un état, aucune demande ne part ; l'artefact n'a jamais d'état, tout part au moteur.
- **L'artefact naît uniquement sur demande de la personne**, et une modification donne une nouvelle version du même artefact. Rien n'est copié du fil : le modèle écrit un nouveau HTML d'artefact. L'artefact n'a pas d'état : il rejoue ses requêtes avec les droits de **qui regarde** (cookies signés de l'application), affiche l'heure du calcul et « Actualiser ».
- **Des cartes `<bi-artifact-card>`** dans le fil, insérées par le Host. Clic : `open-artifact` vers le Host, qui vérifie, charge l'artefact dans le panneau, puis répond `artifact-opened`.
- **Les chats qui affichent eux-mêmes des composants** (A2UI, Markdoc, json-render) restent maîtres de leur fil : un composant BI y est un composant comme les autres, et ses données vivent dans le modèle de données du protocole ou dans le message (Markdoc : à côté du texte, ajoutées par le Host au rendu). Trous constatés : une seule connexion par page (un moteur mixte état + source n'existe pas), un filtre d'une réponse filtrerait les autres, `deleteSurface` emporte les données, le poids des lignes dans les messages, et rien n'empêche le modèle d'écrire l'entrée lui-même.

Le prototype n'applique pas encore deux règles du §2 : ses artefacts lisent par `<source-view>` et gardent le mois en dur dans leur SQL.

## 2. Les règles

- **Seul le Host écrit l'état**, les cartes et l'enveloppe (`<bi-message>`, `<bi-conversation>`). Ce que le modèle écrit à leur place est retiré avant l'affichage et l'enregistrement, et signalé ; `embedDashboard` le retire au même endroit que les `<source-view>`. Dans un artefact, une entrée d'état écrite par le modèle est retirée elle aussi. Le Host garde le texte du document et ne relit jamais celui du frame.
- **Aucun moteur sur le frame du fil.** Le Host n'y en branche aucun et refuse toute demande qui en viendrait : une balise du fil sans état échoue avec un message clair, pour que des chiffres vivants ne contredisent pas le texte figé. Le validateur le signale au modèle : « dans le fil, cite un résultat de `query_data` ».
- **Le frame ne reçoit jamais de SQL à faire exécuter.** Celui de l'artefact n'envoie que des noms (mode `table` sur le nom d'une vue, ou mesures et dimensions).
- **Le SQL d'une `<source-view>` d'artefact est vérifié et signé par le serveur à l'enregistrement**, puis revérifié (`check_view`) et soumis aux droits de qui regarde à chaque exécution. Une vue sans signature valide n'est jamais exécutée. Les `<source-view>` restent chez le Host, qui les passe au serveur avec la demande.
- **Un artefact s'écrit avec des mesures d'abord** : les mesures nommées du moteur ; sinon le mode table sur une table existante, avec des expressions ; `<source-view>` en dernier recours (jointure hors modèle, fenêtre, calcul en plusieurs étapes).
- **Aucune valeur de filtre en dur dans le SQL d'un artefact** : un composant de filtre (par exemple `<period-filter>`) avec une valeur par défaut. Les filtres de la page s'appliquent aussi aux colonnes d'une vue.
- **Pas de script ni de source dans le fil** (`<script>`, `<source-*>`) : un script lirait toutes les entrées et pourrait réécrire les chiffres des autres messages. Permis dans un artefact.
- **Pas de cache dans la bibliothèque.** Le guide montre un exemple : un `dict` en mémoire, clé = hash de la requête effective, calculée après l'ajout des droits (deux personnes aux droits différents, deux entrées).
- **Le contrat** porte `meta.computed_at` (l'heure du calcul, affichée) et `refresh: true` dans la demande (un résultat frais, si le moteur le peut). Tout est en option, le contrat reste `"1"`.
- **Les balises de mise en page et de conversation sont des balises à tiret stylées par le CSS** : `<bi-row>`, `<bi-dashboard>`, `<bi-conversation>`, `<bi-message from>`, `<bi-artifact-card>`. Leur API est instable : pas de compatibilité ascendante maintenue.

## 3. Du prototype à la bibliothèque : le plan en petites PR

Chacune fusionnable seule (la lettre c, « brancher un autre moteur dans le frame », est retirée : la résolution automatique des sources la remplace, dans g). Tailles : S, environ une journée d'agent ; M, deux à trois jours ; L, une semaine ou plus.

| PR | Contenu | Taille | Test clé |
|---|---|---|---|
| **a. Le contrat** | `capabilities.results`, `meta.computed_at`, `refresh` dans la demande, `refresh` gardé par `sanitizeSpec` | S | Schémas, `checkCapabilities` ; `sanitizeSpec` garde `refresh` ; un moteur sans `results` inchangé |
| **b. L'heure dans les composants** | Les composants affichent `meta.computed_at` (« chiffres de 10 h ») et proposent « Actualiser », à la place de la barre que le Host du prototype ajoute | S | L'heure affichée est celle de la réponse ; « Actualiser » envoie `refresh: true` |
| **d. Libellés des axes** | En mode table, les axes et en-têtes prennent `meta.labels` | S | Un axe porte le libellé de la colonne, pas son nom |
| **e. `query_data` réel** | `Conversation` (Python, puis JavaScript), serveur MCP, serveur d'outils Open WebUI ; colonnes déclarées une fois, vraisemblance, plafonds (§4), mode schéma seul | M | **Une personne limitée à un magasin ne lit pas les chiffres d'un autre** ; le modèle ne voit que l'extrait ; sans `results`, pas d'outil |
| **f. Signature réelle** | HMAC-SHA256, clé dérivée de `BIC_VIEWS_SECRET` par usage, numéro de clé et rotation ; signature à l'enregistrement ; `extractViews` rend `signature` et `refresh` ; `embedDashboard` passe les vues à `resolveQuery` | M | **Le frame ne reçoit jamais le SQL** ; une vue non signée ou modifiée n'est pas exécutée ; une ancienne clé acceptée puis refusée ; une personne aux autres droits voit ses chiffres |
| **g. Étendre `embedDashboard`** | L'état comme source (résolution automatique ci-dessus) ; `append(html)` pour un message ou une entrée d'état sans tout recharger, et le remplacement du dernier message pour le streaming ; un canal d'événements générique (`on('open-artifact', …)`) pour les `<bi-artifact-card>` ; le retrait de ce que seul le Host écrit, au même endroit que les `<source-view>` ; aucun moteur sur le frame du fil. M et non plus L : pas de seconde fonction ni de second protocole | M | Node : le texte ne contient que ce que le Host a ajouté ; navigateur : un document rouvert s'affiche **sans aucune requête**, une balise du fil sans état échoue avec un message clair, la même balise dans un artefact part au moteur, un `open-artifact` forgé n'ouvre rien, une balise n'est dessinée qu'une fois validée |
| **h. Le validateur** | `table="q_…"` : colonnes et grain de l'entrée d'état ; refus dans le fil (balise sans entrée d'état, filtres, `compare`, `<script>`, `<source-*>`, éléments du Host) ; avertissement sur une valeur de filtre littérale dans une `<source-view>` | M | Colonne inconnue : erreur qui liste les colonnes ; `by` plus court que le grain refusé ; `where month = '2026-11'` dans une vue avertit (JavaScript et Python) |
| **i. La référence du prompt** | Fil ou artefact, mesures d'abord, pas de filtre en dur, `query_data` et `save_artifact` décrits quand `capabilities.results` existe | S | Budget de la référence (`scripts/sizes.json`) ; cas d'évaluation qui citent les bonnes colonnes |
| **j. Le playground réécrit** | Le fil en iframe (`embedDashboard`), le panneau d'artefact avec les versions du même artefact, les huit conversations enregistrées migrées par script, « Exploration » qui montre `query_data` | M à L | `test_playground.py` : chaque document passe le validateur, chaque `q_…` a son entrée, les lignes enregistrées égalent celles du SQL ; **premier test navigateur de l'interface** : fil sans requête, une carte ouvre l'artefact, une autre recharge la même iframe, changer de profil change l'artefact, pas le fil |
| **k. L'exemple de cache** | Un `dict` en mémoire dans un serveur d'exemple, clé calculée après les droits | S | **Deux personnes aux droits différents n'obtiennent jamais la même entrée** ; `refresh` recalcule |
| **l. Le guide** | *Generative AI* (fil et artefact), *Security model* (partage de conversation, ce qui part chez le fournisseur du modèle), *Sandbox* (`<source-view>` signée), *API* (`embedDashboard` : `append`, événements, l'état comme source) ; la forme A2UI / Markdoc / json-render | S | `mkdocs build --strict` |
| **m. `<period-filter>` par mois et relatif** | Un choix par mois, et des valeurs relatives (`this_month`, `last_month`, `last_30_days`) ; manque relevé par le prototype | S | « Mois dernier » donne le mois précédent la date du jour ; un artefact enregistré avec `last_month` change de mois avec le calendrier |
| **n. Une seule requête au chargement** | Aujourd'hui les composants interrogent d'abord sans période, puis avec la valeur par défaut du filtre : attendre les valeurs par défaut des filtres avant la première demande ; manque relevé par le prototype | S | Une page avec `<period-filter>` par défaut n'envoie qu'une demande par composant |

**Fait quand** : chez le premier client, avant le 31 janvier 2027, une conversation lit les chiffres et les commente, et un artefact créé sur demande rejoue ses requêtes avec l'heure des chiffres. Décision sur le pari le 15 février 2027.

## 4. Décisions ouvertes

Chacune a une recommandation, prise par défaut tant que le mainteneur n'a pas tranché.

1. **Plafonds.** *Recommandation* : pour le modèle, 200 lignes ou 20 ko par appel, 5 appels par tour ; pour l'état, 5 000 lignes ou 1 Mo par entrée et 20 Mo par conversation, au-delà `truncated: true` et « résultat coupé » sur les graphiques.
2. **Filtres et clics croisés dans le fil.** *Recommandation* : aucun filtre ni `compare` ; un clic met seulement en évidence. On filtre dans un artefact.
3. **Comment l'artefact est créé.** *Recommandation* : un outil `save_artifact({ title, html, artifact? })` ; repli pour les Hosts sans outils : un bloc ` ```html artifact ` reconnu par `Conversation`.
4. **La carte sans Host** (document ouvert seul). *Recommandation* : titre, version et « s'ouvre dans l'application », pas de copie figée.
5. **Cadence de `refresh`.** *Recommandation* : attribut `refresh` de chaque `<source-view>`, hors signature (`15m`, `1h` par défaut, `1d`, `manual`) ; les mesures nommées prennent la cadence de l'artefact.
6. **Moteurs sans SQL** (Cube, dbt Semantic Layer, MetricFlow). *Recommandation* : `query_data` en requête sémantique, et l'artefact en mesures nommées seulement, sans `<source-view>`.
7. **Open WebUI et le premier client.** *Recommandation* : chaque message est un document autonome (la page de l'outil porte ses entrées d'état) ; l'artefact est une page du serveur d'outils (`/artifacts/{id}`), ouverte dans un onglet, qui rejoue avec la session.
8. **Signer l'état ?** *Recommandation* : non, le stockage du Host fait foi ; à l'import d'un document venu d'ailleurs, retirer l'état ou le marquer « non vérifié ».
9. **Partage de conversation.** *Recommandation* : le fil montre les chiffres de son auteur, avec la mention « chiffres calculés pour X, le … » ; pour les droits de qui regarde, on partage un artefact.
10. **Dates du playground.** Les données d'exemple ont des dates fixes. *Recommandation* : les artefacts enregistrés prennent une période par défaut absolue, sur la période des données, pour ne pas devenir vides.
11. **Valeur par défaut d'un filtre de période dans un artefact.** *Recommandation* : absolue si la question nommait la période (« novembre 2026 »), relative si elle disait « ce mois-ci ». Les valeurs relatives de `<period-filter>` arrivent avec la PR m.
12. **Noms des requêtes.** Un `name` lisible choisi par l'agent dans `query_data`, rendu unique par le serveur, ou `q_` + hash ? *Recommandation* : le nom lisible (l'artefact et le fil se relisent mieux), le hash restant la clé interne.
13. **Badge « Exploratoire » dans le fil.** Un badge par graphique est bruyant. *Recommandation* : pas de badge dans le fil ; badge gardé dans l'artefact pour une `<source-view>`.
14. **`conversation.css` dans le package Python.** *Recommandation* : oui, livré avec les autres fichiers du package.
15. **Polices du playground.** *Recommandation* : les frames reçoivent leur CSS en ligne et ne téléchargent rien ; polices système dans les frames, la police du playground dans la page du Host seulement.

**Écarté** (voir l'[historique de ce fichier](https://github.com/unytics/bi-components/commits/main/docs/todo/model-reads-data.md)) : la conversion automatique du fil en artefact (`buildArtifact`), la définition signée dans l'état du fil, une iframe par message ou par artefact, `embedConversation` (le fil passe par `embedDashboard`) et un moteur d'état à brancher dans le frame (la résolution automatique le remplace).
