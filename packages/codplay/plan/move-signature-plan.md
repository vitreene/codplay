# Plan — signature de `move` analysée une fois, forme compilée étiquetée

Statut : **En cours** — décisions prises, correction du cœur autorisée et
implémentée (30 nov.) ; revue de l’utilisateur et specs restantes.

## Objectif

Remplacer la reconnaissance de `move` par sa forme, dispersée dans les lecteurs
du runtime, par une analyse unique de la signature à chaque frontière d’entrée.
L’analyse produit une union discriminée étiquetée ; à l’intérieur, les lecteurs
ne voient que cette forme et font un `switch` exhaustif sur `kind`.

## Décisions de l’utilisateur (30 nov.)

- Forme compilée étiquetée ; aucun paquet compilé n’existe hors du dépôt : pas
  de compatibilité à conserver.
- Les tests qui écrivent l’artefact à la main changent avec la forme.
- D1 : discriminant `kind: 'position' | 'geometry'`.
- L’écriture auteur ne change pas, straps compris ; la signature est analysée
  après l’écriture, à la compilation quand la valeur y existe.

## État actuel (constaté)

Le `move` compilé est un `CompiledRecord` sans type. Lecteurs par la forme :
`readMove`, `readMoveTransition`, `isGeometricMove`, `selectEffectiveMove`
(`src/runtime/move/move-policy.ts`) ; occurrences (`materialize.ts`) ;
`isMoveActiveAt` (`motion-occurrences.ts`) ; `readTransition`
(`motion-schedule.ts`) ; état `move` et `move` géométrique
(`applyActionPayload`, `resolve.ts`) ; détection de `@root` initial
(`scene-builder.ts`, l. 475-478) ; durée de transition de l’aperçu DnD
(`list-dnd-preview/geometry.ts`). Producteur runtime : l’aperçu DnD fabrique un
`move` de placement depuis l’état de capture (`list-dnd-preview.ts`).

## Frontières d’entrée

1. **Compilation** (`src/scene/compiled/`) : `initial.move`, `actions.*.move`
   (pas de séquence compris) et `data.move` de toute donnée d’événement écrite
   dans la scène : `eventimes` de scène et de story (`scene-builder.ts`, compilés
   aujourd’hui sans analyse par `extractCompiledValue`), règles `emit` des persos,
   leurs événements et les événements de capture (`capture-compiler.ts`).
   Erreur : exception portant le chemin auteur, comme aujourd’hui.
2. **Journal** — `RuntimeTrackJournal.appendLiveEvent`
   (`src/runtime/player/pipeline/track-journal.ts`), point unique d’inscription
   des sorties de straps, des émissions live, des `eventimes` ancrés et de
   l’`endEmit` de capture (qui porte l’état de capture, donc le `move` du DnD).
   Un `data.move` invalide est refusé comme les autres entrées :
   `{ ok: false, code: 'RUNTIME_EVENT_MOVE_INVALID', message }`.
3. **Actions live non journalisées** — `setLiveActions`
   (`live-action-controller.ts`), dont les données fusionnent dans
   `resolveLiveActionState` sans passer par le journal.

Un strap ne peut pas être analysé à la compilation : sa valeur n’existe qu’à
l’exécution (cible tirée de l’état, chemin préparé selon des positions
courantes). Le journal est la première frontière où elle existe ; un Seek relit
le journal sans réexécuter les straps.

## Forme et analyseur

Module unique `src/scene/compiled/move-signature.ts`, partagé par la
compilation et le runtime :

```ts
type CompiledMoveTransition = Readonly<{ duration?: number; delay?: number; ease?: string;
  path?: Path; orientToPath?: boolean; rotateOffset?: { from: number; to: number } }>
type CompiledPositionMove = Readonly<{ kind: 'position'; target: string; mode?: MoveOrderMode;
  reparent?: boolean; reorder?: boolean; resize?: MoveResize; transition?: CompiledMoveTransition }>
type CompiledGeometryMove = Readonly<{ kind: 'geometry'; from?: MoveGeometry; to: MoveGeometry;
  transition?: CompiledMoveTransition }>
type CompiledMove = CompiledPositionMove | CompiledGeometryMove

function parseMove(value: unknown): { ok: true; move: CompiledMove } | { ok: false; field: string; message: string }
```

- Table déclarative des variantes : champs obligatoires (`target` ; `to`),
  champs permis et validateur de chaque champ. Une valeur relève d’exactement une
  variante ; un champ inconnu, aucune variante ou deux variantes : refus.
- Forme courte : une chaîne (`'@root'`, `'@off'`, identifiant) donne
  `{ kind: 'position', target }`.
- `path` doit être préparé ; la compilation prépare la chaîne SVG
  (`prepareAuthorPath`) avant l’analyse ; le runtime n’analyse jamais de SVG.
- Messages de migration conservés à la compilation (`flipMode`, `traversal`,
  `pathAnchor`).
- Une valeur déjà étiquetée est relue par la même table ; `kind` doit être
  celui de sa variante.

## Actions

1. **Analyseur et types** + tests de la table (variantes, refus, forme courte,
   valeur étiquetée).
2. **Compilation** : `compileMovePath` prépare le SVG puis appelle `parseMove` ;
   une fonction unique traite le `data.move` des données d’événement
   (`eventimes`, règles et événements `emit`, événements de capture) ; `validateMoveGeometry`
   retiré (remplacé par la table) ; détection de `@root` initial sur `kind`.
3. **Journal** : `appendLiveEvent` analyse `data.move` et stocke la forme
   étiquetée ; refus `RUNTIME_EVENT_MOVE_INVALID`.
