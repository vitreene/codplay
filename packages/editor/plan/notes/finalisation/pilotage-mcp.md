# Skills de construction pour le pilotage par MCP

Prévoir deux skills d'authoring pour guider un agent qui construit un projet
Elcé et ses scènes Editor.

| Skill | Responsabilité |
|---|---|
| Construction d'un projet Elcé | Créer l'organisation du projet, ses chapitres et ses pages, mettre les ressources à disposition et rattacher les scènes Editor aux pages prévues. |
| Construction d'une scène Editor | Créer la scène, son layout, ses stories et ses items, affecter les ressources, puis régler les placements, les liaisons et la temporalité selon les capacités disponibles. |

Le premier skill à écrire est celui de la construction d'une scène Editor : la démo Anime.js, créée par
l'API Editor, en fournit la pratique (formes d'items, de décors et de contenus, règles de la base locale).

Les skills décrivent les opérations à utiliser, leur ordre et les
vérifications à faire. Les outils MCP rendent ces opérations appelables
et passent par les circuits de création et d'édition des applications.
Les droits d'édition et les contrôles de révision restent gérés par les
applications. Le choix entre pilotage de l'interface et exposition
d'opérations métier par MCP, ainsi que l'inventaire des outils, restent
à définir.

L'[API des projets Elcé](../../../../elce/specs/project-api-spec.md#requêtes-et-réponses)
et l'[API locale des scènes Editor](../../../specs/editor-sqlite-persistence-spec.md#serveur-local-et-api)
sont les premiers points d'appui. Le
[skill CodPlay existant](../../../../../.agents/skills/codplay-usage/SKILL.md)
documente les contrats de composition et de lecture des scènes.

Un premier parcours commun pourrait reprendre le
[document de scénario](./preconstruction-projet-scenario.md). L'agent crée
les chapitres et les pages dans Elcé, prépare les scènes par les opérations
Editor, puis rattache chaque scène à sa page au moyen du
[pont Elcé–Editor](./integration-elce-editor.md). La relecture du projet
et des scènes confirme les rattachements et les ressources disponibles.
