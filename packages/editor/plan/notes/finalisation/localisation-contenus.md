# Variantes de contenu par langue

Le choix d'une langue peut changer le texte, la voix et, selon les besoins,
les images et les vidéos. Une table commune `content_variants` est à étudier.
Elle associerait un identifiant de contenu stable et une langue de sélection
à une entrée de `contents`. Cette entrée porterait le texte ou la référence
au média, ainsi que les cues propres à l'enregistrement quand il en a. Un item
ou une plage audio garderait la même référence de contenu d'une langue à
l'autre. Le choix du contenu en l'absence de variante reste à définir.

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
