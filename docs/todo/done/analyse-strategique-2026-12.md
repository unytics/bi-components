---
title: Analyse stratégique (décembre 2026, archivée)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : analyse stratégique (v2)

**Archivée le 2026-12-10**, remplacée par la nouvelle [analyse stratégique](../analyse-strategique.md).

*Décembre 2026. Rapport interne. Cette version (v2, complétée sur les pages statiques et la symétrie mesures / SQL) remplace la v1, qui jugeait le projet comme une alternative aux outils de BI. Ce n'est pas son objectif, et la v1 en tirait de mauvaises conclusions. La v2 part de l'usage réel et garde un point de vue indépendant : elle dit aussi ce qui ne va pas.*

---

## 0. En une page

**Ce qu'est vraiment BI Components.** C'est **la couche d'affichage d'un moteur de métriques que vous possédez déjà**, dans **les applications que vous avez déjà**. Un humain ou un LLM écrit le tableau de bord avec des balises. Les balises décrivent des questions (« le CA par magasin, comparé à la période comparable »). C'est votre moteur qui y répond, avec ses règles, ses backends et les droits de la personne qui regarde.

**Le cas d'origine, et il est en production.** Un grand réseau de distribution l'utilise pour ajouter une interface conversationnelle dans une application Streamlit qui sert des milliers d'utilisateurs, en magasin et au siège. Ce cas a plusieurs particularités :

- les utilisateurs n'ont pas de compte sur l'entrepôt de données ;
- le moteur de métriques est développé sur mesure, avec des modes de calcul propres à l'entreprise, comme ses périodes comparables ;
- il s'exécute tantôt sur Snowflake, tantôt sur DuckDB ;
- tout doit vivre dans les applications existantes, puis être proposé aux équipes qui développent les applications métier.

**Y a-t-il une alternative ?** Pour cette combinaison précise, **pas vraiment, sauf l'écrire soi-même**. Les assistants (Claude Dashboards), les outils de « data agents » (Snowflake Intelligence, nao…) et la BI embarquée (Luzmo, Embeddable…) imposent tous **leur** moteur, **leurs** comptes ou **leur** interface. Le vrai concurrent, c'est **le développement maison**. Avec les agents de code, il coûte de moins en moins cher. C'est donc contre lui que le projet doit se justifier.

**Verdict.** BI Components a sa place dans le paysage. Il ne l'a pas en tant que « BI », mais en tant que **frontend sans moteur (« headless ») pour les moteurs de métriques maison, conçu pour être écrit par un LLM**. Cette catégorie est réelle (toutes les grandes entreprises qui ont une couche métier propre), peu occupée et en croissance, car chacune veut maintenant « sa » conversation sur « ses » chiffres. En revanche, **le site raconte autre chose** : il parle de BI générative, met en avant une page statique sur un CSV, se compare à sept outils de BI et promet une sécurité trop forte. Il faut réécrire le message bien plus que le code.

**Stratégie recommandée, en trois cercles.**

1. **Le cas d'origine d'abord.** C'est un utilisateur en production avec des milliers de personnes : la meilleure ressource du projet. On en tire des évaluations réelles, de l'observabilité et de la robustesse.
2. **Ensuite, les équipes internes qui développent les applications métier.** Il leur faut un kit prêt à l'emploi : le contrat du moteur, des wrappers, un thème et une gouvernance.
3. **Enfin, l'open source**, avec un message net : *« Bring your own metrics engine »*. On ne vise pas des milliers d'étoiles. On vise d'être **la réponse évidente** pour les équipes qui ont le même problème.

---

## 1. Ce que la v1 avait mal compris

| v1 | Réalité |
|---|---|
| Comparait le projet à Evidence, Rill, Lightdash… et concluait qu'il perdait sur leur terrain | Ce n'est pas son terrain. Ces outils apportent leur propre moteur et leur propre application. BI Components sert justement à **ne pas** en adopter un. |
| « Aucun utilisateur visible » | Il y a un utilisateur en production, à grande échelle. Il n'est simplement pas visible publiquement. C'est un problème de **communication**, pas d'adoption. |
| Recommandait des connecteurs vers Cube, dbt SL, Snowflake Semantic Views | Utile pour certains, mais hors sujet pour le cœur de cible : les équipes qui ont **leur** moteur. La priorité est un **contrat de moteur** clair, pas des connecteurs. |
| Faisait du « safe to embed » la proposition de valeur centrale | La sécurité est une **condition**, pas la proposition de valeur. Et une partie de la promesse (la vérification des requêtes dans le navigateur) relève du serveur, pas du JavaScript (§5). |
| Voyait Claude Dashboards comme une menace directe | C'est une menace **partielle et future**, pas actuelle : les utilisateurs en magasin n'ont pas de compte Claude, et le moteur n'est pas branché dessus (§3.1). |

