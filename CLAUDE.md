# Fine Print

> Dernière mise à jour : 2026-12-02

Les contrats de marque d'un créateur : on les stocke, un agent IA les lit (TL;DR, obligations,
échéances, alertes), prépare les messages de demande de modification, et se souvient de ce que
j'attends d'un contrat. Chaque contrat se lie à des **sponsos du Creator Studio**
(`../aylabs-creator-studio`), qui affiche le TL;DR sur la fiche de la vidéo.

## Stack

| Élément  | Choix                                                                         |
| -------- | ----------------------------------------------------------------------------- |
| Monorepo | npm workspaces (`apps/api`, `apps/web`)                                       |
| API      | Node 24 + Express 5, TypeScript **exécuté nativement** (type stripping)       |
| Base     | SQLite via `node:sqlite`, fichiers sur disque (`DATA_DIR/files/<contractId>`) |
| IA       | Claude (`@anthropic-ai/sdk`), `claude-opus-5-5`, sorties structurées          |
| Front    | React 19 + Vite + Tailwind v4 + TanStack Query, composants maison (`ui.tsx`)  |
| Image    | **une seule** : l'API sert le front construit (`WEB_DIST`)                    |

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
| `api/src/studio.ts`     | Lecture des sponsos du studio                                          |
| `api/src/routes.ts`     | Toutes les routes                                                      |

## L'agent

Trois gestes, tous en **sorties structurées** (`output_config.format`) revalidées par zod,
avec `fallbacks: 'default'` (repli serveur sur refus) :

- **Analyser** (`POST /contracts/:id/analysis`, effort `high`) → `AnalysisResult` : `tldr`,
  `parties`, `amount`, `mustDo`, `mustNotDo`, `keyPoints`, `deadlines`, `redFlags`
  (`high | medium | low`), `negotiationPoints`, `memorySuggestions`. Chaque analyse est
  gardée ; la dernière fait foi. Elle retient `documentVersion` : changer le fichier ou le
  texte la marque **périmée** (`analysisStale`).
- **Rédiger un message** (`POST /contracts/:id/drafts`) : points cochés de l'analyse +
  indications libres, ton, langue → `{ subject, body }`. **Rien n'est jamais envoyé** :
  l'écran propose de copier.
- **Discuter** (`POST /contracts/:id/chat`) : questions libres, 20 derniers tours relus. La
  question n'est écrite qu'**après** la réponse : un échec ne laisse pas de tour orphelin.

Le document part **en bloc `document`** pour un PDF (Claude lit la mise en page, les
annexes scannées), en texte entre `<contrat>` sinon, et porte un `cache_control` : la
discussion relit le même contrat à chaque question.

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

| Méthode                | Route                                        | Rôle                                                           |
| ---------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| `GET`                  | `/status`                                    | Agent configuré, modèle, adresse du studio                     |
| `GET`/`POST`           | `/contracts`                                 | Liste (`ContractView`) / création                              |
| `GET`/`PATCH`/`DELETE` | `/contracts/:id`                             | Un contrat. `text` modifié = nouvelle version du document      |
| `PUT`                  | `/contracts/:id/file`                        | Corps brut, `X-File-Name` encodé. PDF, .docx, .txt, .md, 30 Mo |
| `GET`/`DELETE`         | `/contracts/:id/file`                        | Le fichier (PDF `inline`) / le retirer                         |
| `GET`/`POST`           | `/contracts/:id/analysis`                    | Dernière analyse / analyser (`?today=` jour local)             |
| `GET`/`POST`           | `/contracts/:id/drafts`                      | Messages préparés / rédiger                                    |
| `DELETE`               | `/contracts/:id/drafts/:draftId`             | Supprimer un message                                           |
| `GET`/`POST`/`DELETE`  | `/contracts/:id/chat`                        | Discussion                                                     |
| `GET`/`POST`           | `/memories`                                  | `?status=` / ajouter (manuel, actif)                           |
| `PATCH`/`DELETE`       | `/memories/:id`                              | Texte, nature, statut (retenir, écarter)                       |
| `GET`                  | `/studio/sponsorships`                       | Sponsos du studio                                              |
| `PUT`/`DELETE`         | `/contracts/:id/sponsorships/:sponsorshipId` | Lier / délier                                                  |
| `GET`                  | `/studio/sponsorships/:id/brief`             | **Clé requise.** Ce que lit le studio                          |

## Déploiement

`release.yml` (appelle `ci.yml`) publie `ghcr.io/aymericlefeyer/fineprint` (`latest` +
`main-<sha>`) à chaque push sur `main`. Stack Dockhand **`fineprint`** (Homelab), image
unique, volume `fineprint-data` → `/data`, port hôte **3010**. On pousse avec
`~/.claude/bin/ship ~/Git/fineprint`.

Variables (Dockhand) : `ANTHROPIC_API_KEY` (secret), `FINEPRINT_MODEL`, `PUBLIC_URL`
(`http://192.168.68.87:3010`), `STUDIO_URL`, `STUDIO_API_KEY` (secret, même valeur que
`FINEPRINT_API_KEY` dans la stack du studio, qui joint Fine Print par
`http://192.168.68.87:3010`).

**Aucune authentification sur l'interface** : Fine Print n'est **pas** exposé par Pangolin,
seulement sur le réseau local / VPN. Les contrats sont sensibles ; une exposition publique
demanderait d'abord une authentification (Pangolin SSO, par exemple).
