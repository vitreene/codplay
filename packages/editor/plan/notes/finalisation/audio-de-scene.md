# Audio de scène et piste master

## Son partagé avec les stories filles

L'utilisateur envisage de regrouper les sons master sur la story `scene-layout`
et de confier à celle-ci la distribution de leurs événements vers les stories
filles. Ces stories filles ne porteraient alors pas elles-mêmes les médias
sonores.

Pendant l'édition d'une story fille, le même son devrait être accessible
dans la timeline pour permettre le réglage de ses déclencheurs. Cette demande
implique de distinguer l'emplacement documentaire du son de sa présentation
dans le contexte d'édition d'une story fille. La forme de cette présentation
(référence, projection ou autre) et le lieu où sont enregistrés les réglages de
déclenchement restent à définir.

Cette piste reste à rapprocher du modèle actuel : un son est un item média,
ses cues sont dans son `Content`, et `masterItemId` est une référence
provisoire unique. La forme multi-son et la distribution vers les stories
filles ne sont pas encore décrites par le modèle.

## Faisabilité du son master visible en éditant une story fille

La séparation entre propriété documentaire et présentation dans l'interface
est réalisable sans dupliquer le média : l'item sonore et son `Content`
resteraient dans `scene-layout`, tandis que l'éditeur de la story fille
afficherait une référence à cette source pour régler les liaisons de ses cues.
Dans cette approche, cette projection ne serait pas un item supplémentaire de
la story fille.

Le sequence-editor fournit déjà une partie du support : son calcul de cues
parcourt les `Content` de toute la scène, et la ligne de cues les affiche dans
la timeline. Mais elle n'est pas interactive et son rendu ne conserve pas
l'identité du `Content` propriétaire. La waveform, elle, est lue uniquement
depuis l'unique `masterItemId`. Voir [`machine.ts`](../../../src/sequence-editor/machine.ts),
[`cue-row.ts`](../../../src/sequence-editor/render/cue-row.ts) et
[`waveform-row.ts`](../../../src/sequence-editor/render/waveform-row.ts).
Le rendu place actuellement `Cue.timeMs` directement sur l'axe commun ; si
plusieurs sons ont des débuts distincts, leur alignement avec le temps de scène
reste à préciser.

La faisabilité est donc bonne au niveau du principe, mais le circuit existant
ne suffit pas tel quel. Il faudrait préserver l'identité de la source dans les
cues affichées, rendre les déclencheurs sélectionnables depuis le contexte de
la story fille et faire évoluer le rendu de waveform pour plusieurs sons
master. La référence provisoire `masterItemId` unique doit alors être
remplacée ou étendue.

Pour un son seul, la timeline est la surface d'édition. Elle permet de
régler les déclencheurs depuis la story fille tout en gardant le son sur
`scene-layout`. La [vidéo master](./video-master.md) suit un flux d'édition
distinct, avec la vidéo dans le layout et les incrustations dans les
stories filles.

CodPlay lit les sources audio et vidéo avec le même composant `media`,
porté par une balise `<video>`. Editor s'appuie sur le pilotage de la
scène CodPlay pour les commandes de lecture et les contrôles du son.
La timeline sert à préparer le placement et les déclencheurs.
[Modèle média d'Editor](../../../specs/editor-document-model-spec.md),
[synchronisation des médias CodPlay](../../../../codplay/specs/media-sync-v2-spec.md).

## Pistes et règle de lecture

Les plages des sons master sont disponibles sur l'ensemble de la scène,
tandis que chaque story occupe un segment. Cette version prévoit au maximum
deux pistes audio de scène, dont une piste master avec choix de la langue.
Les deux pistes peuvent se superposer. Pour la langue sélectionnée, les
portions audibles des sons master sont disjointes sur l'axe de la scène.
Les sons peuvent se chevaucher visuellement dans la timeline, y compris sur
la piste master.

### Pistes et plages dans le schéma de scène

La liste des pistes appartient à la scène. Le maximum de deux est une règle de
validation de cette version. Le modèle permet de changer ce maximum
ultérieurement en conservant la même structure de données.

Chaque plage identifie sa piste, son placement dans le temps de scène et
le segment audible de sa source.
L'élagage modifie les bornes du segment audible dans le document et conserve
le fichier source. La vérification du chevauchement sur le master utilise les
segments audibles projetés sur le temps de scène.
Le modèle doit représenter les effets de volume et les références aux
événements d'activation et de désactivation. Leur rattachement exact à une
piste ou à une plage reste à définir.

Une forme relationnelle à examiner sépare les pistes de scène, qui portent
leur identité et le rôle master, des plages audio, qui référencent leur piste
et leur source. Le modèle existant relie déjà un item média à son `Content`.
Les cues et la langue de l'enregistrement sont des données de ce `Content`.
La piste master doit permettre de choisir les sources correspondant à la
langue sélectionnée.

Le document actuel désigne un master unique par `masterItemId`. Dans le modèle
envisagé, une piste master peut porter plusieurs sons dont les portions
audibles se succèdent.

Voir le [modèle des variantes de contenu](./localisation-contenus.md) pour la
sélection de la voix et les [repères par variante](./recalage-reperes-voix.md)
pour le calage des cues.

La [préparation d'une voix](./preparation-voix.md) alimente les pistes audio
de la scène. Les pistes de visèmes et d'expressions relèvent du
[pilotage de l'avatar](./pilotage-avatar.md), prévu après l'audio.
