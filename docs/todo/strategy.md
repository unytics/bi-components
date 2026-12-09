---
title: Stratégie (9 décembre 2026, après 1.11.0)
search:
  exclude: true
robots: noindex, nofollow
---

# BI Components : où on en est vraiment, et trois paris

*9 décembre 2026, le soir de 1.11.0. Document interne, franc par choix. Il remplace la stratégie du matin même, qui a été en grande partie appliquée (1.10.0, le plan de [simplification](simplification.md), 1.11.0). Il prend plus de hauteur : moins sur ce qui a été livré, plus sur ce qui décidera si le projet compte dans six mois. Il débouche sur la [feuille de route](index.md). Le positionnement de l'[analyse de décembre](analyse-strategique-2026-12.md) reste la référence.*

---

## 0. En une page

- **Le produit est solide, l'adoption est nulle.** Un contrat testé, une sécurité au bon endroit, 1 235 tests unitaires JavaScript, environ 260 tests Python, 73 scénarios de navigateur dans trois navigateurs. Mais en dehors d'un grand réseau de distribution, le premier client, **il n'existe aucune trace d'un utilisateur** : 13 étoiles, 0 fork, 0 issue, 0 PR extérieure depuis la création du dépôt, 52 visiteurs uniques sur GitHub en quatorze jours. Les 817 téléchargements npm du mois et les 220 de PyPI viennent de dix publications en sept jours (miroirs, robots, CI), pas de lecteurs.
- **Le projet produit plus vite qu'il n'apprend.** 135 PR en huit jours, 128 commits les 8 et 9 décembre, dix versions npm entre le 3 et le 9 décembre (quatre le 8). Chaque PR est utile prise seule ; ensemble, elles ont fait grossir la surface, puis l'ont réduite (plan de simplification en 14 PR), sans qu'un seul nouvel utilisateur ait été rencontré entre les deux.
- **Le vrai manque n'est plus technique.** Ce sont trois choses que des agents ne peuvent pas faire seuls : un deuxième utilisateur réel, des mesures sur de vraies questions avec de vrais modèles, et des vérifications sur de vrais comptes. Tout ce qui demandait le mainteneur hors du code (évaluations, dbt Cloud, MCP Apps dans un vrai client, étude de cas, revue de sécurité) n'a pas avancé en deux versions. Tout ce qu'un agent pouvait faire seul a été fait, souvent deux fois.
- **Le trou fonctionnel le plus important** : le modèle ne voit jamais les chiffres. Il écrit des balises, le moteur y répond dans la page, et le modèle ne peut ni lire, ni interpréter, ni raconter ce que montre son propre tableau de bord. C'est ce qui sépare BI Components de nao, de Claude ou de ChatGPT en mode analyse. Le mainteneur en fait une direction principale ; ce document en fait le premier pari (§5).
- **Trois paris pour trois mois**, chacun avec le signal qui le réfute et une date : (1) le modèle lit les chiffres par une requête nommée, puis les dessine ; (2) de vraies questions et de vrais modèles confirment que la grammaire tient ; (3) un deuxième utilisateur, qui ressemble au premier.
- **À arrêter** : publier plusieurs versions par jour ; ouvrir une intégration, un exemple ou une page sans demande ; annoncer une règle puis la retirer le lendemain ; compter les PR comme du progrès.

---

## 1. Où en est le projet, en chiffres

| | 9 décembre 2026, 1.11.0 |
|---|---|
| Âge de la forme actuelle | PR #1 le 2 décembre ; #135 le 9. Le dépôt existe depuis mars 2025 |
| Versions publiées | 1.2.0 (3 décembre) à 1.11.0 (9 décembre) : dix versions en sept jours |
| `bi-components.js` | 107 kB compressés (68 kB en 1.8.0, 74 kB en 1.9.0) ; `echarts.js` 369 kB en plus dès qu'un graphique s'affiche ; le Host 56 kB |
| Code | environ 20 600 lignes dans `src/`, 7 500 lignes de Python |
| Tests | 1 235 tests unitaires JavaScript, environ 260 tests Python, 73 scénarios de navigateur × 3 navigateurs |
| Exemples | 19 (24 avant la simplification), chacun copiable seul, sources statique et bac à sable testées en CI |
| Site | 49 entrées de menu (73 avant ; cible 42), 21 guides pour **56 600 mots** (cible 30 000), 7 comparaisons pour 9 500 mots (cible tenue) |
| Services en ligne | **5 services Cloud Run** (playground, Streamlit, Cube, chat AI SDK, serveur MCP), un Worker Cloudflare (routage), un Worker de prévisualisation, un projet Supabase. Pas 4 comme le disait la version précédente. Trois anciens services (`bi-components-copilotkit`, `bi-components-streamlit`, `bi-components-cube-backend`) tournent encore sans être déployés : à supprimer |
| CI | 292 exécutions de `tests.yml` les 8 et 9 décembre, 31 annulées ; 808 exécutions de workflows en tout. `release.yml` : 8 échecs sur 14 |
| Adoption | 13 étoiles, 0 fork, 0 issue, 0 PR extérieure. Un utilisateur en production |

