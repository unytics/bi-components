---
title: Stratégie (9 décembre 2026)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : où on en est, et où aller

*9 décembre 2026. Document interne, franc par choix. Il fait suite à l'[analyse stratégique de décembre 2026](analyse-strategique-2026-12.md), qui a fixé le positionnement, et à la [troisième liste](done/third-twelve.md), entièrement livrée. Il intègre ce qui a été fusionné depuis 1.9.0 (#83 à #108) et un rapide tour du marché. Il débouche sur la [nouvelle feuille de route](index.md).*

---

## 0. En une page

- **L'outil est utile, mais pour un public étroit**, et la preuve tient pour l'instant à un seul utilisateur : un grand réseau de distribution, en production, sur un moteur de métriques maison, dans une application Streamlit utilisée par des milliers de personnes. Hors de ce cas, il n'y a pas encore de preuve d'adoption : 13 étoiles, aucun fork, aucune issue extérieure, environ 800 téléchargements npm par mois (dont une bonne part de CI et de robots).
- **Le positionnement de l'analyse de décembre est le bon, et il faut le tenir** : *la couche d'affichage, écrite par un LLM, des moteurs de métriques que les entreprises possèdent déjà*. Ce n'est ni un outil de BI, ni un agent, ni un service hébergé.
- **Ce qui est bien** : un contrat versionné et testable (schémas JSON, capabilities, suite de conformité), une frontière de sécurité placée au bon endroit (le moteur, pas le navigateur), un validateur dont les erreurs reviennent au modèle, une couche moteur partagée qui rend les connecteurs courts, et une base de tests sérieuse (trois navigateurs en CI).
- **Ce qui ne va pas** : la surface a explosé en deux jours (près de 90 commits les 8 et 9 décembre, cinq sources dans le navigateur, cinq moteurs Python, cinq paquets d'intégration, une vingtaine d'exemples dont quatre services en ligne). La grammaire, gelée en 1.9.0, a été dégelée le lendemain. Le bundle est repassé de 68 kB (1.8.0) à 106 kB compressés, et une page avec un seul graphique charge en plus les 369 kB d'ECharts. Le CHANGELOG « Unreleased » oublie la moitié de ce qui a été fusionné. Aucune évaluation n'a été faite avec un vrai modèle sur de vraies questions.
- **Le risque principal n'est pas technique** : c'est un projet porté par une seule personne et des agents, qui ajoute des fonctionnalités plus vite qu'il ne peut les vérifier sur de vrais comptes (dbt Cloud, Supabase, Open WebUI avec un vrai modèle, un vrai client MCP Apps), ni les maintenir.
- **Stratégie : quatre axes.** (1) Publier et stabiliser (1.10.0 maintenant, 2.0.0 quand le contrat est vérifié sur de vrais comptes). (2) Prouver sur le cas d'origine (évaluations réelles, observabilité, une étude de cas). (3) L'exploration gouvernée comme différence : les vues du modèle exécutées et matérialisées sur l'entrepôt, distinctes des chiffres certifiés. (4) Réduire : geler les exemples et connecteurs sans demande, alléger le bundle et la documentation. **On arrête d'ajouter des intégrations tant que ces quatre axes ne sont pas avancés.**

---

## 1. Est-ce que l'outil est utile ?

### Pour qui

Pour une équipe data ou plateforme qui a **déjà** :

1. un moteur de métriques à elle (maison, ou Cube, MetricFlow, le dbt Semantic Layer) avec ses définitions, ses périodes comparables et ses droits ;
2. des applications à elle (Streamlit, un portail, des applications métier, une documentation) ;
3. des lecteurs sans compte sur l'entrepôt, sur un outil de BI ou sur un assistant ;
4. l'envie d'y ajouter une conversation : « mon magasin contre la période comparable, par famille ».

Pour cette combinaison, le marché n'offre pas de produit qui se branche sur **son** moteur sans imposer **ses** comptes ou **son** interface. Le vrai concurrent reste le développement maison, que les agents de code rendent moins cher chaque mois.

