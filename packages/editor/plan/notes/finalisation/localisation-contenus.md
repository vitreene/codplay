# Variantes de contenu par langue

Le choix d'une langue peut changer le texte, la voix et, selon les besoins,
les images et les vidéos. Une table commune `content_variants` est à étudier.
Elle associerait un identifiant de contenu stable et une langue de sélection
à une entrée de `contents`. Cette entrée porterait le texte ou la référence
au média, ainsi que les cues propres à l'enregistrement quand il en a. Chaque
langue est un enregistrement distinct : un média avec sa propre analyse, langue
détectée comprise ([préparation des voix](./preparation-voix.md)). Un item
ou une plage audio garderait la même référence de contenu d'une langue à
l'autre. Le choix du contenu en l'absence de variante reste à définir.

Décisions (utilisateur, 9 déc.) : options en configuration ; par défaut, un
projet est distribué multilingue en un seul paquet et l'utilisateur final choisit
la langue à l'ouverture du document. Langue par défaut fixée dans la
configuration du document (`fr` par défaut), qui sert de repli. Au changement de
langue, le master de la langue donne la durée de la scène.

Forme de distribution : approche souple par réglages, le choix dépend du projet.
Le cas le plus complexe, un paquet unique, doit rester possible : une track
CodPlay par langue, exclusives entre elles, porte ce qui dépend du master de la
langue ; les événements non liés à un master sont sur des tracks communes.

Édition : une langue d'édition (préférence d'affichage, hors document et hors
historique) montre le master et les contenus de cette langue ; déplacer un
marqueur calé change son calage pour cette langue seulement.

Cas avancé, à étudier : document multilingue, par exemple une leçon d'anglais où
des parties restent « natives » et d'autres suivent le choix de langue. Une
partie native a un contenu indépendant de la langue, mais son placement dans le
temps peut dépendre des parties traduites qui la précèdent. Le recalage passe
par les événements nommés, distincts de l'ancrage temporel : chaque track de
langue émet l'événement à son propre instant, et la partie native s'y raccroche ;
recaler revient à déplacer l'occurrence de l'événement dans la langue concernée.
La répartition des tracks est à concevoir sur ce cas.

Le modèle distingue le réglage général de langue et l'intention de conserver un
item dans une langue précise, par exemple dans un document multilingue : un tel
item ne suit pas le changement de langue.

## Références documentaires

- [BCP 47](https://www.rfc-editor.org/info/rfc5646/) et
  [RFC 4647, lookup](https://www.rfc-editor.org/rfc/rfc4647.html#section-3.4)
  décrivent les identifiants de langue et la recherche d'une variante.
  Le comportement en l'absence de correspondance relève de l'application.
- La [note W3C sur les manifestes localisables](https://www.w3.org/TR/localizable-manifests/)
  décrit les variantes de texte par langue dans un document commun.
  La [Presentation API IIIF](https://iiif.io/api/presentation/3.0/) illustre
  une présentation à laquelle sont associées des ressources de texte, d'image,
  d'audio et de vidéo. Le [cas des annotations multilingues](https://iiif.io/api/cookbook/recipe/0346-multilingual-annotation-body/)
  montre un choix de variantes pour une même annotation.

Voir aussi les [échanges de textes](./echange-textes.md) et les [repères de voix](./recalage-reperes-voix.md).
