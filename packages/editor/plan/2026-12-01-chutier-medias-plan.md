# Chutier et médias — plan

Statut : **En cours.** Actions 1 à 7 implémentées et testées (jsdom, tests d’intégration
sur instance CodPlay réelle). Reste : Safari, revue manuelle, puis les specs.

**Objectif (utilisateur, 1er déc.).** Une interface similaire à celle d’Elcé. Un
chutier recueille les médias disponibles ; on les glisse sur la scène. Ce sont des
items comme les autres, avec la contrainte couvrir / contenir.

Contrats : [modèle de document](../specs/editor-document-model-spec.md),
[persistance SQLite](../specs/editor-sqlite-persistence-spec.md),
[présentation des items](../specs/item-presentation-spec.md),
[création](../specs/block-creation-spec.md),
[preload](../../codplay/specs/preload-v2-spec.md),
[image](../../codplay/specs/image-component-v2-spec.md) et
[media-sync](../../codplay/specs/media-sync-v2-spec.md) CodPlay.
Référence Elcé : [API et fichiers média](../../elce/specs/project-api-spec.md#fichiers-média),
[sélecteur](../../elce/src/core/authoring/media/remix-media-picker.tsx),
[liste](../../elce/src/core/authoring/catalog/catalog-content-list.tsx).
Discussion d’origine (juillet) :
`git show '090e87fe^:packages/editor/plan/notes/2026-07-10-app-construction-discussion.md'`.

## Décisions

Issues de la discussion de juillet : import par bouton ou dépôt de fichiers du bureau ;
médias classés par type ; chutier **de la scène** par défaut, avec accès à ceux des autres
(masqué pour l’instant, voir l’action 5) ;
seul ce que le player sait rendre est accepté ; le contenu est assigné à la création de
l’item ; le rendu du chutier ne fait ni réseau ni traitement.

De l’utilisateur (1er déc.) :

- **M-1 — Place de l’item.** Règle de toute création (`creationPlace`) : dans la capsule
  sélectionnée, même vide, au-dessus de ses enfants ; sinon juste au-dessus de l’item
  sélectionné, dans le même parent ; sans sélection unique, au premier plan à la racine.
- **M-2 — Git.** `.editor-data/media/` est versionné **à titre provisoire**, pendant
  l’élaboration seulement (cela ne passe pas à l’échelle). Règle `temp` du `.gitignore` ;
  retrait à la fin de l’élaboration ou avec un stockage partagé des médias.
- **M-3 — Son.** Importé et listé, mais pas posé sur la scène : son exploitation suit un
  autre circuit, à définir.
- **M-4 — Cadrage.** Couvrir / Contenir ne s’interpole pas : réglage **pour tout l’item**
  (`Content.mediaFit`), Couvrir par défaut (comme Elcé).
- **M-6 — Plusieurs médias à la fois : évolution prévue.** `EditorActionsFacade` compose
  les commandes d’un item (`creationCommands`) à part de leur envoi ; une transaction
  pourra en réunir plusieurs, en une seule étape Undo.
- **M-9 — Suppression** : relève de la gestion des médias, évolution prévue.

Retenues avec le plan (« ok » du 1er déc.) :

- **M-1b.** Le point de dépôt ne choisit jamais le parent : il ne place que ce que la
  racine place librement. Dans une capsule, elle place l’item ; dans une liste, il garde
  sa taille sans position.
- **M-5.** À la racine, le cadre prend les proportions du média dans une boîte de
  40 × 30 cqw, centré sur le point de dépôt et gardé dans la scène. En grille fine, une zone
  racine de mêmes proportions est tracée autour du point, avec l’item (un seul Undo).
- **M-6b.** Un fichier du bureau déposé sur la scène est importé puis posé ; un son est
  seulement importé ; plusieurs fichiers déposés ensemble sont refusés avec un message.
- **M-7.** La vidéo démarre à l’intro de l’item et s’arrête à son outro ; les transitions
  ne les déplacent pas ; plus courte, elle reste sur sa dernière image.
- **M-8 (révisée).** CodPlay exige que toute ressource déclarée soit disponible : avec un
  fichier absent, l’instance n’est pas créée. Le contrat n’est pas contourné : la scène
  n’est pas affichée tant qu’un fichier manque, mais le pont signale quels fichiers, et le
  chutier marque « Fichier absent ». L’auteur retire l’item par la timeline. À rouvrir
  (voir « À décider »).

## Actions

Les tests ont précédé chaque action, avec leurs propres fixtures.

1. **Cadrage — fait.** `Content.mediaFit` ; le Builder place l’image ou la vidéo à 100 %
   de son item, avec `object-fit`, dans `img.style` / `video.style`, et rogne l’item à sa
   bordure arrondie (`overflow: hidden`, remplaçable par le décor).
   `tests/item-presentation/media-fit.spec.ts`.
2. **Lecture vidéo — fait.** Le Builder émet `START` à l’intro et `STOP` à l’outro
   résolus (`bounds`), avec le décalage de rendu ; un item masqué n’est pas construit.
   `tests/item-presentation/video-playback.spec.ts`. (`engine.advance` prend un temps
   absolu.)
3. **Stockage et API — fait.** `src/server/media/` (FileStorage Remix, écriture
   temporaire, SHA-256, `Range`) : `GET /api/media`, `POST /api/scenes/:sceneId/media`
   (corps brut, `name`, `width`, `height` en paramètres), `GET /api/media/*fileName`.
   Migration `20261201090000_add_media_catalog` (tailles, `scene_media`,
   `contents.media_fit`) ; helpers SQL partagés dans `sqlite-rows.ts`. Le serveur de
   développement doit être relancé pour migrer la base. `tests/server/media-api.spec.ts`.
4. **Service d’import — fait.** `src/app/media/media-catalogue.ts` (état, import fichier
   par fichier, doublons, erreurs, fichiers absents), `media-size.ts` (taille lue par le
   navigateur), `media-config.ts` (formats : ceux que CodPlay type par extension ; `.mov`
   et `.m4v` refusés avec un message). `tests/app/media/media-catalogue.spec.ts`.
5. **Chutier — fait.** `src/app/media/media-bin.tsx` sous les outils de création :
   champ et zone de dépôt, groupes Images / Vidéos / Sons, vignettes,
   glisser (image et vidéo), imports en cours, erreurs fermables, fichier absent.
   Le choix Scène / Tous est **masqué** (`MEDIA_BIN_SCOPE`, `temp`) : le chutier liste tous
   les médias, en attendant une interface plus soignée ; le filtre reste dans
   `mediaBinGroups`. `scene-player-bridge.ts` signale les fichiers absents (`onMissingResources`).
   `tests/app/media/media-bin.spec.ts`, `tests/scene-player-missing-media.spec.ts`.
6. **Dépôt sur la scène — fait.** `src/app/media/scene-drop/` (`drop-placement.ts` pur,
   `scene-drop.ts` pour les événements, monté avec le player). Le dépôt suit la règle
   partagée `creation-availability.ts`, aussi utilisée par les boutons de création.
   `EditorActionsFacade.createItem` accepte image et vidéo (`media`) et une zone `area`.
   `tests/app/media/drop-placement.spec.ts`, `scene-drop.spec.ts`,
   `tests/app/editor-actions-creation.spec.ts`, `tests/app/creation-availability.spec.ts`.
7. **Cadrage dans le Décor — fait.** Onglet « Média » (image et vidéo), champ « Cadrage »
   (`select` avec libellés `optionLabels`), écrit dans le contenu par `patchToContentArgs`,
   jamais dans le décor ; affiche Couvrir tant qu’il n’est pas choisi.
   `tests/media-fit-palette.spec.ts`.

## Reste à faire

- **Safari** (avec l’accord de l’utilisateur pour l’onglet, sur une scène de test) :
  importer image, vidéo et son par le bouton et par dépôt ; glisser
  une image et une vidéo sans sélection, avec un item sélectionné à la racine, avec une
  capsule (vide ou non) sélectionnée, en placement libre et en grille fine ; vérifier le
  cadrage (mise en page, bordure arrondie, taille interpolée, case de capsule) ; changer
  le cadrage ; Play, Seek, retour à 0 d’une vidéo, plus courte ou plus longue que l’item ;
  Undo et Redo ; rechargement ; fichier absent.
- **Revue manuelle** de l’utilisateur, puis mise à jour des specs (modèle de document :
  `mediaFit` ; persistance : API et tables média ; présentation des items ; création ;
  intégration V2 : dépôt, lecture vidéo, fichier absent).

## À décider

- **M-8.** Faut-il que la scène reste affichée quand un fichier manque ? CodPlay ne le
  permet pas aujourd’hui sans déclarer la ressource comme disponible, ce qui contournerait
  son contrôle ; l’alternative propre est que le Builder remplace l’item par un cadre vide
  quand son fichier est connu comme absent.

## Constats hors périmètre

- Modifier un texte écrit aussi `text` et `textAutoSize` dans le **décor** (en plus du
  contenu) : `patchToDecorArgs` (`decor-commands.ts`) ne les exclut pas. `mediaFit` est
  exclu. À traiter à part.
- Un fichier orphelin (import sans item) reste dans le chutier ; aucun nettoyage tant que
  la gestion des médias n’existe pas (M-9).

**Évolutions prévues, hors de ce plan :** plusieurs médias à la fois (M-6), gestion des
médias dont la suppression (M-9), exploitation du son (M-3), dépôt dans la timeline, lot
d’images → carousel, formats tiers (Lottie, Rive, 3D).