### Pour quels cas

| Cas | Utile ? | Preuve dans le dépôt |
|---|---|---|
| Une conversation sur ses chiffres, dans une app existante, avec un moteur maison | **Oui, c'est le cœur** | Le cas en production ; `Conversation` (JS et Python), validateur, bac à sable, `embedDashboard` |
| Des tableaux de bord écrits par des développeurs dans leurs apps (React, Vue, Svelte) sur un moteur partagé | Oui | `bi-components/react`, `bi-components/vue`, guide *Many apps, one engine*, exemples React/Vue/SvelteKit |
| Des tableaux de bord dans un assistant (Claude, ChatGPT) via MCP Apps | Probablement, non prouvé | `npx bi-components mcp`, serveur MCP en ligne ; jamais vérifié dans un vrai client MCP Apps |
| Des graphiques vivants dans une documentation de métriques | Oui, marginal | Exemple Docusaurus, guide *Charts in your docs* |
| Une page statique sur un CSV | Oui, mais ce n'est pas un marché | DuckDB-WASM, fichier de mesures ; Evidence et Observable font mieux ce cas |
| Une exploration libre d'analyste | Non, sauf sous forme gouvernée | `<metrics-explorer>` et `<source-view>` s'en approchent ; Rill, Lightdash, Hex le font mieux |

### Avec quelle preuve

- **Forte** : un utilisateur en production à grande échelle, avec un moteur sur Snowflake et DuckDB. C'est la meilleure ressource du projet, et elle n'est pas publique.
- **Moyenne** : des tests nombreux (environ 17 000 lignes de tests JavaScript et 4 500 lignes de tests Python pour 20 500 lignes de `src/` et 7 500 lignes de Python), une suite de conformité qui tourne en CI sur les moteurs Python et navigateur, trois navigateurs pour la bibliothèque.
- **Faible** : les évaluations. Les 50 questions publiques sont générées, et les réponses de référence sont écrites par un agent qui a aussi écrit les cas (`docs/guides/evals.md` le dit). Aucun vrai modèle n'a été mesuré, aucune vraie question d'utilisateur n'est dans un jeu. La promesse « un modèle écrit bien ces balises » reste une hypothèse plausible, pas une mesure.
- **Absente** : une deuxième équipe, interne ou externe, qui l'utilise sans l'auteur.

**Conclusion** : oui, utile, et sans vrai équivalent pour ce cas précis. Mais tant qu'il n'y a qu'un utilisateur, le projet est un outil interne publié en open source, pas encore une bibliothèque adoptée.

---

## 2. Positionnement recommandé

> **BI Components affiche, dans vos applications, les tableaux de bord qu'écrivent vos développeurs et votre LLM, et c'est votre moteur de métriques qui y répond, avec les droits de la personne qui regarde.**

### Ce qu'on fait

- **Le contrat** entre les balises et le moteur (QuerySpec → `{ rows, meta }`, capabilities, schémas, suite de conformité). C'est le produit.
- **La sortie d'un LLM** : une grammaire courte, une référence adaptée au moteur, un validateur dont les erreurs reviennent au modèle, la boucle de conversation.
- **Le rendu sûr** : Web Components, bac à sable sans réseau, `embedDashboard`.
- **Des connecteurs vers les couches sémantiques existantes**, courts grâce à la couche moteur : Cube, MetricFlow, le dbt Semantic Layer. Un connecteur n'entre que s'il a un utilisateur.
- **L'exploration gouvernée** : les vues écrites par le modèle, vérifiées et exécutées par le serveur, visiblement « exploratoires ».

### Ce qu'on ne fait pas

