# Fine Print

> Dernière mise à jour : 2026-12-02

Les contrats de marque d'un créateur : on les stocke, un agent IA les lit (TL;DR, obligations,
échéances, alertes), prépare les messages de demande de modification, et se souvient de ce que
j'attends d'un contrat. Chaque contrat se lie à des **sponsos du Creator Studio**
(`../aylabs-creator-studio`), qui affiche le TL;DR sur la fiche de la vidéo.

## Stack

| Élément  | Choix                                                                        |
| -------- | ---------------------------------------------------------------------------- |
| Monorepo | npm workspaces (`apps/api`, `apps/web`)                                      |
| API      | Node 24 + Express 5, TypeScript **exécuté nativement** (type stripping)      |
| Base     | SQLite via `node:sqlite`, fichiers sur disque (`DATA_DIR/files/<versionId>`) |
| IA       | Claude (`@anthropic-ai/sdk`), `claude-opus-5-5`, sorties structurées         |
| Front    | React 19 + Vite + Tailwind v4 + TanStack Query, composants maison (`ui.tsx`) |
| Image    | **une seule** : l'API sert le front construit (`WEB_DIST`)                   |

```bash
npm install
npm run dev          # API (3002) + front (5174, proxy /api)
npm run typecheck
npm run build
npm run format
```

Mêmes contraintes que le studio : `erasableSyntaxOnly` (pas d'`enum`, pas de parameter
properties), imports relatifs en `.ts`, montants en **centimes** en base (`amount` en euros
dans les écritures). Les types du front (`apps/web/src/lib/types.ts`) **dupliquent**
`apps/api/src/domain.ts` : toute évolution du contrat se répercute des deux côtés.

## Fichiers

| Fichier                 | Rôle                                                                   |
| ----------------------- | ---------------------------------------------------------------------- |
| `api/src/db.ts`         | Migrations (`PRAGMA user_version`) — on en ajoute, on n'en modifie pas |
| `api/src/store.ts`      | Tout le SQL                                                            |
| `api/src/documents.ts`  | Fichiers : PDF gardé tel quel, `.docx` → texte (mammoth), `.txt`/`.md` |
| `api/src/ai/agent.ts`   | Prompts, appel à Claude, mémoire injectée                              |
| `api/src/ai/schemas.ts` | JSON Schema des sorties + revalidation zod                             |
| `api/src/studio.ts`     | Lecture des sponsos et de la fiche société du studio                   |
| `api/src/archive.ts`    | Copie NAS des versions stockées, rangement, sauvegarde de la base      |
| `api/src/routes.ts`     | Toutes les routes                                                      |

## Un contrat est un fil de versions

`contract_versions` (migration 3) : v1, v2… dans l'ordre de réception, **rien n'est jamais
écrasé**. Chaque version porte son fichier (`files/<versionId>`) ou un texte collé, et une
note. À chaque dépôt, deux gestes (`VersionUploader`, écran Versions et « Nouveau
contrat ») :

- **Analyser** : l'agent lit la version. À partir de la v2, il reçoit aussi la version
  précédente, son analyse et **les messages que j'ai préparés en réponse** (`drafts.version_id`),
  et remplit `changes` (ce qui a bougé, son avis) et `requests` (le sort de chaque demande :
  `accepted | partial | refused | not_addressed`). `negotiationPoints` ne garde que ce qui
  reste à obtenir.
- **Stocker** (`stored_at`) : la version fait référence et part sur le NAS. La **référence**
  est la version stockée la plus récente (`referenceVersionId`) ; le TL;DR qui fait foi
  (liste, studio) est celui de la référence, sinon de la version analysée la plus récente
  (`summaryVersionId`). Retirer le statut de référence ne retire rien du NAS.

Un message préparé reste rattaché à la version à laquelle il répond : c'est ce qui permet à
l'analyse suivante de dire ce qu'il en est advenu. La discussion porte sur la version la plus
récente.

La migration 3 a fait de chaque document existant la v1 de son contrat (fichier déplacé de
`files/<contrat>` à `files/<version>` par `moveLegacyFiles`, au démarrage, idempotent). Les
colonnes `file_*`, `text` et `file_version` de `contracts` sont mortes.

## La copie sur le NAS

`ARCHIVE_DIR` (absent = désactivée), monté depuis `/mnt/nas/Contrats` du homelab (partage
SMB du Synology, monté sur l'hôte Proxmox puis passé au LXC `docker` en `mp0` : un LXC non
privilégié ne peut pas monter de partage lui-même). Rangement :

```
Contrats/
  X-Sense — 2026-12-02 Vidéo dédiée — v2.pdf         ← contrats en cours, à la racine
  X-Sense — 2026-12-02 Vidéo dédiée — v2 — TL;DR.md
  Archives/
    X-Sense/…                                        ← « Terminé » ou « Abandonné »
    _sauvegardes/fineprint-AAAA-MM-JJ.db             ← la base, une par jour, 14 gardées
```

