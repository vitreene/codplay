# Liaisons événementielles entre stories

Le placement des stories est défini dans le [modèle de scène](./scenes-multi-story.md).
Une liaison décrit la correspondance entre un événement émis et un événement
reçu. Une story peut recevoir le déclenchement qui monte son root et les
événements qu'elle écoute déjà. Dans le premier état, l'interface associe des
événements entre stories. L'édition de l'association d'un événement reçu à
une action est différée.

## Sources du premier état

- La fin d'une piste master audio ou vidéo.
- Un cue de son.
- Un marqueur posé par l'auteur.
- Un instant de scène saisi numériquement, comme source temporelle à préciser.

Un marqueur placé à 2 s peut par exemple déclencher une story prévue dans un
item conteneur. Les cues appartiennent au contenu de leur média. Les marqueurs
auteur sont déplaçables et appartiennent à leurs pistes. Leur distinction est
décrite dans la [spécification de la timeline](../../../specs/sequence-editor-v2-cues-markers-spec.md).
L'[audio de scène](./audio-de-scene.md) précise comment le même son serait
visible pendant l'édition d'une story fille.

## Calage de l'entrée d'une story

L'auteur trace l'intro et l'outro avec le geste de timeline existant.
Dans la vue graphe, la timeline globale de la scène pourrait rester visible.
L'auteur sélectionne une entrée de story et choisit un cue du master ou un
marqueur auteur dans cette timeline. Une saisie numérique donnerait un
instant fixe sans exiger la création d'un marqueur. Un lien à un repère
conserverait la référence au repère. Pour un cue de voix localisé, son
instant est résolu selon le placement de la plage et le calage de la langue.

Les temps internes de la story restent relatifs à son instant zéro. Le
Builder doit synchroniser les occurrences de scène avec les décalages
propres à la story en s'appuyant sur le circuit CodPlay existant. Si la
story démarre à 2 s et qu'un KF est à 500 ms dans cette story, ce KF se joue
à 2,5 s dans la scène. Si le départ passe à 3 s, son temps local reste à
500 ms. Le circuit d'insertion relatif est décrit dans la
[spécification événementielle CodPlay](../../../../codplay/specs/event-pipeline-v2-spec.md#insertion-dynamique-deventimes).

À préciser : comment les gestes de la timeline et le choix d'un repère dans
le graphe modifient la même entrée de story, et si l'outro peut également
être liée à un repère de scène ou si elle définit une durée locale.

## Données à concevoir

Une table `scene_event_links` est une proposition pour conserver les
références aux extrémités et la correspondance entre événements. La
représentation des ports, leur mode de déclaration et l'éventuel inventaire
des événements restent ouverts. Le modèle doit tenir compte de l'ajout
ultérieur des [interactions](./interactions.md).

Les straps sont fournis par l'application intégratrice. La scène conserve
leur référence lorsqu'un lien en utilise un, ainsi que ses paramètres
éventuels. Le contrat de fourniture, la possibilité de composer plusieurs
straps et leur ordre restent à définir.

- `toggle` est un exemple de strap. Son comportement exact reste à définir.
- `distribution` parcourt une liste ordonnée d'événements. Chaque occurrence
  produit l'événement suivant, puis la liste recommence au début.

Le graphe peut montrer le strap comme étape intermédiaire. Par exemple, un
clic dans la story 1 passe par un `toggle` avant d'atteindre la story 3.
Cet exemple sert à décrire la représentation future des interactions.
