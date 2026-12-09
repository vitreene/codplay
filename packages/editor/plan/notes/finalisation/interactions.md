# Interactions dans les scènes

Une action utilisateur peut produire un événement qui déclenche une story.
Le premier exemple est un clic sur un bouton qui provoque le montage d'une
story dans son conteneur. La liaison peut inclure un strap fourni par
l'application, par exemple un `toggle`.

Les interactions prolongent le traitement des événements. Leur interface
d'édition vient après les [liaisons temporelles](./liaisons-evenementielles.md).
La conception de ces premières liaisons doit tenir compte des futures sources
d'interaction. La déclaration des événements par les éléments, les types de
ports et l'édition des correspondances entre événement reçu et action restent
à définir.