Restent valables : l'absence de mesure de la promesse « un LLM écrit cette grammaire correctement », l'inflation de la grammaire, la taille du bundle, l'hygiène de release (versions, PyPI, To Do non à jour) et le style de la documentation.

---

## 2. Le problème que résout BI Components, formulé correctement

Une entreprise a :

1. **un moteur de métriques à elle** : des définitions métier, des calendriers et périodes comparables propres, un routage entre plusieurs backends (entrepôt, DuckDB, cache), des règles de droits ;
2. **des applications à elle** : Streamlit, React, des applications métier, des portails ;
3. **des utilisateurs qui ne sont pas des analystes** et n'ont ni compte sur l'entrepôt, ni compte BI, ni compte d'assistant IA ;
4. **l'envie de leur donner une interface conversationnelle** : « montre-moi mon magasin contre la période comparable, par famille de produits ».

Elle a alors besoin de **trois choses** qu'aucun produit du marché ne lui vend séparément :

| Besoin | Ce que fournit BI Components |
|---|---|
| Un **langage de sortie** pour le LLM : court, déclaratif, qui ne contient pas de données et, par défaut, pas de SQL | Les balises, la référence pour le modèle, le validateur et ses messages de correction |
| Un **rendu** interactif dans n'importe quelle application | Les Web Components : filtres croisés, comparaisons, tableaux, pivots, export ; dans Streamlit, React, une page ou MCP Apps |
| Un **contrat** entre le rendu et le moteur | Le format QuerySpec → `{ rows, meta }`, qui reste indépendant du moteur, de son langage et de son backend |

**Le point clé, c'est le contrat.** Dans le mode par défaut, le dashboard ne contient que des noms (`revenue`, `store`, `compare="year"`). Tout ce qui fait la spécificité de l'entreprise reste dans **son** moteur, qu'il s'agisse de la façon de calculer une période comparable ou de choisir Snowflake ou DuckDB. Le LLM n'a jamais besoin de connaître ces règles : il ne peut donc ni les contourner, ni mal les réécrire. Quand les mesures ne suffisent pas, des expressions SQL restent possibles, au choix du serveur (§4.5).

C'est aussi ce qui distingue BI Components de l'approche dominante du « chat avec ses données », où **le LLM écrit du SQL ou du Python exécuté côté serveur**. Dans BI Components :

- **aucune requête générée ne s'exécute telle quelle sur le serveur**. Le serveur reçoit des noms, des valeurs et, s'il l'autorise, des expressions SQL isolées (une par attribut, jamais une requête). C'est toujours lui qui écrit la requête ;
- **le code généré s'exécute dans le navigateur, isolé**, sans accès à l'application ni au réseau ;
- **les calculs restent ceux du moteur**, et le LLM ne réinvente pas la définition de la marge.

Pour une entreprise qui a investi des années dans ses définitions métier, cet argument pèse plus lourd que n'importe quelle fonctionnalité de graphique.

---

## 3. Le paysage, vu depuis ce problème

### 3.1 Les assistants (Claude Dashboards, ChatGPT, Gemini)

Claude Data et Claude Dashboards (fin 2026) permettent de construire des tableaux de bord en direct à partir de connecteurs MCP, avec des requêtes certifiées et du partage.

- **Aujourd'hui, ce n'est pas une alternative pour ce cas.** Les utilisateurs en magasin n'ont pas de compte, le moteur n'est pas exposé en MCP, et les tableaux de bord vivent dans Claude, pas dans les applications de l'entreprise.
- **Demain, c'est un risque partiel.** Si l'entreprise équipe ses collaborateurs du siège d'un assistant et expose son moteur en MCP, une partie des usages du siège pourrait y migrer. Les usages en magasin, intégrés aux outils du quotidien, resteront dans les applications.
- **La bonne réponse est de ne pas choisir.** Avec MCP Apps, **les mêmes balises, sur le même moteur**, peuvent s'afficher dans Streamlit, dans une application métier **et** dans Claude ou ChatGPT. Le moteur et la grammaire restent ceux de l'entreprise, et seule la surface change. Le projet l'a déjà prototypé, et c'est un atout stratégique fort.

### 3.2 Les « data agents » des plateformes (Snowflake Intelligence, Databricks Genie, nao, Hex…)

Ils supposent **leur** couche sémantique, **leur** exécution et souvent **des comptes** pour chaque utilisateur. Un moteur multi-backend sur mesure n'y entre pas. Ce ne sont pas des concurrents pour ce cas. Ce sont des produits pour les entreprises qui n'ont **pas** de moteur maison.

