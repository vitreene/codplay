# Signatures reconnues par leur forme au runtime — note d’audit

Chantier futur, décidé par l’utilisateur (30 nov.) : élargir la compilation à des
versions standardisées des signatures, sur la base des conclusions du chantier
`move` ([plan](../move-signature-plan.md)). Cette note prépare l’audit ; elle ne
décide rien.

## Conclusions reprises du chantier `move`

- Une signature est analysée **une fois, à chaque frontière d’entrée** :
  compilation (scène écrite par l’auteur), journal (`appendLiveEvent` : straps,
  émission live, fin de capture), actions live non journalisées.
- L’analyse suit une **table déclarative** des variantes (champs obligatoires,
  champs permis, validateur par champ) ; une valeur relève d’exactement une
  variante ; champ inconnu, aucune variante ou deux : refus, avec le chemin du
  champ.
- Elle produit une **forme étiquetée** (union discriminée) ; les lecteurs du
  runtime font un `switch` exhaustif et ne testent plus la forme.
- **L’écriture auteur ne change pas**, straps compris ; une valeur produite à
  l’exécution est analysée au journal, première frontière où elle existe.
- Les tests qui écrivent l’artefact à la main suivent la forme compilée.

## Mauvaise pratique visée

Reconnaître la variante d’une valeur compilée **par sa forme, dans un lecteur
du runtime** :

- le test est refait à chaque reconstruction d’image, pas une fois à l’entrée ;
- il est dispersé : plusieurs lecteurs portent chacun leur version du test ;
- le repli est implicite : une valeur qui ne correspond à aucune forme est
  traitée comme une autre variante au lieu d’être refusée. Exemple :
  `resolveStyleValue` renvoie tel quel un objet sans `to`, donc
  `{ tio: 5 }` devient une valeur de style sans erreur.

À distinguer de la **validation unique d’une entrée à sa frontière**, qui est la
bonne pratique (validateurs de profil des composants, `snapshot.set`, mises à jour
d’état).

## Relevé préliminaire (30 nov., par recherche textuelle, non exhaustif)

| Signature | Reconnaissance actuelle | Où |
|---|---|---|
| Animation de style `{ from?, to, duration?, delay?, ease?, loop?, alternate? }` | objet avec `to` ; longueur détectée par `isLengthTween` ; canal de transform par `resolveScalarTransformProperty` | `pipeline/resolve.ts` (`resolveStyleValue`, `isLengthTween`, `resolveTransformStyleValue`), `pipeline/style-timing.ts` |
| Chemin d’une animation `x`/`y` (`path`, `orientToPath`, `rotateOffset`) | propriété `x`/`y`, objet avec `to`, chemin préparé | `pipeline/style-path.ts` (`isPathAxisTween`, `axisEndpoints`) ; compilation : `compileStylePaths` |
| Valeur d’action : patch, `true`, `null`, séquence, `TweenAction` | tableau de pas valides ; objet avec `duration` positive et référence de fonction | `pipeline/action-sequence.ts` (`isActionSequence`, `isTweenAction`), `pipeline/action-resolution.ts` |
| Patch de classe | objet (`add`/`remove`) ou chaîne | `pipeline/resolve.ts` (`applyClassNamePatch`) |
| Durée propagée à la fin d’une capture | style « en forme de transition » : objet avec `to` sans `duration` | `capture/runtime-capture-session.ts` (`propagateDuration`) |
| Transition d’un `broadcast` média | `{ from: {...}, to: {...}, duration }` lu champ à champ | `capabilities/media-sync/media-sync-broadcasts.ts` (`readMediaTransition`) |

Fichiers où `isPlainRecord` est le plus présent dans le runtime (indicateur, pas
un défaut en soi) : `pipeline/resolve.ts` (9), validateurs média et input (6),
`action-sequence.ts`, `runtime-capture-session.ts`, `media-sync-broadcasts.ts`
(4).

## À établir par l’audit

- La liste complète des signatures de valeurs compilées lues par le runtime, et
  pour chacune ses lecteurs et ses frontières d’entrée (compilation, journal,
  actions live, capture, `snapshot.set`).
- Les valeurs produites à l’exécution qui portent ces signatures (données
  d’événements, états de capture, sorties de straps) et le point où elles
  doivent être analysées.
- Le lien avec l’harmonisation de l’écriture from/to
  ([backlog](../evolutions/evolution-backlog.md)) : les animations de style et
  la transition `broadcast` ont deux écritures.
- Les tests qui écrivent l’artefact à la main, à migrer avec chaque forme.
