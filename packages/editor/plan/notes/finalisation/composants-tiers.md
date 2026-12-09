# Composants et scènes tiers dans Elcé et Editor

Elcé et Editor doivent pouvoir accueillir des composants tiers. Les deux
usages à étudier sont l'intégration d'un composant dans une scène et le
pilotage d'une scène tierce complète. Ces usages se posent dans les deux
applications.

## Composant intégré à une scène

Un avatar qui parle est un premier cas pour Editor. L'auteur le place dans
la scène et le synchronise avec la voix et les repères de celle-ci. Le
contrat à définir côté auteur doit préciser le profil, les ressources et
les réglages exposés à l'auteur.

Le [pilotage de l'avatar](./pilotage-avatar.md) est une étude distincte
qui part du composant existant dans Elcé et des intégrations Rive et
Three.js du dépôt.

## Scène tierce complète pilotée par l'application

Un jeu Rive est le premier exemple. L'application doit pouvoir lancer une
partie, récupérer son résultat et l'arrêter. Un résultat peut par exemple
contenir un score que la page Elcé ou la scène Editor utilisera pour la suite.
Chaque jeu devra préciser les commandes qu'il accepte et comment il publie
son résultat. Le contrat doit aussi distinguer la fin normale d'une partie,
son interruption et la libération de l'instance.

Le composant Rive existant sait transmettre des entrées à une machine à
états ou piloter un ViewModel. Si le jeu est exposé comme une scène CodPlay
autonome, la façade d'instances et l'observation d'événements publics sont
des points d'appui pour son pilotage. Un `slot` peut servir au montage
interinstances lorsque la scène de jeu doit apparaître dans une autre
scène. Le cycle de vie reste piloté par l'application. Le raccord d'un jeu
Rive réel, en particulier la remontée du résultat et l'arrêt, reste à
étudier.
[Rive V2](../../../../codplay/specs/third-party-rive-spec.md),
[façade publique et instances](../../../../codplay/specs/facade-v2-spec.md),
[montage par slot](../../../../codplay/specs/slot-component-spec.md).

Le dialogue entre Elcé et une scène créée hors application relève de la
convention d'échange des scènes réutilisables.
[Scènes et stories réutilisables](./scenes-et-stories-reutilisables.md).
