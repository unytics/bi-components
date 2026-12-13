---
title: ArtifactStore et Conversation dans la librairie Python (conception)
search:
  exclude: true
robots: noindex, nofollow
---

# `ArtifactStore` et `Conversation` dans la librairie Python

*Conception, 13 décembre 2026, écrite sur `main` (après 1.15.0). Demande du mainteneur : ajouter au paquet Python une classe Artifact Store, inspirée de ce qu'a Open Data Analytics (ODA), et une classe Conversation, toutes deux en stockage fichier ; le playground s'en sert pour ses conversations et ses artefacts ; ODA est ensuite reconstruit dessus. Minimal : seulement ce dont le playground et ODA ont besoin.*

## 1. Ce qui existe

**ODA** (`mcp/oda_mcp/store.py`, écrit « avec des noms neutres pour que BI Components le reprenne »). Un *Artifact* (id, titre, version publiée, votes, signalements, modération) a des *Versions* immuables numérotées 1, 2… (contenu, auteur, date, statut `draft → proposed → published | rejected`, pull request, commit). `save_version`, `list_versions`, `get` ; puis `promote` (ouvre la pull request par un `Publisher` GitHub), `mark` (décision de la revue), `vote`, `report`, `counts`, `voted`. Deux backends de `Records` : mémoire et Firestore (REST). Les ids sont des slugs (`co2-emissions-world`), vérifiés par `ID_RE`. Le contenu publié vit dans Git, `artifacts/<id>/dashboard.html` + `meta.yaml` + `thumbnail.png`, vérifié par `scripts/validate.py` (règles de la galerie) et rendu par `render.mjs` (vignette).

- **Générique** : l'artefact, ses versions immuables, leur numérotation sans conflit, un état modifiable de la version (le statut, la pull request).
- **Propre à ODA** : les règles de la galerie, le fragment et `meta.yaml`, la pull request GitHub, le catalogue, les votes, signalements et la modération, Firestore.

**Playground** (`docs/examples/server`, FastAPI + FastMCP, synchrone). Les artefacts de `save_artifact` sont dans `MemoryArtifactStore` (`stores.py`) : `{id (16 hex), version, title, html, author, created_at}`, `save` / `get(id, version)` / `versions`, 500 au plus. Les conversations enregistrées sont du Python (`conversations.py` : questions, puis étapes `{text, calls}` avec `$q1`, `$a1`) rejouées au démarrage par la boucle de l'agent ; `/api/config` donne pour chacune `{id, title, engine?, messages (user text / assistant parts), history (messages du modèle)}`. Les conversations en direct restent dans la page (`history` renvoyé à chaque `/api/ask`) : rien n'est gardé côté serveur.

## 2. API

Module `bi_components.store`, exporté par le paquet.

```python
ArtifactVersion(id, version, title, html, author=None, created_at, metadata={})   # gelée

class ArtifactStore(ABC):
    save(html, *, title, artifact_id=None, author=None, metadata=None) -> ArtifactVersion
    get(artifact_id, version=None) -> ArtifactVersion | None
    versions(artifact_id) -> list[ArtifactVersion]       # la première d'abord
    list() -> list[ArtifactVersion]                      # la dernière de chaque artefact, la plus récente d'abord
    update_metadata(artifact_id, version, changes) -> ArtifactVersion   # None retire une clé ; le HTML ne change pas
    delete(artifact_id) -> bool

Conversation(id=<16 hex>, title, messages=[], artifacts=[], metadata={}, created_at, updated_at)
    add_message({"role": ..., ...}); add_artifact(ArtifactVersion)   # {"id", "version"}, une fois

class ConversationStore(ABC):
    save(conversation) -> Conversation      # remplace, met updated_at
    get(id) -> Conversation | None; list() -> list[Conversation]; delete(id) -> bool
```

Implémentations : `FileSystemArtifactStore(root, *, limit=None)` et `FileSystemConversationStore(root)`. Une autre (base de données, stockage objet) est une sous-classe : ODA en écrit une pour Firestore.

**Décisions** (les plus simples, à revoir si besoin) :

