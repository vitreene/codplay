# Préconstruction d'un projet depuis un scénario

Le [pont Elcé–Editor](./integration-elce-editor.md#au-niveau-du-projet)
pourrait servir d'appui à une aide à la création. À partir d'un document
qui décrit la structure d'un scénario, Elcé préparerait un projet éditable
avec ses chapitres, ses pages et les scènes Editor associées. Les textes
et médias disponibles pourraient être proposés aux emplacements prévus
par le document.

Par exemple, une section « Accueil » du scénario pourrait donner un chapitre
Elcé contenant une page associée à une scène Editor « Introduction ». Les
éléments « titre » et « voix d'accueil » pourraient reprendre les ressources
identifiées dans le document. L'auteur complète ensuite la scène et poursuit
l'édition dans les deux applications.

## Points d'appui dans Elcé

Le document Elcé possède déjà des chapitres, des pages, des ressources et un
ordre de lecture. La reprise ponctuelle de « Nutrition & Santé » depuis Rise
montre qu'un document source peut être transposé en projet éditable, validé
puis créé via l'API Elcé avec ses médias. Ce précédent concerne une
transposition précise et sert de référence pour le chemin de création.
[Modèle de document Elcé](../../../../elce/specs/document-model-spec.md#modèle),
[reprise Nutrition & Santé](../../../../elce/specs/nutrition-sante-rise-recovery-spec.md),
[API des projets Elcé](../../../../elce/specs/project-api-spec.md#requêtes-et-réponses).

Le format du document de scénario, le niveau de détail attendu et le partage
entre les éléments créés et ceux que l'auteur complétera restent à définir.
La [note de pilotage par MCP](./pilotage-mcp.md) décrit le même parcours du
point de vue d'un agent qui utilise les opérations des deux applications.