- Seules les versions **stockées** y vont ; le TL;DR est réécrit à chaque analyse d'une
  version stockée. Écriture en `.partiel` puis renommage ; jamais d'écrasement (« (2) »).
- Passer un contrat en Terminé / Abandonné **déplace** ses fichiers dans
  `Archives/<Marque>/`, le repasser en cours les ramène (`relocateArchive`, par préfixe
  `Marque — date Titre`). Renommer un contrat ou sa marque après coup laisse les anciens
  fichiers sous l'ancien nom.
- Un NAS injoignable ne fait **jamais** échouer un stockage : l'erreur reste sur la version
  (`archive_error`), « Réessayer » rejoue. La sauvegarde de la base (`VACUUM INTO` en local,
  puis copie) tourne au démarrage puis toutes les 24 h.
- **La base ne vit pas sur le NAS** : SQLite gère mal les verrous sur un partage réseau.

## L'agent

Trois gestes, tous en **sorties structurées** (`output_config.format`) revalidées par zod,
avec `fallbacks: 'default'` (repli serveur sur refus) :

- **Analyser** une version (`POST /contracts/:id/versions/:versionId/analysis`, effort
  `high`) → `AnalysisResult` : `tldr`, `parties`, `amount`, `mustDo`, `mustNotDo`,
  `keyPoints`, `deadlines`, `redFlags` (`high | medium | low`), `negotiationPoints`,
  `changes`, `requests`, `memorySuggestions`. Chaque analyse est gardée ; la dernière de la
  version fait foi.
- **Rédiger un message** (`POST /contracts/:id/drafts`) : points cochés de l'analyse +
  indications libres, ton, langue → `{ subject, body }`. **Rien n'est jamais envoyé** :
  l'écran propose de copier.
- **Discuter** (`POST /contracts/:id/chat`) : questions libres, 20 derniers tours relus. La
  question n'est écrite qu'**après** la réponse : un échec ne laisse pas de tour orphelin.

**Tous les appels sont streamés** (`beta.messages.stream`, `max_tokens` 64 000) : la
réflexion (`thinking: adaptive`, `display: 'summarized'`) compte dans `max_tokens`, et à
l'effort `high` elle consommait les 16 000 d'un appel simple avant la rédaction (« réponse
coupée »). L'analyse expose le flux au navigateur : `POST …/analysis` avec
`Accept: text/event-stream` rend des événements SSE `phase`, `thinking` (réflexion résumée),
`section` (clé de premier niveau en cours de rédaction, repérée dans le JSON partiel), puis
`done` ou `error`, avec un `: ping` toutes les 15 s pour les proxys. L'analyse va au bout
même si le navigateur se déconnecte. Écran : `AnalysisProgress` (barre : réflexion en
approche asymptotique de 40 %, puis une section sur douze ; chronomètre ; « voir la
réflexion »). Pour tester sans clé : un faux serveur SSE et `ANTHROPIC_BASE_URL`.

Le document part **en bloc `document`** pour un PDF (Claude lit la mise en page, les
annexes scannées), en texte entre `<contrat>` sinon, précédé d'un libellé de version ; le
dernier bloc porte un `cache_control` : la discussion relit la même version à chaque question.

### La mémoire

Table `memories` : `kind` (`expectation | need | red_line | style | fact`), `status`
(`active | suggested | dismissed`), `source` (`manual | agent`). Les souvenirs **actifs**
sont injectés dans le prompt système, rangés par nature : c'est ce qui fait juger chaque
clause à l'aune de mes attentes.

L'agent **propose**, il n'écrit pas : chaque réponse porte des `memorySuggestions`, rangées en
`suggested` (`Store.suggestMemories`) et affichées en tête d'écran (« Retenir » / écarter).
Un texte déjà connu — **écarté compris** — n'est jamais reproposé, sinon chaque analyse
ramènerait ce qu'on a refusé.

### Mes infos

Table `profile` (ligne unique, migration 2) : nom, forme juridique, SIRET, TVA, adresse,
signataire, e-mail, téléphone, signature, notes. **Un champ vide retombe sur la fiche société
du studio** (`GET {STUDIO_URL}/api/legal/company`, `fetchStudioCompany`, gardée 10 min en
mémoire ; « Relire le studio » passe `?fresh=1`). `GET /api/profile` rend `{ local, studio,
studioError, effective }` ; l'agent reçoit `effective` (sans la signature) dans son prompt
système, et signale un contrat qui ne serait pas au bon nom. La signature termine les
messages préparés. Écran `/infos` : la valeur du studio s'affiche en filigrane d'un champ vide.

## Thème

Clair, sombre ou **système** (défaut), choisi dans l'en-tête (`ThemeToggle`) et retenu par
l'appareil (`localStorage` `fp.theme`). Les couleurs sont des variables CSS (`index.css`) :
`paper`, `surface` (cartes), `subtle`, `ink`, `muted`, `line`, `accent`, `danger`, `warn`,
`ok`, redéfinies sous `.dark`. **Pas de `bg-white` ni de gris Tailwind en dur** : ils ne
suivraient pas le thème. Les badges colorés portent leur variante `dark:`. Un script dans
`index.html` pose la classe avant le premier rendu (sinon un éclair clair au chargement).