4. **Actions live** : `setLiveActions` analyse `data.move` (règle d’erreur :
   D2).
5. **Lecteurs** : `move-policy.ts` (placement depuis `kind: 'position'`,
   validations de forme retirées), `materialize.ts` (occurrence pour
   `kind: 'position'` seulement), `motion-occurrences.ts`, `motion-schedule.ts`,
   `resolve.ts` (`geometry` → style ; `position` → état `move`),
   `geometric-move.ts` (entrée typée), `list-dnd-preview.ts` (produit la forme
   étiquetée), `list-dnd-preview/geometry.ts`. `isGeometricMove` retiré.
6. **Tests** : migration des huit fichiers qui écrivent l’artefact à la main
   (`pipeline`, `move-state`, `runtime-player`, `runtime-capture-player`,
   `html-pointer-capture-source-adapter`, `media-sync-module`, `facade`,
   `codec`) ; refus au journal ; `move` de strap analysé au journal (fixture
   propre) ; refus à la compilation.
7. **Specs** après validation : [move](../specs/move-v2-spec.md) (forme
   compilée, frontières), [pipeline](../specs/event-pipeline-v2-spec.md) (refus
   au journal), [codec](../specs/compiled-codec-v2-spec.md) si la forme y est
   décrite.

## Exécution (30 nov.)

Actions 1 à 6 faites ; action 7 (specs) après validation et revue.

- **Analyseur** : `src/scene/compiled/move-signature.ts` — `parseMove`, table
  `MOVE_VARIANTS`, `parseDataMove` (charge utile d’événement ou d’action live),
  `parseMoveTransition` (fragment de transition seul : un état de capture ne
  porte que la transition d’un move dont la cible est ajoutée au dépôt),
  `readCompiledMove` (lecture d’une valeur déjà analysée), types exportés.
- **Compilation** : `compileMovePath` garde les messages de migration
  (`flipMode`, `traversal`, `pathAnchor`), prépare une chaîne SVG puis appelle
  `parseMove` ; un chemin déjà préparé est accepté (données d’événement des
  démos). `compileEventimeMoves` couvre les `eventimes` (scène, story, événements
  imbriqués) ; `capture-compiler.ts` couvre les `data` des règles et événements
  `emit`. `deriveRootNodeIds` lit la scène compilée étiquetée.
- **Journal** : `appendLiveEvent` analyse `data.move` ; refus
  `RUNTIME_EVENT_MOVE_INVALID`. **Actions live** : `setLiveActions` ignore une
  action au move invalide, avertissement `RUNTIME_LIVE_ACTION_MOVE_INVALID`
  (`diagnosticOutput` du player transmis au contrôleur).
- **Lecteurs** : `move-policy.ts`, `materialize.ts`, `motion-occurrences.ts`,
  `motion-schedule.ts`, `resolve.ts`, `geometric-move.ts`,
  `list-dnd-preview/geometry.ts` lisent la forme étiquetée. L’aperçu DnD produit
  toujours son move depuis l’état de capture : il entre au journal par
  l’`endEmit` et y est analysé.
- **Code retiré** (devenu impossible : un move invalide est refusé aux
  frontières) : `isGeometricMove`, validations de forme de `move-policy.ts` et
  `motion-schedule.ts`, `MOUNT_PLACEMENT_INVALID`, `AUTHOR_MOVE_COMMAND_INVALID`,
  `AUTHOR_MOVE_LAST_INVALID_SAME_TICK` (exports de `runtime/player` compris). Le
  conflit de deux moves valides au même tick reste un avertissement
  (`AUTHOR_MOVE_CONFLICT_SAME_TICK`).
- **Constats** : un move géométrique en `initial` ne place rien (comme un
  initial absent) ; le mode d’ordre reste lu pour les seuls moves d’action.
- **Preuves** : `tests/scene/compiled/move-signature.spec.ts` (6 : variantes,
  forme courte, valeur étiquetée, refus, charge utile, fragment) ;
  `tests/facade/move-signature-boundaries.spec.ts` (4 : `eventimes` compilés et
  refus ; move d’un strap étiqueté au journal ; refus au journal avec son code ;
  action live ignorée avec avertissement) — sans l’analyse au journal, les tests
  du strap et du refus échouent. Fixtures migrées : `pipeline`, `move-state`,
  `runtime-player`, `motion-schedule`, `facade` ; attentes de forme compilée :
  `position-demo`, `slot-component`, `scene-builder`, `geometric-move`. Les trois
  tests du move invalide toléré au runtime sont repris (conflit de même tick).
  Suite CodPlay : 125 fichiers, 1 043 tests + 1 échec attendu ; typecheck ;
  `build:player` ; tests de démo motion (22) ; Elcé 668/668 ; démos 1/1. Editor
  (version de cette branche) : 10 échecs, identiques sans ces changements.

## Décisions à prendre

| Id | Question | Proposition |
|---|---|---|
| D2 | Action live dont le `move` est invalide. | **Décidé (30 nov.)** : action ignorée pour cette source, avec un diagnostic runtime ; la capture continue. |

## Hors périmètre

Les champs de chemin de `style.x` / `style.y` gardent leur reconnaissance
actuelle ; leur passage au même modèle sera traité ensuite.

## Invariants

- Écriture auteur inchangée (scène, straps, captures).
- Analyse une seule fois par valeur et par frontière ; aucune analyse dans la
  reconstruction d’une frame.
- Comportement de `move` inchangé pour une valeur valide.

## Acceptation

Tests des actions 1 à 6 ; suite CodPlay complète ; typecheck ; build du player ;
tests de démo (`position-demo.spec.ts`, `story-*-motion.spec.ts`) qui
exercent les `move` de straps.
