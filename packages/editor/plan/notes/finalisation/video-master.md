# Vidéo illustrative et vidéo master

Une vidéo est un item visible dont le son lui reste lié : ce son ne se
monte pas comme un son de scène libre (élagage, plages, pistes).

Une vidéo illustrative est un item dans la story où elle est placée.
Sa lecture suit la présence de l'item, avec un démarrage à l'intro et
un arrêt à l'outro dans le circuit Editor existant.
[Chantier des médias Editor](../../2026-12-01-chutier-medias-plan.md).

## Premier flux pour une vidéo master

Dans le cas type, la vidéo porte l'essentiel de la narration. Le layout
de scène porte la vidéo, image et bande-son. Les stories filles portent
les incrustations, le plus souvent des textes, qui apparaissent par-dessus
la vidéo aux moments choisis.

Un premier état peut se limiter à cette composition. La vidéo donne le
repère temporel de la narration. Pour une incrustation à un instant donné,
l'auteur édite la story fille qui la porte. La façon de conserver la vidéo
du layout visible pendant cette édition et de régler le calage reste à
préciser.

Une piste vidéo permet aussi de porter l'affichage des
[sous-titres](./sous-titres.md), préparés à partir de la voix.

CodPlay dispose déjà du mode `media.sync: 'master'`, où le média conduit
l'horloge de la scène. La fin d'un master vidéo figure déjà parmi les
sources envisagées pour les [liaisons événementielles](./liaisons-evenementielles.md).
Le raccord de ce mode au document et à l'interface d'Editor reste à
définir.
[Synchronisation des médias CodPlay](../../../../codplay/specs/media-sync-v2-spec.md).