- Pas d'outil de BI : pas d'éditeur, pas de sauvegarde de tableaux de bord, pas de planification, pas de cartes, pas de comptes.
- Pas de service hébergé ni de moteur concurrent des couches sémantiques. Le fichier de mesures reste un moyen de démarrer, pas une couche sémantique. `<source-supabase>` et son `install.sql` (tables `bi.measures`, `bi.dimensions`) s'approchent de cette limite : à geler.
- Pas de nouvelle intégration de framework, de chat ou de site sans utilisateur qui la demande. Les intégrations existantes suffisent à montrer le principe.
- Pas de nouveaux types de graphiques ni de parité avec Rill pour `<metrics-explorer>`.

---

## 3. Ce qui est bien

1. **Le contrat est un fichier, et il est testé.** `schema/query-spec.schema.json`, `schema/answer.schema.json`, `{"mode": "capabilities"}`, et `npx bi-components test-engine <url>` qui dit ce qui passe et pourquoi. Peu de bibliothèques de visualisation ont cela.
2. **La sécurité est au bon endroit, et elle est dite honnêtement.** Le moteur est la frontière ; les vérifications du navigateur sont une première ligne. Le frame a `connect-src 'none'` et ne voit jamais de jeton (y compris pour Cube dans le bac à sable, #88/#94). Quand les vues ont ouvert une brèche dans « aucune requête générée ne s'exécute sur votre serveur », la page de sécurité a changé en même temps (« unless you opt in to views »), comme l'analyse de `source-view.md` le demandait.
3. **La couche moteur (#86)** a factorisé comparaisons, histogrammes, tri et `meta` : Cube, MetricFlow et le dbt Semantic Layer partagent le même code, en JavaScript et en Python, sur des fixtures communes. C'est ce qui rend crédible « écrivez le connecteur de votre moteur en une journée ».
4. **Les comparaisons de périodes sont justes et partagées** (`bi-components/comparisons`, `yoy_364`, les jours fusionnés de #92). C'est un détail métier qu'un développement maison rate presque toujours.
5. **La grammaire est mesurée** : `scripts/grammar_usage.mjs`, `REFERENCE_BUDGET`, une référence qui omet ce que le moteur ou le bac à sable refuse (12 966 caractères au lieu de 16 462 en 1.9.0).
6. **`<source-view>` est fait dans le bon canal** (#107) : le SQL ne passe jamais par le frame, il est vérifié sur l'arbre syntaxique, signé, relu à chaque jeton, borné, et les réponses portent `meta.certified: false` avec un badge « Exploratory ». C'est exactement la forme recommandée.
7. **Les ponts vers l'écosystème du LLM** (catalogues A2UI, json-render, Markdoc, AI SDK, CopilotKit, MCP) positionnent la bibliothèque comme le composant de données qui manque à ces frameworks, sans les concurrencer. Markdoc (#85, #89) est le plus naturel : du texte et des chiffres entre les phrases, validés ligne par ligne.
8. **La publication est automatisée** : npm et PyPI par Trusted Publishing, une seule action, un site qui charge une bibliothèque versionnée (#87) et un Worker Cloudflare qui ne met plus en cache les réponses de Cloud Run (#98).
9. **Les exemples tournent en ligne** avec un modèle enregistré, sans clé déployée : on peut essayer sans compte.

---

## 4. Ce qui n'est pas bien

1. **Le bundle a repris 38 kB compressés depuis 1.8.0.** `bi-components.js` fait 106 kB compressés (68 kB en 1.8.0), dont environ 17 kB pour `<metrics-explorer>` et 4 kB pour Supabase, payés par toutes les pages, même celles qui n'en ont pas besoin. Surtout, **une page avec un seul graphique charge aussi `echarts.js`, 369 kB compressés**, puisque la décision est de garder ECharts complet. Le critère de l'item 10 de la [troisième liste](done/third-twelve.md) (« score cards, bars et lines sous 250 kB ») n'est donc tenu que pour une page sans graphique. Sur les réseaux des magasins, c'est le chiffre qui compte.
2. **Chaque application Vite ou SvelteKit embarque une copie inutile d'environ 250 kB** de `bi-components.js` (l'adresse `components` par défaut dans le bundle du Host).
3. **Le CHANGELOG « Unreleased » est incomplet.** Il décrit `<metrics-explorer>`, Markdoc, les apps et Open WebUI, mais pas `<source-cube>` (#83), la couche moteur (#86), le dbt Semantic Layer (#90), `<source-supabase>` (#105), `<source-view>` dans le bac à sable (#107), le site versionné (#87), ni le changement des périodes de fin de mois (#83, qui change des réponses). Il a aussi deux sections « Fixed ». Une release faite aujourd'hui serait mal documentée.
4. **Des vérifications sur de vrais comptes manquent** : dbt Cloud (chaînes de granularité, casse des colonnes, dialecte), Supabase (schéma exposé, passerelle, connexion supabase-js, `app_metadata`), Open WebUI avec un vrai modèle, MCP Apps dans un vrai client, Safari sur iPhone pour la hauteur des contrôles. Les guides décrivent des intégrations qui n'ont tourné que contre des simulations ou des images locales.
5. **Les apps d'exemple (React, Vue, Svelte, Docusaurus) ne sont testées que dans Chromium**, alors que la bibliothèque l'est dans trois navigateurs.
6. **Des défauts connus non corrigés** : un rendu de composant qui lève une exception peut boucler sans fin (vu dans Docusaurus) ; `formatDelta` affiche « -0% » ; `layout.css` vers 720 pixels mélange filtres et score cards dans une même grille ; `npm run build -- --sizes` écrit une entrée `layout.css` que les tests refusent.
7. **La documentation est trop longue.** Environ 93 000 mots pour 30 guides et 16 pages de comparaison. L'analyse de décembre demandait des pages deux fois plus courtes ; elles se sont allongées. Seize pages de comparaison pour un projet à un utilisateur, c'est plus que ce que l'on peut tenir à jour face à des concurrents qui changent chaque mois.
8. **`<metrics-explorer>` tire vers l'outil de BI.** Il est bien fait, mais c'est une exploration à la Rill, à l'opposé de « pas un outil de BI ». La liste de ce qui manque par rapport à Rill (pivot par glisser-déposer, choix des mesures, sélection de période à la souris, classements multi-mesures, seuils, couleurs « plus bas est mieux ») ne doit pas devenir une feuille de route.

---

## 5. Ce qui n'est pas bien du tout (risques graves)

1. **Surface trop large pour la capacité de maintenance.** Cinq sources dans le navigateur (`source-table`, `source-view`, `source-api`, `source-cube`, `source-supabase`), cinq moteurs ou registres Python (mesures, MetricFlow, dbt Semantic Layer, Cube, vues), cinq paquets d'intégration (React, Vue, A2UI, json-render, Markdoc), une vingtaine d'exemples, quatre services Cloud Run, un playground à quatre moteurs, une app Streamlit, et un Worker Cloudflare. Chaque dépendance (Docusaurus, SvelteKit, Open WebUI, CopilotKit, AI SDK, `dbt-sl-sdk`, supabase-js, Markdoc) change de version plusieurs fois par an. Pour une personne, c'est intenable sans geler la moitié.
2. **La vitesse dépasse la vérification.** 77 commits le 8 décembre, 13 le 9. Les PR sont écrites et relues par des agents ; les « done when » sont souvent vérifiés contre des simulations. Le risque est une bibliothèque qui a l'air complète et qui casse au premier vrai compte d'un nouvel utilisateur, ce qui coûte plus en crédibilité que l'absence de la fonctionnalité.
3. **La cohérence des décisions.** La grammaire a été déclarée gelée en 1.9.0 (« aucune nouvelle balise sans cas d'évaluation »), puis dégelée par #83, puis `<metrics-explorer>` a ajouté 920 caractères à la référence. Les vues et l'explorateur ont été ajoutés sans cas d'évaluation d'utilisateur réel. Une règle annoncée puis abandonnée en un jour affaiblit toutes les autres règles du projet, y compris celles de sécurité.
4. **Le message de sécurité devient plus complexe.** Avec les vues, du SQL écrit par le modèle s'exécute dans la base. Le cadre est bon (opt-in, lecture seule, liste blanche, signature, plafonds), mais la vraie barrière est le rôle de l'entrepôt, et la matérialisation (prochaine étape) fait perdre la sécurité par ligne si le périmètre du lecteur n'est pas dans la clé. Aucune revue de sécurité extérieure n'a été faite (elle est listée « hors code » depuis la troisième liste). C'est le risque le plus grave pour un adopteur en entreprise.
5. **Dépendance à un seul utilisateur, non nommable.** Toute la preuve repose sur un client qui ne peut pas être cité. Sans étude de cas validée par lui, ni deuxième utilisateur, le site ne peut montrer que des démonstrations.
6. **Pas de release depuis 1.9.0 alors que l'essentiel du travail récent y est.** Les guides en ligne décrivent `<source-cube>`, `<source-supabase>`, les vues, le dbt Semantic Layer, que `npm install bi-components` ne fournit pas. Un visiteur qui suit un guide échoue.

---

## 6. Concurrence : où on gagne, où on perd

Tour rapide, décembre 2026. Le marché converge vers « l'agent » : Evidence propose un agent accessible par MCP dans Claude et ChatGPT, Lightdash met en avant une « BI agentique », Rill combine BI as code et accès par MCP, Luzmo a un widget conversationnel (Luzmo IQ) et un générateur de graphiques, Observable insiste sur une IA qui « montre son travail ». Les éditeurs de BI embarquée (Sisense, Reveal, Toucan, Zoho, Bold BI) annoncent tous des tableaux de bord générés par l'IA. Reveal décrit la même idée que BI Components : l'IA produit une définition déclarative de tableau de bord, pas du SQL.

| Concurrent | Où on gagne | Où on perd |
|---|---|---|
| **Développement maison** (le vrai concurrent) | Contrat, comparaisons, validateur, bac à sable, export, tests : des mois de travail déjà faits | Un agent de code fait une version « suffisante » en quelques jours ; aucun risque de dépendance à un projet à un mainteneur |
| **Luzmo, Embeddable, Metabase embarqué** | Aucun compte, votre moteur, vos pages, open source, pas de coût par lecteur | Éditeur visuel, support, SLA, sécurité auditée, références clients, multi-tenant prêt à l'emploi |
| **Cube (Cloud, D3)** | Complémentaire : BI Components s'assoit sur Cube (`<source-cube>`, moteur Python, bac à sable) | Si Cube livre ses propres composants générés par l'IA, la valeur de la couche d'affichage baisse pour ses clients |
| **Evidence, Observable Framework** | Tableaux de bord écrits à l'exécution par un modèle, bac à sable, votre moteur | Rapports as code, écosystème, communauté, agent intégré ; bien meilleurs pour une page statique |
| **Rill, Lightdash, Superset** | Dans vos applications, sans compte, sans migrer les définitions | Exploration, gouvernance, partage, planification : un produit complet. `<metrics-explorer>` ne les rattrapera pas |
| **Streamlit** | Complémentaire : le cas d'origine est dans Streamlit | Pour un tableau de bord écrit à la main en Python, Streamlit seul suffit |
| **Snowflake Intelligence, data agents, Claude et ChatGPT** | Lecteurs sans compte, moteur maison, application existante | Pour des lecteurs qui ont un compte, l'assistant de la plateforme est déjà là, avec du SQL complet |
| **Générateurs de tableaux de bord par IA** | Chiffres du moteur, pas inventés ; aucune donnée dans la sortie du modèle | Ils produisent un résultat joli en une phrase, sans moteur à brancher |

**En résumé** : on gagne quand le moteur existe et que les lecteurs n'ont pas de compte. On perd dès qu'un acheteur veut un produit (éditeur, support, audit) ou qu'une plateforme intègre l'équivalent. La fenêtre existe, mais elle se referme : il faut des adopteurs avant que Cube, dbt ou Snowflake ne livrent leur propre couche d'affichage générée.

---

## 7. Ce qui a été livré depuis 1.9.0, et ce qu'il faut en penser

| Livraison | Avis |
|---|---|
| `<source-cube>`, moteur Cube, Cube dans le bac à sable via le Host (#83, #84, #88, #94) | **À garder.** Cube est la couche sémantique la plus répandue ; le bac à sable garde `connect-src 'none'` et le jeton reste dans le Host |
| Couche moteur (#86) | **Le meilleur investissement de la période.** Elle rend les connecteurs courts et cohérents |
| dbt Semantic Layer (#90, #96) | **À garder, à vérifier.** Jamais testé sur un vrai compte dbt Cloud |
| Markdoc, catalogue et conversation (#85, #89) | **À garder.** La forme la plus naturelle pour du texte avec des chiffres ; pas de nouvel investissement |
| `<metrics-explorer>` (#99) | **À garder, à geler et à charger à la demande.** Pas de parité Rill |
| `<source-supabase>` (#105) | **À geler.** Utile pour une démonstration ; pas d'utilisateur, une couche de définitions en SQL qui frôle le « pas de couche sémantique concurrente », et une passerelle jamais vérifiée sur un vrai projet |
| `<source-view>` dans le bac à sable, DuckDB (#107) | **La bonne direction.** C'est ce qui manque face aux data agents ; la phase 2 (entrepôt et matérialisation) est l'axe 3 |
| Apps React, Vue, SvelteKit, Docusaurus, Open WebUI (#97, #100, #102, #103, #108) | **Assez.** Elles prouvent le principe ; chacune est une dépendance à maintenir. Ne plus en ajouter |
| Apps en ligne sur Cloud Run (#104, #106) | **Utile pour essayer**, mais quatre services à surveiller et à payer |
| Site versionné, Worker sans cache (#87, #98) | **Nécessaire.** Reste à régler le cache de la zone Cloudflare (règle de contournement, Browser TTL « respect existing headers ») |
| Dédoublonnage et visibilité des exemples (#93, #95) | Bonne hygiène |

---

## 8. Stratégie à venir

### Axe 1 : publier et stabiliser

- **1.10.0 maintenant**, avec un CHANGELOG complet. Pas de 2.0.0 tout de suite : aucun attribut publié n'a été retiré depuis 1.9.0 (`embedDashboard({ connect })` n'a jamais été publié), mais des réponses changent (périodes de fin de mois, jours fusionnés), ce que la règle actuelle (« une version mineure peut changer l'API avant 2.0.0 ») permet.
- **2.0.0 quand le contrat est vérifié sur de vrais comptes** (dbt Cloud, Cube, un client MCP Apps, le moteur du cas d'origine) : à partir de là, le versionnage sémantique est un engagement.
- **Un vrai gel de la grammaire**, réécrit dans `CONTRIBUTING.md` : aucune balise ni attribut sans un cas d'évaluation tiré d'une vraie question ou d'une demande d'utilisateur.
- *On arrête* : les nouvelles balises et les nouveaux attributs.
- *Indicateurs* : une release par mois au plus ; zéro guide qui décrit une fonction non publiée ; CHANGELOG à jour à chaque fusion.

### Axe 2 : prouver sur le cas d'origine

- **Évaluations réelles** : des questions réelles (anonymisées) du cas d'origine, mesurées avec deux ou trois vrais modèles, et publiées pour le jeu public.
- **Observabilité en production** : taux de tableaux de bord valides du premier coup, nombre de corrections, erreurs vues par les lecteurs, questions par semaine.
- **Une étude de cas** validée par le grand réseau de distribution, même sans le nommer : architecture, nombre d'utilisateurs, ce qu'un moteur maison apporte.
- **Une revue de sécurité extérieure** du bac à sable, des vérifications serveur et des vues, avant la matérialisation.
- *On arrête* : les démonstrations nouvelles qui ne servent pas ce cas.
- *Indicateurs* : un score publié par modèle sur de vraies questions ; une deuxième application interne du même groupe en production ; un premier adopteur externe qui ouvre une issue.

### Axe 3 : l'exploration gouvernée

- **Phase 2 des vues** : exécution sur l'entrepôt avec matérialisation (Snowflake en tables `TRANSIENT`, BigQuery avec expiration du dataset, Postgres en `UNLOGGED`), nom haché sur le SQL normalisé, le dialecte et le **périmètre de droits du lecteur**, création paresseuse et dédupliquée, plafonds de coût, schéma lisible par l'API seule (voir [source-view.md](source-view.md), §11).
- **Le récit certifié / exploratoire** est la différence face aux data agents qui écrivent du SQL sans distinguer les deux.
- *On ne fait pas* : de pushdown en CTE sur l'entrepôt par défaut ; de nouvel attribut (`refresh`, `materialize`) sans cas d'évaluation.
- *Indicateurs* : une vue matérialisée par périmètre et par époque (pas une par requête de composant) ; coût par question exploratoire mesuré ; zéro fuite de périmètre dans les tests.

### Axe 4 : réduire

- **Geler** `<source-supabase>`, les exemples Open WebUI, Docusaurus, SvelteKit et la parité Rill : ils restent, testés en CI, mais sans nouvelle fonction. Retirer ce qui casse et que personne n'utilise, plutôt que le réparer indéfiniment.
- **Alléger** : charger à la demande `<metrics-explorer>`, les sources rares et l'export ; ne plus embarquer `bi-components.js` dans les apps Vite ; viser moins de 70 kB compressés pour le cœur.
- **Raccourcir la documentation** : guides deux fois plus courts, pages de comparaison regroupées (cinq ou six au lieu de seize), une page « commencer avec votre moteur » qui suffit.
- *Indicateurs* : nombre de dépendances d'exemple maintenues ; poids du cœur ; mots de la documentation ; temps pour qu'une équipe affiche un tableau de bord sur son moteur en suivant un seul guide (cible : moins d'une journée).

### Ce qu'on gèle ou arrête, en une liste

- nouvelles balises, attributs et types de graphiques ;
- nouvelles intégrations de framework, de chat, de site ou de base de données sans demande ;
- parité avec Rill pour `<metrics-explorer>` ;
- `<source-supabase>` au-delà de la correction de bugs ;
- dashboards figés ([frozen-dashboards.md](frozen-dashboards.md)) : bonne analyse, pas maintenant ;
- nouvelles pages de comparaison.

---

## Sources

- Le dépôt : `CHANGELOG.md`, `package.json`, `src/manifest.js`, `docs/guides/security.md`, `docs/guides/evals.md`, `docs/compare/`, les PR #83 à #108, `npm run build` (poids des fichiers).
- npm : [téléchargements du dernier mois](https://api.npmjs.org/downloads/point/last-month/bi-components) ; GitHub : étoiles et forks du dépôt.
- Marché : [Evidence Agent](https://evidence.dev/blog/evidence-agent), [Lightdash, agentic BI](https://lightdash.com/agentic-bi), [Rill, blog](https://www.rilldata.com/blog), [Observable, state of BI 2026](https://observablehq.com/blog/state-of-bi-and-data-analytics-2026), [Luzmo, Analytics 2.0](https://www.luzmo.com/blog/analytics-2-0-the-future-is-here), [Reveal, tableaux de bord générés](https://www.revealbi.io/blog/ai-powered-analytics), [Toucan, comparatif 2026](https://www.toucantoco.com/en/blog/best-ai-embedded-analytics-tools), [dbt, BI's second unbundling](https://roundup.getdbt.com/p/bis-second-unbundling).