### 3.3 La BI embarquée (Luzmo, Embeddable, Metabase, Cube…)

Elles imposent leur moteur ou leur couche sémantique, leur modèle de données et leur facturation par utilisateur ou par volume. Pour des milliers d'utilisateurs en magasin, le coût et la double définition des métriques sont rédhibitoires. Ce n'est pas le même marché.

### 3.4 Les briques de « generative UI » (A2UI, MCP Apps, CopilotKit, Vercel AI SDK, Thesys…)

Ce sont les voisins les plus proches. Ils savent faire produire une interface à un LLM, mais **ils n'ont pas de composants data** : pas de requête décrite plutôt qu'embarquée, pas de filtres croisés, pas de période comparable, pas de pivot. Avec eux, il faut encore écrire toute la partie analytique.

**Ce sont des partenaires, pas des concurrents.** BI Components peut être **le catalogue analytique** qu'un agent A2UI ou CopilotKit utilise. À moyen terme, il vaut la peine d'exposer un catalogue A2UI.

### 3.5 Le LLM génère du Vega-Lite, Plotly ou ECharts avec les données dedans

C'est un schéma courant : un outil interroge le moteur, puis le LLM produit une spécification de graphique avec les données incluses.

- **Avantages** : rien à adopter.
- **Inconvénients** : un graphique par réponse, pas de tableau de bord, pas de filtre croisé, les données passent par le LLM (coût, fuites, chiffres « recopiés » avec des erreurs) et rien n'est rejouable.

BI Components fait mieux sur chacun de ces points, mais c'est **l'alternative par défaut** à battre dans le discours.

### 3.6 Le développement maison

C'est **le vrai concurrent**, et il gagne du terrain. Avec un agent de code, une équipe peut produire en quelques semaines quelques composants ECharts, un endpoint et un prompt. Ce qu'elle sous-estime :

- les filtres croisés, l'état dans l'URL, les comparaisons, les pivots avec des totaux justes, les exports ;
- l'isolation du code généré ;
- le validateur et la boucle de correction ;
- **la maintenance** quand dix applications en dépendent.

C'est l'argument « bibliothèque contre fait maison », classique et solide, **à condition** que la bibliothèque soit visiblement maintenue, versionnée et stable. C'est aujourd'hui le point faible (§6).

### 3.7 Conclusion sur le paysage

| Catégorie | Apporte son moteur ? | S'intègre à vos applications ? | Fait du tableau de bord généré ? | Pour ce cas |
|---|---|---|---|---|
| Assistants (Claude Dashboards…) | Non, mais impose son interface et des comptes | Non | Oui | Surface complémentaire (via MCP Apps) |
| Data agents (Snowflake, nao…) | **Oui, le leur** | Partiellement | Oui | Hors sujet |
| BI embarquée | **Oui, le leur** | Oui | De plus en plus | Hors sujet |
| Generative UI (A2UI…) | Non | Oui | Oui, sans composants data | Partenaire |
| Vega-Lite généré | Non | Oui | Un graphique, pas un tableau de bord | Alternative minimale |
| Maison | Non | Oui | Ce qu'on construit | **Le vrai concurrent** |
| **BI Components** | **Non, c'est le vôtre** | **Oui** | **Oui** | |

**La place existe, et elle est claire.** C'est la seule case du tableau qui combine les trois. Elle n'est pas immense : elle concerne les organisations qui ont un moteur maison et des applications à elles. Mais ces organisations sont nombreuses (grande distribution, banque, assurance, industrie, secteur public, éditeurs), elles ont du budget, et elles ont **toutes** le même problème en ce moment.

---

## 4. Ce qu'il faut changer dans le site et les messages

### 4.1 Le message principal

**Aujourd'hui :** *« AI-generated dashboards, safe to embed »*, puis trois modes à égalité, en commençant par une page statique sur un CSV.

Ce message pose deux problèmes :

- « AI-generated dashboards » place le projet dans la catégorie « BI générative », face à Claude, Snowflake et nao ;
- « safe to embed » fait de la sécurité l'argument principal et promet plus que ce que le navigateur peut garantir (§5).