- `save` avec un `artifact_id` inconnu **crée** l'artefact (ODA choisit ses ids, des slugs). Le playground, qui refuse un id inconnu, vérifie avec `get` avant.
- Le statut de publication n'est pas dans l'API : c'est de la `metadata` (`update_metadata`). ODA y met `status`, `content`, `pr_url`, `commit_sha`.
- Le HTML est le seul contenu d'une version. ODA y met le fragment `dashboard.html` ; le reste de sa pull request reste dans `metadata["content"]`.
- `Conversation.messages` est libre (des objets JSON avec un `role`) : le format du modèle de l'application. Le lien vers les artefacts est explicite, `artifacts: [{"id", "version"}]`, pas déduit des messages.
- Synchrone seulement : le serveur du playground et celui d'ODA appellent leurs stores depuis des routes synchrones ou `run_in_threadpool`.
- Pas de `MemoryArtifactStore` dans la librairie : les tests utilisent un dossier temporaire.

## 3. Sur le disque

```
<root artefacts>/<id>/1.json     {"id", "version", "title", "html", "author", "created_at", "metadata"}
<root artefacts>/<id>/2.json
<root conversations>/<id>.json   {"id", "title", "created_at", "updated_at", "metadata", "artifacts", "messages"}
```

- **Écritures atomiques** : un fichier temporaire (`.tmp-*.part`, `fsync`) dans le même dossier, puis `os.link` vers le numéro de version (échoue s'il existe : on prend le suivant) ; `os.replace` pour `update_metadata` et les conversations. Un lecteur ne voit jamais un demi-fichier ; deux processus qui sauvent en même temps obtiennent deux versions. Pour `update_metadata` et une même conversation, le dernier écrivain gagne (verrou dans le processus seulement).
- **Ids** : `[a-z0-9][a-z0-9_-]{0,63}`, vérifiés par `check_id` avant tout chemin : ni `.`, ni `/`, ni `\`, ni majuscule (systèmes de fichiers insensibles à la casse). Sinon `ValueError` ; le serveur répond 404 ou le refus de `save_artifact`.
- **Limite** : `limit` supprime les artefacts sauvés le moins récemment (le playground : 500, comme avant ; sur Cloud Run, le dossier est en mémoire).

## 4. Le playground

- `stores.py` : `MemoryArtifactStore` disparaît ; `artifact_store(name)` et `conversation_store(name)` donnent les stores fichier dans `STORE_DIR/<name>` ou un dossier temporaire. Les résultats de `query_data` restent en mémoire (`MemoryResultStore`, hors sujet).
- `save_artifact`, `/mcp/artifacts/{id}`, `/api/artifacts/{id}` lisent `ArtifactVersion` ; leurs réponses JSON sont les mêmes qu'avant.
- Les conversations enregistrées restent écrites dans `conversations.py` (des étapes à rejouer, pas des messages figés : leurs chiffres suivent la date du jour). Chacune, rejouée, devient une `Conversation` (messages de la page, `metadata`: moteur et `history`, `artifacts`: ce que `save_artifact` a sauvé), sauvée dans le store, et `/api/config` est relu depuis le store : identique à avant, aux ids aléatoires près (vérifié).
- Pas encore de conversations en direct gardées côté serveur : le jour où le playground en garde, c'est `ConversationStore.save` à chaque `/api/ask`.

## 5. Open Data Analytics

`mcp/oda_mcp/store.py` garde son interface (`save_version`, `promote`, `mark`, votes…), mais ses versions sont un `bi_components.ArtifactStore` : `FileSystemArtifactStore` pour les tests, le serveur sans base et `oda_local.py` ; `FirestoreArtifactStore`, une sous-classe écrite dans ODA, sur les mêmes documents Firestore qu'aujourd'hui. Les votes, signalements et la modération restent à ODA. ODA installe bi-components depuis PyPI : la PR attend une version publiée qui contient `bi_components.store`, puis le relèvement de l'épingle (`scripts/bump_bi_components.py`, `mcp/requirements.txt`).