## Le lien avec le Creator Studio

- **Lecture des sponsos** : `GET {STUDIO_URL}/api/sponsorships` (route ouverte du studio),
  relayée par `GET /api/studio/sponsorships`. Fine Print **n'écrit rien** dans le studio.
- **Le lien vit ici** : `contract_sponsorships` (N:N), avec un instantané du libellé, de la
  marque et du titre de la vidéo pour rester lisible si le studio est injoignable.
- **Le studio lit le TL;DR** : `GET /api/studio/sponsorships/:sponsorshipId/brief`, **seule
  route authentifiée** (`Authorization: Bearer <STUDIO_API_KEY>`, comparaison à temps
  constant ; 503 sans clé configurée, 401 sinon). Réponse `{ contracts: ContractBrief[] }`,
  `url` construit sur `PUBLIC_URL`. **Contrat figé** : le studio en dépend
  (`FinePrintClient`, `ContractBriefCard`, variables `FINEPRINT_URL` / `FINEPRINT_API_KEY`).

## Endpoints

Base `/api`. Erreurs `{ error, code, details? }` : 422 validation, 400/404/409 métier, 502 IA
ou studio.

| Méthode                | Route                                         | Rôle                                                                      |
| ---------------------- | --------------------------------------------- | ------------------------------------------------------------------------- |
| `GET`                  | `/status`                                     | Agent configuré, modèle, studio, NAS                                      |
| `GET`/`POST`           | `/contracts`                                  | Liste (`ContractView`) / création (sans document)                         |
| `GET`/`PATCH`/`DELETE` | `/contracts/:id`                              | Un contrat. Changer `status` range ses fichiers NAS                       |
| `POST`                 | `/contracts/:id/versions`                     | Corps brut ; `X-File-Name`, `X-Version-Note`, `X-Pasted: 1`, `X-Store: 1` |
| `GET`                  | `/contracts/:id/versions/:versionId/file`     | Le fichier (PDF `inline`)                                                 |
| `PATCH`/`DELETE`       | `/contracts/:id/versions/:versionId`          | Note / supprimer la version                                               |
| `POST`/`DELETE`        | `/contracts/:id/versions/:versionId/store`    | Stocker (référence + NAS) / retirer la référence                          |
| `POST`                 | `/contracts/:id/versions/:versionId/analysis` | Analyser (`?today=` jour local), compare à la précédente                  |
| `GET`                  | `/contracts/:id/analyses`                     | La dernière analyse de chaque version                                     |
| `GET`/`POST`           | `/contracts/:id/drafts`                       | Messages / rédiger (`versionId`, défaut : la plus récente)                |
| `DELETE`               | `/contracts/:id/drafts/:draftId`              | Supprimer un message                                                      |
| `GET`/`POST`/`DELETE`  | `/contracts/:id/chat`                         | Discussion                                                                |
| `GET`/`POST`           | `/memories`                                   | `?status=` / ajouter (manuel, actif)                                      |
| `PATCH`/`DELETE`       | `/memories/:id`                               | Texte, nature, statut (retenir, écarter)                                  |
| `GET`                  | `/studio/sponsorships`                        | Sponsos du studio                                                         |
| `PUT`/`DELETE`         | `/contracts/:id/sponsorships/:sponsorshipId`  | Lier / délier                                                             |
| `GET`                  | `/studio/sponsorships/:id/brief`              | **Clé requise.** Ce que lit le studio                                     |

## Déploiement

`release.yml` (appelle `ci.yml`) publie `ghcr.io/aymericlefeyer/fineprint` (`latest` +
`main-<sha>`) à chaque push sur `main`. Stack Dockhand **`fineprint`** (Homelab), image
unique, volume `fineprint-data` → `/data`, `/mnt/nas/Contrats` → `/archive`
(`ARCHIVE_DIR`), port hôte **3010**. On pousse avec
`~/.claude/bin/ship ~/Git/fineprint`.

Variables : `ANTHROPIC_API_KEY` (secret, Dockhand), `FINEPRINT_MODEL`, `PUBLIC_URL`
(`https://fineprint.lefeyer.fr`, écrit dans le compose de la stack), `STUDIO_URL`
(`http://192.168.68.87:8080`, **le réseau local** : vu depuis le homelab, le domaine public
du studio renvoie la page de connexion Pangolin au lieu de son API), `STUDIO_API_KEY`
(secret, même valeur que `FINEPRINT_API_KEY` dans la stack du studio, qui joint Fine Print
par `http://192.168.68.87:3010`), `ARCHIVE_DIR`.

**Aucune authentification dans l'application.** Elle est exposée par Pangolin sur
`fineprint.lefeyer.fr` : la ressource **doit** garder l'authentification Pangolin (SSO)
activée, sinon contrats, profil (SIRET, adresse) et agent IA (facturé) sont ouverts à tous.
La route `/api/studio/...` du studio passe par le réseau local avec sa clé, sans Pangolin.