**Proposition** (à affiner, mais l'idée est celle-ci) :

> # Dashboards on *your* metrics engine
> **BI Components** are HTML tags (`<score-card>`, `<bar-chart>`, `<data-table>`) that your apps, your developers and your LLM write. Each tag asks a question; **your engine answers it**, with your definitions, your backends and the rights of the person looking. Nothing to migrate, no accounts to create, no metrics to define twice.

Avec trois sous-messages, dans cet ordre :

1. **Bring your own engine.** Vos définitions, vos calendriers, vos backends (Snowflake, DuckDB, les deux). Un seul endpoint à écrire, un contrat documenté.
2. **Made for LLMs.** Un vocabulaire court que le modèle écrit bien, un validateur dont les erreurs se renvoient au modèle, et aucune donnée dans ce que le modèle produit. Des noms de mesures par défaut, des expressions SQL quand vous l'autorisez.
3. **In the apps you already have.** Streamlit, React, Vue, une page HTML ou Claude et ChatGPT via MCP Apps : les mêmes balises partout.

La sécurité arrive en quatrième position, comme une **propriété** : « le code généré tourne isolé dans le navigateur ; votre serveur décide de ce qui est répondu ».

### 4.2 La structure de la page d'accueil

| Aujourd'hui | Proposition |
|---|---|
| Une démo live sur un CSV (`sum(revenue)`, `date_trunc`) | Une démo en **mode moteur** : des noms de mesures (`revenue`, `compare="year"`), avec à côté la réponse JSON du moteur. On montre le contrat, pas le SQL. |
| « Three ways to use it » : statique, backend, sandbox | « **How it fits** » : un schéma *LLM → balises → vos applications → votre moteur → Snowflake / DuckDB / …*. Le mode statique devient « Try it in 30 seconds », en bas. |
| « Made for generated dashboards » (6 cartes, dont 3 sur la sécurité) | « **Why not build it yourself?** » : filtres croisés, comparaisons, pivots, exports, validateur, isolation, maintenance. C'est l'argument contre le vrai concurrent. |
| Rien sur l'usage réel | Un encart **« In production »** : des milliers d'utilisateurs en magasin et au siège, dans Streamlit, sur un moteur multi-backend. Avec le nom du client s'il l'accepte, anonymisé sinon. C'est la preuve la plus forte dont dispose le projet. |
| Le playground (conversations enregistrées) | Le garder, mais en le présentant comme « ce que vos utilisateurs verront », et ajouter si possible une version branchée sur un modèle. |

### 4.3 Les pages de comparaison

Sept pages comparent BI Components à des outils de BI : Evidence, Rill, Lightdash, dbt Charts, Mosaic, nao et Streamlit. Même nuancées, **leur existence affirme que ce sont des concurrents**. C'est l'inverse du positionnement voulu.

- **Les retirer du menu principal** et les regrouper sous une page « **When to use something else** » : « si vous n'avez pas de moteur, prenez Rill ou Lightdash ; si vous voulez un agent clé en main, prenez nao ». Cela renforce la crédibilité et clarifie la cible.
- **Garder la page Streamlit, mais la réécrire en « BI Components *in* Streamlit »** : c'est le cas d'origine, pas une comparaison.
- **Ajouter les pages qui manquent** :
  - « *vs building it yourself* » ;
  - « *vs letting the LLM write Vega-Lite / Plotly* » ;
  - « *with A2UI / CopilotKit / Vercel AI SDK* » ;
  - « *with Claude and ChatGPT (MCP Apps)* ».

### 4.4 Les guides

- **Un guide « Your metrics engine » en tête** : le contrat (QuerySpec, `{ rows, meta }`, erreurs), ce que le moteur doit garantir (droits, limites, noms connus), un exemple en Python et un en Node, et un exemple **multi-backend** (une mesure sur Snowflake, une autre sur DuckDB, routées par le moteur).
- **Un guide « Conversational interface in Streamlit »** qui part du cas d'origine : prompt, dictionnaire, boucle de validation, rendu, retour d'erreurs.
- **Les deux langages, mesures et SQL, présentés côte à côte** : les mesures par défaut, les expressions SQL comme ouverture contrôlée par le serveur. Ils sont disponibles sur les fichiers comme sur l'API (§4.5).
- **Le fichier de mesures (`measures.yaml`) présenté pour ce qu'il est** : un **moteur de démarrage** pour ceux qui n'ont pas de moteur, pas « le » format de métriques du projet. Sinon, il donne l'impression que BI Components veut devenir une couche sémantique, ce qui le replace face aux outils de BI.

### 4.5 Pages statiques et symétrie mesures / SQL

**Les graphiques dans une page MkDocs sur des fichiers** (le mode « page statique ») gardent leur place. Ce n'est pas un quatrième produit : c'est le même contrat, avec un fichier et DuckDB-WASM dans le navigateur comme moteur. Ce mode joue trois rôles :

1. **Rampe d'essai** : un vrai tableau de bord en 30 secondes, sans backend (« Pas encore de moteur ? Un fichier suffit »).
2. **Des chiffres vivants dans une documentation existante** : MkDocs, Docusaurus ou un wiki acceptent du HTML brut, donc les balises s'y collent sans plugin ni build. Exemples : la documentation d'un produit de données, un rapport publié en Parquet chaque nuit, la doc d'une équipe interne. Cela relève du sous-message « dans les applis que vous avez déjà ». Les alternatives (Evidence et Observable Framework, qui sont leurs propres générateurs de site ; Quarto, qui demande un build ; les plugins Vega-Lite ou Plotly, aux données figées) ne s'ajoutent pas aussi simplement à un site existant.
3. **Prototype avant production** : écrire le tableau de bord sur un extrait de fichier, puis le brancher sur le moteur sans changer les balises.

**La cible : deux langages, partout.** Les mesures nommées donnent la gouvernance : une définition, celle du moteur. Les expressions SQL donnent la flexibilité : explorer, poser une question que le dictionnaire n'a pas prévue, prototyper. Se limiter aux seules mesures serait restrictif. Il faut les deux, sur les deux sources :

| | Mesures nommées | Expressions SQL |
|---|---|---|
| **Fichiers** (DuckDB-WASM) | **À ajouter** : `<source-table url="orders.parquet" measures="measures.json">` | Existe |
| **API** (`<source-api>`, bac à sable, MCP Apps) | Existe | Existe (mode `table`), au choix du serveur |

Aujourd'hui, le connecteur DuckDB-WASM refuse le mode des noms (`src/connectors/duckdb-wasm.js`), et le fichier de mesures ne sert en JavaScript qu'au validateur. **Il faut porter en JS la résolution des mesures sur DuckDB-WASM.** Le moteur Python qui lit ce fichier existe déjà et les fixtures partagées serviront de référence. Une fois ce portage fait :

- les mêmes balises (`measure="revenue" compare="year"`) fonctionnent sur un fichier, sur votre moteur et dans Claude ;
- la démo d'accueil peut montrer des noms de mesures plutôt que `sum(revenue)` ;
- un prototype sur fichier passe en production sans réécriture.

**Ce que la symétrie implique, et qu'il faut dire honnêtement :**

- **Le serveur décide.** Sur l'API, les expressions SQL sont une permission que le moteur accorde ou non, par table, par colonne ou par profil d'utilisateur. Le contrat doit l'exprimer : le moteur annonce les modes qu'il accepte, le validateur et la référence donnée au modèle s'adaptent.
- **La vérification est celle du serveur** (§5) : une analyse sur l'arbre syntaxique (sqlglot en Python), une liste blanche de colonnes et de fonctions, les droits appliqués par le moteur. Les contrôles du navigateur restent une première ligne.
- **Le dialecte.** Les expressions sont aujourd'hui écrites pour DuckDB. Un moteur qui exécute sur Snowflake doit les traduire (sqlglot), ou annoncer son dialecte pour que la référence donnée au modèle le précise.
- **Les deux langages dans une même balise : à étudier.** Une expression SQL qui utilise une mesure (`revenue / nullif(orders, 0)`) donnerait la flexibilité du SQL sans redéfinir les mesures. C'est puissant, mais cela complique le moteur : à faire seulement si l'usage le demande.
- **Le message change légèrement.** Ce n'est plus « le LLM n'écrit jamais de SQL », c'est « **le LLM écrit des noms par défaut, des expressions quand vous l'autorisez, jamais une requête : c'est votre serveur qui l'écrit** ».

**Sur le site :**

- dans « How it fits », une ligne « No engine yet? Point the tags at a file » avec la démo MkDocs, en bas de page ;
- un guide court « Charts in your docs (MkDocs, Docusaurus…) », dont le site lui-même est l'exemple ;
- une page « Measures and SQL » qui présente le tableau ci-dessus et quand choisir l'un ou l'autre ;
- rappeler qu'en page statique, quiconque ouvre la page peut télécharger le fichier entier ;
- le poids (448 Ko de composants, puis DuckDB-WASM, plusieurs Mo) pèse davantage sur une page de documentation : le build modulaire et le chargement différé de DuckDB, seulement quand un graphique devient visible, deviennent prioritaires.

---

## 5. La sécurité : une promesse à reformuler

Vous avez raison : **vérifier les requêtes relève du serveur**. Un contrôle dans le navigateur ne protège de rien face à quelqu'un qui ouvre les outils de développement. Le site le dit d'ailleurs dans ses pages détaillées (« your server checks again »), mais le message principal (« safe to embed », « every query is checked ») laisse croire l'inverse.

**Ce que la bibliothèque garantit vraiment, et qu'il faut dire clairement :**

1. **Isolation du code généré dans le navigateur.** L'iframe `sandbox`, sans origine, a une CSP sans réseau. Le code écrit par le LLM ne peut ni lire l'application (cookies, jetons, DOM), ni envoyer de données ailleurs, ni naviguer. C'est une vraie propriété, testée, et c'est le cœur de la valeur « sécurité ».
2. **Aucune requête ni aucun code généré ne s'exécute tel quel côté serveur.** Le serveur reçoit des noms, des valeurs et éventuellement des expressions isolées, dans un format strict, et c'est lui qui écrit la requête. C'est la différence majeure avec les approches où le LLM écrit une requête SQL complète ou du Python exécuté sur le serveur.
3. **Un format de requête étroit**, qui rend la vérification côté serveur **simple** : des listes de noms connus et des valeurs. Avec des expressions SQL, le serveur vérifie des expressions isolées (de préférence sur l'arbre syntaxique, avec une liste blanche de colonnes et de fonctions), jamais une requête arbitraire.

**Ce qui est de la responsabilité du serveur (le moteur), et qu'il faut dire tout aussi clairement :**

- les noms autorisés, les droits de l'utilisateur, les limites et quotas ;
- en mode expressions SQL, la validation **sur le serveur**. Le paquet Python fournit justement ces contrôles **pour le serveur**, et c'est là qu'ils ont du sens.

**Ce que deviennent les contrôles côté navigateur :** **une première ligne utile**. Ils donnent un retour immédiat au modèle, refusent tôt les requêtes absurdes et défendent en profondeur. Ce n'est pas une garantie. Il faut l'écrire tel quel.

**Changements concrets :**

| Endroit | Aujourd'hui | Proposition |
|---|---|---|
| Hero, `mkdocs.yml`, README, `package.json` | « safe to embed » | Retirer ce slogan. Garder dans le corps du texte : « Generated code runs isolated in the browser. Your server decides what is answered. » |
| Accueil, carte « The viewer's rights, always » | « Every query is validated and answered by your application » | « Every query goes to **your engine**, which answers with the viewer's rights. » |
| `security.md`, section « Every query is checked » | Présentée comme une protection | La renommer « **What the browser checks (first line)** », avec un encadré en tête : « These checks give early, model-friendly errors. They are not a security boundary: your engine must check every query. » Puis une section « **What your engine must check** » placée **avant**. |
| README, mode 3 | « Every query it makes is checked (…), then answered by your `resolveQuery` » | Même inversion : le serveur décide, le navigateur pré-filtre. |

Le niveau de détail de la page de sécurité (téléchargements, liens, impression) reste une qualité. Mais il faut **réduire la surface** qu'on maintient : chaque nouvelle possibilité du bac à sable est une promesse de plus.

---

## 6. Ce qui ne va pas, et qui reste vrai

Ces points étaient dans la v1 et restent valables. Certains sont plus importants maintenant que la cible est claire.

### 6.1 Prioritaires (ils touchent l'argument « plutôt que de le faire soi-même »)

1. **La stabilité visible.** Une équipe interne qui développe des applications métier n'adoptera une bibliothèque que si elle est **versionnée, stable et publiée**. Aujourd'hui :
   - `package.json` dit 1.5.0 alors que le CHANGELOG annonce une 1.6.0 « non publiée » ;
   - la doc MCP épingle une 1.6.0 qui n'existe pas sur npm ;
   - le paquet Python est documenté avec `pip install`, mais n'est **pas sur PyPI** ;
   - l'index de la To Do présente comme « à faire » dix chantiers déjà livrés.

   **Il faut publier une 2.0 avec un contrat gelé**, et s'engager sur la compatibilité ensuite.
2. **Le contrat du moteur n'est pas un objet de premier rang.** Il est dispersé entre `query-engine.md`, `backend.md` et `sandbox.md`. Il faut :
   - un **schéma JSON versionné** de QuerySpec et de la réponse ;
   - une **suite de conformité** (`npx bi-components test-engine http://…`) qui vérifie qu'un moteur répond correctement : formats, erreurs, comparaisons, filtres, droits ;
   - la liste explicite de ce que le moteur peut personnaliser : périodes comparables, calendriers propres via `params`, `variables`, options.

   C'est **le produit**. Il doit se lire comme tel.
3. **La promesse « un LLM écrit cette grammaire correctement » n'est pas mesurée.** Il n'existe aucun benchmark. Le cas d'origine offre une ressource que personne d'autre n'a : **les vraies questions des utilisateurs en magasin**. Il faut :
   - constituer un jeu d'évaluation à partir des journaux (anonymisés) ;
   - mesurer la validité et la justesse par modèle ;
   - rejouer ces mesures en CI à chaque changement de grammaire.

   Cela sert à la fois le produit (choisir le modèle, mesurer les régressions) et le message public.
4. **La grammaire gonfle.** La référence pour le modèle est passée d'un budget de 12 000 à 20 000 caractères. Des mini-langages se cachent dans des attributs (`format="M:pct:bad<0.1:good>=0.3"`, `axis="0..1, right 0..1"`). Chaque ajout coûte en tokens et en erreurs du modèle. Il faut **geler, puis réduire**, l'évaluation servant d'arbitre.

### 6.2 Importants

5. **Le bundle : 448 Ko gzip** (ECharts complet). Dans Streamlit, c'est acceptable. Dans des applications métier sur des réseaux de magasins, cela compte. Il faut un build modulaire.
6. **Une seule devise nommée (`eur`).** C'est sans conséquence pour le cas d'origine, mais bloquant pour l'open source. Il faut un `currency:XXX` qui suit la locale.
7. **i18n et accessibilité.** Les libellés de l'interface (presets, « Total ») sont en anglais, alors que les utilisateurs en magasin travaillent en français. C'est probablement déjà contourné, mais cela doit devenir natif : traductions et texte alternatif des graphiques.
8. **La logique de contrôle existe deux fois (JS et Python).** Puisque la vérification qui compte est côté serveur, **la version Python devient la référence pour les serveurs Python**. Les fixtures partagées sont une bonne pratique à garder, et il faut éviter d'en ajouter une troisième copie.
9. **Le style de la documentation.** Elle est exhaustive, mais écrite dans un anglais très particulier, qui se lit comme une traduction. Elle gagnerait à une relecture par un anglophone natif et à être raccourcie de moitié.

### 6.3 Ce qui est bon, et qu'il faut préserver

- **Le choix du déclaratif** (des noms par défaut, des expressions SQL isolées en option, jamais de requête complète) pour la sortie du LLM, et le contrat indépendant du moteur. C'est la bonne architecture.
- **Les Web Components sans framework.** C'est ce qui permet de servir Streamlit **et** les applications des autres équipes avec la même bibliothèque.
- **Le validateur et ses erreurs à renvoyer au modèle.**
- **L'isolation du code généré**, solide et testée sur trois navigateurs.
- **Le support MCP Apps**, qui fait du projet un pont entre les applications de l'entreprise et les assistants.
- **Les tests** (885 tests unitaires, des tests e2e multi-navigateurs, des fixtures partagées).

---

## 7. La stratégie, en trois cercles

### Cercle 1 : le cas d'origine (maintenant, en continu)

C'est le client, le banc d'essai et la preuve à la fois. Objectif : qu'il soit **exemplaire**.

- **Observabilité** : journaliser les questions, les dashboards générés, les erreurs du validateur, les requêtes refusées par le moteur et les corrections. C'est la matière première des évaluations.
- **Évaluations** : un jeu de 100 à 300 questions réelles, avec les réponses attendues, rejoué à chaque changement de modèle, de prompt ou de grammaire.
- **Retour utilisateur** dans l'interface (« ce tableau de bord répond-il à ma question ? »).
- **Mesure de la valeur** : nombre d'utilisateurs actifs, questions par semaine, taux de dashboards sans erreur, temps gagné. **Ce sont les chiffres qui justifient l'investissement**, en interne comme en externe.

### Cercle 2 : les équipes internes qui développent les applications métier (3 à 6 mois)

C'est l'étape qui transforme une intégration en **plateforme interne**. Il faut un kit :

- **un endpoint standard du moteur de métriques** au contrat BI Components, que toutes les applications appellent ;
- **un thème** aux couleurs de l'entreprise (variables CSS, palette, typographie) ;
- **des wrappers** pour les frameworks des équipes (React et Vue sont déjà documentés, à empaqueter) et le composant Streamlit ;
- **un composant de conversation réutilisable**, et pas seulement le rendu. Chaque équipe ne doit pas réécrire la boucle prompt → validation → rendu → correction ;
- **une gouvernance** : qui ajoute une mesure au dictionnaire, comment une mesure devient visible pour le modèle, qui valide ;
- **un support** : une page interne, un canal, une version épinglée par application.

**Critère de succès** : deux ou trois applications d'autres équipes en production, sans intervention de l'équipe data dans leur code.

### Cercle 3 : l'open source (en parallèle, à petit budget)

Objectif réaliste : **devenir la réponse évidente pour les équipes qui ont un moteur maison**. Pas l'outil de référence de la BI. Cela demande peu de fonctionnalités nouvelles et surtout du **message** :

1. **Réécrire le site** selon le §4 et le §5. C'est le chantier le plus rentable.
2. **Publier une 2.0** : contrat gelé, schéma JSON, suite de conformité, npm et PyPI à jour.
3. **Publier une étude de cas** sur le cas d'origine, avec l'accord du client : architecture, nombre d'utilisateurs, ce que le moteur multi-backend apporte.
4. **Un ou deux articles techniques** :
   - « Why your LLM should not write SQL for your store managers » ;
   - « One metrics engine, every surface: Streamlit, your apps, Claude ».
5. **Des ponts vers les voisins** : un catalogue A2UI, un exemple CopilotKit ou Vercel AI SDK, et le serveur MCP Apps empaqueté. On ne cherche pas à concurrencer ces outils, mais à être **le composant data qu'ils n'ont pas**.

**Ce qu'il ne faut pas faire :**

- poursuivre la parité de fonctionnalités avec les outils de BI : cartes, drill-down, rafraîchissement automatique… seulement si le cercle 1 ou 2 les demande ;
- faire du fichier de mesures une couche sémantique concurrente ;
- ajouter des possibilités au bac à sable sans demande réelle ;
- viser la notoriété (étoiles) plutôt que l'adoption par des équipes qui ont le même problème.

---

## 8. Faut-il investir, et combien ?

**Oui.** La justification n'est pas l'open source. **C'est d'abord le cas d'origine**, qui suffit : une interface utilisée par des milliers de personnes, qui ne peut être remplacée par aucun produit du marché parce que le moteur est sur mesure. Ensuite, le cercle 2 multiplie la valeur à coût marginal faible, car chaque application métier évite de réécrire ce code.

**Le budget open source doit rester modeste** : site, release, étude de cas, articles et quelques ponts. La plupart du travail technique (évaluations, observabilité, kit interne, contrat formalisé) **sert les trois cercles à la fois**. C'est ce qui rend la stratégie peu risquée.

**Les signaux à suivre** :

| Cercle | Signal | Horizon |
|---|---|---|
| 1 | Taux de dashboards valides du premier coup, utilisateurs actifs, satisfaction | En continu |
| 2 | Nombre d'applications d'autres équipes en production | 6 mois |
| 3 | Équipes externes qui écrivent un moteur au contrat (issues, PR, mentions) | 12 mois |

Si le cercle 3 ne prend pas au bout d'un an, ce n'est pas grave : la bibliothèque reste l'infrastructure des cercles 1 et 2, et cela suffit à la justifier.

**Le risque principal à surveiller** est la généralisation des assistants d'entreprise. Si, dans deux ans, chaque collaborateur a un assistant branché en MCP sur le moteur de métriques, une partie des usages du siège peut se déplacer vers l'assistant. La parade est déjà dans le projet : **les mêmes balises dans MCP Apps**. Le moteur et la grammaire restent ceux de l'entreprise, quelle que soit la surface. Il faut continuer à investir sur ce point, sans en faire le centre.

---

## 9. En résumé

| | |
|---|---|
| **Positionnement** | Pas une BI. Un **frontend headless pour votre moteur de métriques**, écrit par vos développeurs ou par un LLM, dans vos applications. |
| **Place dans le paysage** | Réelle et peu occupée : la seule option qui combine *votre moteur* + *vos applications* + *tableau de bord généré*. Le vrai concurrent est le développement maison. |
| **Message** | Retirer « safe to embed » et « AI-generated dashboards » comme titre. Mettre en avant « Bring your own metrics engine », le contrat et l'usage en production. Retirer les comparaisons avec la BI du menu. |
| **Sécurité** | Garantir ce que le navigateur garantit (isolation du code généré, aucun code exécuté sur le serveur). Dire clairement que la vérification des requêtes appartient au serveur, et que les contrôles du navigateur sont une première ligne. |
| **Mesures et SQL** | Les deux langages sur les deux sources : ajouter les mesures nommées sur les fichiers (DuckDB-WASM) ; sur l'API, le SQL reste une permission du serveur. |
| **Technique** | Formaliser le contrat (schéma, conformité, 2.0), évaluer la grammaire sur des questions réelles, geler puis réduire la grammaire, construire un bundle modulaire, assurer l'i18n et une hygiène de release. |
| **Stratégie** | Trois cercles : le cas d'origine exemplaire, puis un kit pour les équipes internes, puis l'open source à petit budget avec un message net. |
| **Investir ?** | Oui. Le cas d'origine suffit à le justifier, l'interne le multiplie, et l'externe est une option à faible coût. |