### Ce qui est solide

1. **Le contrat est un fichier, et il est testé** : schémas de requêtes et de réponses, `capabilities`, `npx bi-components test-engine`. Peu de bibliothèques de visualisation ont cela, et c'est ce qui rend crédible « votre moteur ».
2. **La sécurité est au bon endroit et dite honnêtement** : le moteur est la frontière, le frame n'a pas de réseau (`connect-src 'none'`), aucun jeton n'y entre. Les vues écrites par le modèle sont vérifiées sur l'arbre syntaxique, signées, relues à chaque requête, marquées `meta.certified: false`.
3. **La couche moteur** (#86) : Cube, MetricFlow, le dbt Semantic Layer partagent comparaisons, histogrammes, tri et `meta`, en JavaScript et en Python, sur des fixtures communes.
4. **Les vrais défauts trouvés par de vrais usages sont corrigés vite et bien** : la boucle de rendu (#114) et Babel en mode *loose* (#119) sont venus de Docusaurus, avec un test qui les empêche de revenir.
5. **Les exemples sont enfin cohérents** : une version en ligne, deux sources copiables, toutes lancées en CI. La démo Supabase tourne sur un vrai projet et elle est vérifiée chaque semaine.

### Ce qui est fragile

1. **Une seule preuve, et elle n'est pas publique.** Toute la crédibilité repose sur un client qu'on ne peut pas nommer, sans étude de cas.
2. **La promesse centrale n'est pas mesurée.** « Un modèle écrit bien ces balises » : les 50 cas publics sont générés, leurs réponses de référence aussi. Aucun score d'un vrai modèle sur une vraie question n'est publié. L'item est dans la feuille de route depuis deux versions.
3. **La documentation a perdu des pages, pas des mots.** 30 guides sont devenus 21, mais ils font 56 600 mots au lieu des 30 000 visés. Le plan a fusionné, il n'a pas coupé.
4. **La grammaire grossit malgré les règles.** Gelée en 1.9.0, dégelée en 1.10.0 ; la référence pour un modèle est passée de 15 803 à 18 338 caractères.
5. **Le poids.** 107 kB pour le cœur, 369 kB d'ECharts dès un graphique, sur des réseaux de magasins.
6. **La CI ralentit chaque fusion** : tests instables (voir la [feuille de route](index.md), item 5), publication fragile (la release GitHub `v1.10.0` manque toujours).

---

## 2. La fenêtre de marché, vue de plus haut

### Qui peut rendre le projet inutile, et à quelle vitesse

| Menace | Où en est-elle (vérifié en décembre 2026) | Ce que ça retire à BI Components |
|---|---|---|
| **Les entrepôts livrent leur propre IA/BI** | Snowflake : vues sémantiques GA (juin 2025), Cortex Agents GA (novembre 2025), Semantic View Autopilot GA (février 2026). Databricks : un espace Genie s'intègre dans une app par iframe (GA en 2026), les metric views alimentent tableaux de bord et Genie | Une entreprise entièrement sur Snowflake ou Databricks, dont les lecteurs ont des comptes, n'a pas de raison d'adopter une bibliothèque tierce. **Déjà le cas** |
| **Les couches sémantiques livrent leur affichage** | Cube : *Agentic Analytics* GA, intégrable dans les applications, graphiques personnalisés en HTML, CSS et Markdown (février 2026) | Pour un client de Cube Cloud, `<source-cube>` concurrence l'offre de son fournisseur. Reste utile sur Cube open source |
| **Les assistants affichent une interface** | MCP Apps, extension officielle de MCP depuis le 26 janvier 2026, dans Claude, ChatGPT, VS Code, Goose | N'importe qui peut afficher un graphique dans un assistant. Ce qui reste : un tableau de bord vivant, répondu par *votre* moteur, avec les droits de la personne |
| **Les standards d'interface générée** | A2UI 1.0 (Google, décembre 2026) ; json-render (Vercel) | Ils définissent l'enveloppe, pas les données. Le bon rôle : le catalogue de composants de données qui leur manque. Sans utilisateur, ce rôle n'a pas de valeur aujourd'hui |
| **Le format commun des définitions** | Open Semantic Interchange, devenu Apache Ossie (incubation) ; MetricFlow sous Apache 2.0 comme implémentation de référence | À terme, « brancher votre moteur » pourrait devenir standard. À surveiller, rien à construire sans demande |
| **Le développement maison** | Un agent de code produit une version « suffisante » en quelques jours | Le vrai concurrent, et il s'améliore chaque mois |

**Vitesse** : pour les entreprises mono-plateforme, la fenêtre est déjà fermée. Pour les autres, elle se ferme à mesure que les plateformes ouvrent leurs agents par MCP : douze à dix-huit mois, pas plus.

### La niche défendable, s'il y en a une

Elle est étroite, et elle ressemble exactement au premier client :

1. **un moteur de métriques maison ou multi-moteurs** (Snowflake et DuckDB, par exemple), que les plateformes ne couvrent pas ;
2. **beaucoup de lecteurs sans compte**, chacun limité à son périmètre (un magasin, une agence, une région) : des milliers de personnes pour lesquelles une licence par siège de Snowflake, Databricks ou d'un outil de BI embarquée ne se justifie pas ;
3. **des applications à soi**, y compris un chat auto-hébergé (Open WebUI) ou un assistant par MCP Apps ;
4. **un modèle qui écrit**, et un moteur qui garantit les chiffres.

Réseaux de distribution, franchises, banques et assurances avec agences, santé avec établissements, logistique avec sites. **Ce n'est pas « les équipes data » en général**, et le site parle encore trop à tout le monde. Le deuxième utilisateur doit venir de là.

---

## 3. L'adoption : la vérité inconfortable

- **Aucun utilisateur extérieur connu.** Pas une issue, pas une question, pas une PR extérieure. Les trois référents « Teams » du trafic GitHub viennent probablement de l'entourage du premier client.
- **Les téléchargements ne sont pas des utilisateurs.** npm : zéro avant le 3 décembre (première publication), puis 817 en cinq jours, au rythme des publications. PyPI : 220 en un jour, le lendemain de la première version.
- **Le site parle à des visiteurs qui ne viennent pas.** Dix-neuf exemples, sept comparaisons, vingt et un guides, pour un trafic de quelques dizaines de personnes.

**Ce qui ferait venir un deuxième utilisateur**, par ordre d'efficacité probable :

1. **Le réseau du mainteneur**, comme pour le premier. Une démonstration de trente minutes sur le moteur du prospect, pas un lien vers le site. C'est le canal qui a déjà marché une fois.
2. **Une étude de cas anonymisée** du premier client : l'architecture, le nombre de lecteurs, ce qu'un moteur maison apporte, ce que coûterait l'équivalent en licences. C'est la seule page qui parle au profil visé.
3. **« Votre moteur en une journée »**, mesuré : une personne hors du projet suit un seul guide et chronomètre. Tant que ce n'est pas fait, on ne sait pas si l'entrée est praticable.
4. **La démo Supabase et Docusaurus comme canaux d'acquisition** : le mainteneur les garde pour cela. Mesurer s'ils font venir quelqu'un (Plausible, référents GitHub) d'ici fin janvier.

Ce qui n'en fera pas venir : un nouvel exemple, une nouvelle intégration, une nouvelle page de comparaison.

---

## 4. Le mode de travail : un mainteneur et des agents

### Ce qu'il coûte

- **La surface croît plus vite que les utilisateurs.** Le 8 décembre a ajouté cinq apps, deux sources, un explorateur et quatre services ; le 9 en a retiré une partie. Exemple net : CopilotKit ajouté en ligne (#104), retiré le lendemain (#118). Les services `playground-streamlit` et `cube-backend` déployés (#104), puis plus déployés (#120), et ils tournent encore.
- **Des décisions qui ne tiennent pas un jour.** Gel de la grammaire en 1.9.0, dégel en 1.10.0. Gel écrit dans `CONTRIBUTING.md` et sur le site (#133), retiré une heure plus tard (#135). Une règle annoncée puis retirée affaiblit toutes les autres, y compris celles de sécurité.
- **Des versions trop fréquentes.** Dix versions en sept jours, presque toutes avec une section *Breaking*. Pour un adopteur, c'est le signe d'une API qui n'est pas prête, même quand chaque changement est justifié.
- **La CI comme goulot.** 292 exécutions de la suite en deux jours ; des tests instables (« render loop » dans Firefox et WebKit, le tableau de bord de ventes dans Chromium, un 403 passager sur `fastapi-direct`) qui demandent des relances à chaque fusion. 8 échecs de publication sur 14.
- **La relecture du mainteneur est la ressource rare**, et elle part dans des dizaines de PR par jour au lieu des conversations avec des utilisateurs.
- **Les documents d'analyse s'accumulent.** Plus de 2 000 lignes dans `docs/todo/` pour un projet à un utilisateur. Celui-ci inclus : il doit être le dernier de cette taille avant un nouveau signal du marché.

### Ce qu'il faut arrêter

1. **Plus d'une version par mois** (sauf correctif de sécurité ou de production). Les corrections s'accumulent dans `Unreleased`.
2. **Toute intégration, tout exemple, toute page sans demande nommée** (un utilisateur, un prospect, ou le premier client).
3. **Les plans de dix PR** sans signal extérieur. Un plan se justifie par un utilisateur ou par une mesure, pas par une relecture interne.
4. **Annoncer une règle** qu'on n'est pas prêt à tenir un mois.
5. **Mesurer l'avancement en PR.** Les indicateurs sont ceux des paris (§5).

### Ce qu'il faut garder

La vitesse sur les défauts réels (Babel, la boucle de rendu), la discipline des tests, le CHANGELOG à chaque fusion, et le fait que chaque PR reste petite et vérifiable.

---

## 5. Trois paris pour trois mois (jusqu'au 9 mars 2027)

### Pari 1 : le modèle lit les chiffres, puis les dessine

**Le constat, du mainteneur.** Aujourd'hui, les composants se dessinent à partir des balises, et le modèle ne voit jamais les données. Il ne peut donc ni les interpréter, ni dire « le magasin perd 8 % sur la famille X, surtout le samedi », ni choisir le bon graphique après avoir vu la forme des chiffres. nao le fait (son agent exécute la requête, voit les lignes, puis nomme le résultat, `query_f0ac20cd`, que ses graphiques dessinent) ; Claude et ChatGPT le font en mode analyse. Sans lecture, BI Components affiche ; il n'analyse pas. Pour une conversation sur ses chiffres, c'est le cœur du besoin.

**La direction, en clair.** Le sens inverse de celui d'aujourd'hui :

1. **Le modèle demande** au moteur par un outil (`query_data`, par exemple), avec une requête du contrat actuel (mesures nommées, ou une vue). Le serveur l'exécute **avec les droits de la personne qui converse**, par le même chemin que les requêtes des balises, jamais avec un compte de service.
2. **Le modèle reçoit** un résultat borné : quelques centaines de lignes au plus, ou un résumé (nombre de lignes, totaux, extrêmes) quand le résultat est plus grand, avec `meta` (dont `certified` et `computed_at`). Le résultat porte un **identifiant** signé par le serveur.
3. **Le modèle raisonne**, puis **écrit un tableau de bord** dont les balises renvoient à la requête par son identifiant, et un texte qui commente les chiffres qu'il a vus.
4. **Deux façons de rejouer**, à choisir par le Host :
    - **vivant** : la balise relance la requête enregistrée avec les droits de la personne qui regarde, et les filtres de la page s'appliquent ; les chiffres peuvent avoir changé depuis le commentaire ;
    - **figé** : la balise affiche le résultat enregistré, daté (« chiffres du 9 décembre, 10 h ») ; le commentaire et le graphique disent la même chose. Un bouton « actualiser » repasse en vivant.

**Ce qui existe déjà** : le mode `named` du contrat (`{"mode": "named", "name": ...}`, déjà accepté par les moteurs Python), la signature HMAC et la relecture des vues (`ViewRegistry`), `meta.certified` et le badge « Exploratory », le serveur MCP (`show_dashboard`, `run_queries`), la boucle `Conversation` (JavaScript et Python), et l'analyse des [dashboards figés](frozen-dashboards.md) : sa clé canonique et son connecteur de rejeu sont exactement la moitié « stockage et rejeu » de ce pari.

**Les questions à trancher** (premier item de la feuille de route) :

- **Qui stocke la requête et le résultat, et combien de temps.** Proposition : le serveur du Host, dans un magasin simple (mémoire, puis une table), clé = hash canonique de la requête + périmètre de droits ; durée courte pour le vivant (24 h, le temps de la conversation), plus longue pour un résultat figé gardé dans un tableau de bord sauvegardé.
- **La signature.** Comme les vues : un identifiant que le serveur a signé, lié au périmètre de droits qui l'a produit. Un résultat figé ne s'affiche qu'à une personne du même périmètre ; une autre personne déclenche une exécution vivante avec ses propres droits.
- **Ce que voit le modèle.** Des plafonds stricts (lignes, octets, nombre d'appels par tour), des agrégats par défaut, jamais de lignes de détail sans opt-in du moteur.
- **La grammaire.** Un seul attribut, ou rien : la balise peut envoyer une requête `named` dont le nom est l'identifiant. À décider avec un cas d'évaluation, selon la règle de 1.9.0.

**Les risques, francs** :

- **Les données partent chez le fournisseur du modèle.** Aujourd'hui, BI Components peut dire « aucune donnée ne passe par le modèle » ; ce pari le retire. Il faut un opt-in explicite du moteur (`capabilities`), le dire dans le guide de sécurité, et le proposer d'abord avec un modèle auto-hébergé (Open WebUI) ou dans le périmètre contractuel du client.
- **La sécurité par ligne doit s'appliquer aux requêtes du modèle**, pas seulement aux balises. Si l'outil passe par un autre chemin, le modèle devient une porte dérobée.
- **Coût et latence.** Chaque tour ajoute des appels au moteur et des jetons. Une réponse qui prend 20 secondes perd l'usage en magasin.
- **Cohérence.** Le texte commente des chiffres ; la balise vivante en montre d'autres le lendemain. D'où le figé par défaut pour un commentaire, avec sa date, et un signal visible quand le vivant diffère.
- **Il change le positionnement.** « La couche d'affichage » devient « affichage et lecture ». C'est voulu, mais il faut le dire sur le site seulement une fois que ça marche chez le premier client.

**Ce qu'il fait au document des dashboards figés** : il le remplace comme priorité et en reprend le cœur. Phase 1 du gel (clé canonique en JavaScript et en Python, connecteur de rejeu) devient la base du pari 1. La commande `freeze` pour la documentation et les sorties sans script restent « plus tard ».

**Le signal qui le réfute** : au 15 février 2027, sur au moins vingt vraies questions du premier client, les réponses avec lecture des chiffres ne sont pas jugées meilleures (à l'aveugle) que les tableaux de bord seuls ; **ou** le premier client refuse que des lignes partent vers le modèle, même agrégées, et aucun modèle auto-hébergé ne suffit ; **ou** le temps de réponse médian dépasse 15 secondes. Dans ces cas, on garde la lecture pour des résumés côté serveur et on n'en fait pas l'axe du projet.

**Date** : une première version chez le premier client avant le 31 janvier 2027 ; décision le 15 février 2027.

### Pari 2 : de vraies questions et de vrais modèles confirment la grammaire

**Le pari** : sur de vraies questions anonymisées du premier client, deux ou trois modèles actuels écrivent un tableau de bord valide et juste du premier coup dans au moins 80 % des cas, avec au plus une correction pour le reste. C'est la promesse « faite pour les LLM », jamais mesurée. Le pari 1 en a besoin comme point de comparaison.

**Le signal qui le réfute** : moins de 70 % de tableaux de bord valides et justes, ou une part importante de questions (plus d'une sur cinq) que la grammaire ne peut pas exprimer et qu'un modèle résout mieux en écrivant directement du code de graphique sur l'API du moteur. Alors, la grammaire n'est pas l'atout ; c'est le contrat et le moteur, et il faut réduire la grammaire plutôt que l'enrichir.

**Date** : scores publiés dans le guide des évaluations le 15 janvier 2027.

### Pari 3 : un deuxième utilisateur, qui ressemble au premier

**Le pari** : la niche (§2) existe hors du premier client. Une équipe d'une organisation à réseau (magasins, agences, sites), avec son moteur et des lecteurs sans compte, met BI Components en production, avec l'aide du mainteneur.

**Le signal qui le réfute** : au 9 mars 2027, malgré dix démonstrations à des organisations de ce profil, aucune ne lance un essai sur son moteur. Alors BI Components est un outil interne publié en open source, et c'est très bien ainsi : on le traite comme tel (une version par trimestre, la surface réduite à ce que le premier client utilise, le site réduit à une page et au playground).

**Date** : dix démonstrations faites au 31 janvier 2027 ; un essai lancé au 9 mars 2027.

---

## 6. Les 8 et 9 décembre, honnêtement

| | Ça valait le coup | Ça ne valait pas le coup |
|---|---|---|
| **Le moteur** | La couche moteur (#86) ; les comparaisons par jour justes (#92) ; Cube en bac à sable sans jeton dans le frame (#88, #94) | Le dbt Semantic Layer (#90) sans compte dbt Cloud pour le vérifier : du code qui a l'air fini |
| **Le navigateur** | La boucle de rendu (#114) et Babel *loose* (#119) : de vrais défauts, de vrais tests | `<metrics-explorer>` (#99) : 17 kB payés par toutes les pages, gelé le lendemain, sans demande. Bien fait, mais au mauvais moment |
| **Les vues** | `<source-view>` (#107) : le bon canal, honnête sur « non certifié », et une pièce du pari 1 | La phase 2 (matérialisation sur l'entrepôt) n'a pas de demande : elle attend le pari 1 |
| **Les exemples** | Supabase sur un vrai projet, vérifié chaque semaine (#115) ; deux sources testées par exemple (#123 à #125) | CopilotKit ajouté en ligne puis retiré (#104, #118) ; deux services déployés puis arrêtés (#120) ; six apps de framework au lieu de trois, chacune avec sa CI |
| **Le site** | Comparaisons 16 → 7 (#130) ; le menu par axes (#126) | Guides : 21 pages mais 56 600 mots ; le site est toujours trop gros pour son trafic |
| **La publication** | La publication automatisée, la relance sans doublon (#112, #113) | Dix versions en sept jours ; la release GitHub `v1.10.0` toujours absente |
| **Les décisions** | Les décisions du mainteneur écrites avant le plan de simplification : elles ont évité des retraits regrettables | Le gel écrit sur le site puis retiré (#133, #135) ; la grammaire gelée puis dégelée ; deux documents de stratégie le même jour |

**Bilan** : la moitié du travail des deux jours a servi un utilisateur (le premier client ou un futur). L'autre moitié a d'abord ajouté de la surface, puis payé pour la retirer.

---

## 7. Le gel : ce qui est gelé, ce qui ne l'est pas

**Où il est écrit** : ici seulement, par décision du mainteneur. Pas dans `CONTRIBUTING.md`, pas de bandeau sur le site (#133, revenu par #135). Les agents qui travaillent sur ce dépôt lisent ce document ; c'est là que la règle s'applique.

**Ce que « gelé » veut dire** : la partie reste en ligne, testée à chaque PR, reçoit les corrections de bugs et les mises à jour qu'impose une dépendance. Elle ne reçoit **aucune fonction nouvelle** tant qu'un utilisateur ne la demande pas. Une demande nommée lève le gel pour ce qui est demandé, pas plus.

**Gelés** :

- **`<metrics-explorer>`** : pas de parité avec Rill (pivot par glisser-déposer, choix des mesures, sélection de période à la souris, seuils…). À sortir du cœur (chargement à la demande) quand le poids sera traité.
- **Les catalogues A2UI et json-render** : ils restent générés depuis le manifeste, donc à jour des balises, mais sans travail propre. A2UI 1.0 vient de sortir : on ne suit sa migration que si quelqu'un l'utilise.

**Pas gelés, et pourquoi** (l'item 7 de l'ancienne feuille de route proposait de les geler ; le mainteneur les garde, voir les [décisions de la simplification](simplification.md#decisions-du-mainteneur-et-pourquoi)) :

- **`<source-supabase>`** : une démo en ligne vérifiée sur un vrai projet chaque semaine, et un canal d'acquisition. Maintenu normalement ; à mesurer (pari 3, §3).
- **Open WebUI** : le premier client en a besoin (chat auto-hébergé, modèle au choix). C'est même le terrain naturel du pari 1, puisque les données n'y quittent pas l'entreprise. À vérifier avec un vrai modèle.
- **Docusaurus** : un canal d'acquisition, sans lockfile pour en limiter le coût ; c'est lui qui a révélé les deux défauts du 9 décembre.
- **Svelte** : de plus en plus utilisé, et il montre que les balises marchent sans enveloppe.

Ils ne sont pas gelés, mais la règle générale s'applique à eux comme au reste : **pas de nouvelle fonction ni de nouvel exemple sans demande**. La différence avec le gel : ils peuvent évoluer avec leur écosystème sans qu'on le justifie.

**La grammaire** : pas de gel annoncé, une règle de pratique : une balise ou un attribut n'entre qu'avec un cas d'évaluation tiré d'une vraie question. Le pari 1 en sera le premier test.

---

## 8. Ce qu'on ne fait pas (inchangé, et plus que jamais)

- Pas d'outil de BI : pas d'éditeur, pas de sauvegarde de tableaux de bord par l'utilisateur, pas de planification, pas de comptes.
- Pas de service hébergé, pas de couche sémantique concurrente (le fichier de mesures et les tables `bi.*` de Supabase restent des moyens de démarrer).
- Pas de nouvelle intégration de framework, de chat, de site ou de base sans demande.
- Pas de nouveaux types de graphiques.
- Pas de 2.0.0 avant les paris 1 et 2 : le pari 1 peut changer le contrat.

---

## Sources

- Le dépôt, à `1650671` (1.11.0) : `CHANGELOG.md`, `scripts/sizes.json`, `mkdocs.yml`, `.github/workflows/`, `docs/todo/simplification.md`, `docs/todo/frozen-dashboards.md`, `src/mcp_server.js`, `python/src/bi_components/views.py` et `conversation.py`, `npm test` (1 235 tests).
- GitHub, 9 décembre 2026 : étoiles, forks, issues, PR, trafic des quatorze derniers jours, exécutions des workflows depuis le 8 décembre.
- [npm, téléchargements du dernier mois](https://api.npmjs.org/downloads/point/last-month/bi-components) et dates de publication ; [pypistats](https://pypistats.org/packages/bi-components).
- MCP Apps : [annonce du 26 janvier 2026](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/), [Thoughtworks Radar](https://www.thoughtworks.com/radar/platforms/mcp-apps).
- Snowflake : [annonces du Summit, juin 2025](https://docs.snowflake.com/en/release-notes/2025/june-summit) (vues sémantiques GA), [Semantic View Autopilot](https://www.snowflake.com/en/blog/semantic-view-autopilot/) (février 2026).
- Databricks : [notes de version AI/BI 2026](https://docs.databricks.com/ai-bi/release-notes/2026) (Genie intégré par iframe, metric views).
- Cube : [Agentic Analytics en GA](https://cube.dev/blog/cube-agentic-analytics), [intégration dans les applications](https://cube.dev/blog/announcing-embedded-agentic-analytics), [journal du 13 février 2026](https://cube.dev/changelog/2026-02-13-changelog-launch).
- A2UI : [A2UI 1.0](https://developers.googleblog.com/en/a2ui-10-build-delightful-fast-reliable-agentic-experiences/) (décembre 2026), [InfoQ](https://infoq.com/news/2026/12/google-a2ui-1/).
- Open Semantic Interchange : [dbt Labs](https://www.getdbt.com/blog/the-osi-spec-updates), [Apache Ossie](https://ossie.apache.org/updates/).
- nao : la [comparaison avec les assistants](../compare/assistants.md#nao).
