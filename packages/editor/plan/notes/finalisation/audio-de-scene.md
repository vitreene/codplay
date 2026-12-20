# Audio de scène et piste master

## Son partagé avec les stories filles

Les sons master sont regroupés sur la story `scene-layout`, qui distribue
leurs événements vers les stories filles. Ces stories filles ne portent pas
elles-mêmes les médias sonores.

Pendant l'édition d'une story fille, le même son devrait être accessible
dans la timeline pour permettre le réglage de ses déclencheurs. Cette demande
implique de distinguer l'emplacement documentaire du son de sa présentation
dans le contexte d'édition d'une story fille. La forme de cette présentation
(référence, projection ou autre) et le lieu où sont enregistrés les réglages de
déclenchement restent à définir.

Le code actuel diffère : un son y est un item média, ses cues sont dans son
`Content`, et `masterItemId` est une référence provisoire unique ; le
[plan du son minimal](../../2026-12-09-son-minimal-plan.md) décide le modèle cible. La forme multi-son et la distribution vers les stories
filles ne sont pas encore décrites par le modèle.

## Faisabilité du son master visible en éditant une story fille

La séparation entre propriété documentaire et présentation dans l'interface
est réalisable sans dupliquer le média : le master et l'analyse de son média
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

## Une cue par mot

Deux définitions coexistent. Le modèle Editor (`Cue { id, timeMs, text }`) stocke
un instant et deux cues par mot, un début et une fin, sans lien entre elles. Le
prototype Eddy (`TextTime`) stocke le mot : un nom à index d'ordre stable, le
texte, un début, une fin, et une position de rattachement (début, milieu ou fin)
portée par l'événement qui s'y accroche.

Comparaison :

- Identité et fenêtre d'un mot : natives dans Eddy. Absentes du modèle Editor, où
  la fin d'un mot ne se déduit pas du début du suivant et où un mot répété est
  ambigu. Sous-titres, reconstruction des visèmes, calage par variante et
  référence `cue.word` d'Elcé reposent sur le mot et sa fenêtre.
- Fournisseurs : Whisper, ElevenLabs et Apple rendent un mot avec ses deux bornes ;
  le modèle Editor oblige à le scinder en perdant le lien.
- Aimantation et référence : le modèle Editor offre un point et un identifiant par
  instant ; avec le modèle Eddy, ils se dérivent du mot (`<cue>:début`,
  `<cue>:fin`), ce qui garde la référence unique de `Keyframe.referenceId`.
- Rendu : la ligne des cues d'Editor trace un trait et un libellé par cue, donc un
  mot paraîtrait deux fois. La grille d'aimantation étiquette déjà tous ses
  points `cue-start`.
- Coût : nul aujourd'hui. Aucun code ne crée de cue, et les documents sont jetables
  jusqu'à la RC.

Décision (utilisateur, 19 déc.) : le modèle Eddy est retenu. Le `Cue` d'Editor est
aligné sur lui, en millisecondes, la position de rattachement restant dans la
référence ; un instant isolé s'écrit début = fin. Détail dans le
[plan du son minimal](../../2026-12-09-son-minimal-plan.md).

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
et leur source. Les cues et la langue de l'enregistrement sont des données de l'analyse du
média.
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
