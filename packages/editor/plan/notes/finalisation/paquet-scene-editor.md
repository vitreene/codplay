# Classe de pont pour empaqueter les scènes Editor

Le [pont Elcé–Editor](./integration-elce-editor.md) doit permettre à Elcé
d'intégrer une scène produite dans Editor avec les capacités partagées
du projet. Une classe de pont est envisagée pour assembler la scène et
ses raccords avec le projet, puis les confier au circuit de diffusion
existant. Elcé fournit le contexte de projet et coordonne ses mises à jour.

Le même raccord peut servir à une scène créée hors d'Elcé et d'Editor.
La note sur les scènes et stories réutilisables décrit les informations
à fournir pour qu'Elcé puisse charger et piloter une scène externe et
pour qu'Editor puisse insérer une story paramétrable.
[Scènes et stories réutilisables](./scenes-et-stories-reutilisables.md).

| Capacité | Question à traiter |
|---|---|
| Variables | Quelles variables le projet expose à la scène, comment Editor les référence et à quel moment leur valeur est injectée. |
| Événements | Quels événements la scène accepte du scénario Sighty, quels événements elle lui renvoie et quelles données accompagnent chaque échange. |
| Présentation | Quelles classes CSS, quels thèmes et quels rôles de couleurs sont partagés. Comment résoudre leur portée et fournir les ressources de style à la scène. |
| Diffusion | Quelles données entrent dans le paquet de scène et lesquelles sont fournies par le projet à la lecture. Définir comment une mise à jour du contexte partagé est répercutée dans Editor et dans la diffusion. |

Par exemple, une scène peut recevoir une variable du projet pour afficher
un prénom, utiliser la couleur d'accent du thème Elcé, puis signaler sa fin
à Sighty. Les déclarations d'entrée et de sortie de cette scène restent à
concevoir.

## Points d'appui dans le dépôt

- L'export Elcé s'appuie déjà sur un scénario Sighty qui référence des
  paquets CodPlay par scène. Le paquet conserve la scène compilée, ses
  fonctions, sa CSS et ses médias.
  [Export Elcé vers Sighty](../../../../elce/specs/sighty-export-spec.md),
  [paquet de scène CodPlay](../../../../codplay/specs/scene-package-export-v1-spec.md).
- Sighty transmet déjà les événements publics des scènes actives au
  scénario. Les événements d'entrée de vue et l'envoi explicite depuis
  une action Sighty sont des points d'appui dans l'autre sens.
  [API Sighty](../../../../sighty/specs/authoring-library-spec.md).
- Elcé résout déjà l'apparence du projet et des pages, avec des palettes
  et des rôles sémantiques de couleur. Le pont doit étudier comment une
  scène Editor référence puis reçoit cette apparence.
  [Apparence Elcé](../../../../elce/specs/appearance-spec.md).
