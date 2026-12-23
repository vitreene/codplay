# Plan — échappement du markup Graphe

**Statut : En cours — décision acceptée, correction et acceptation à terminer.**

## Décision acceptée

Le builder du Graphe est responsable de produire du markup sûr. Il conserve les
identifiants source et échappe chaque valeur dynamique au moment de la
sérialisation dans un attribut HTML/SVG ou dans un nœud texte. Le lecteur de
document ne valide pas le format des identifiants pour compenser le markup.
Cette tranche porte sur `ElceStatisticalGraphSceneBuilder` ; le décompte global
du diagnostic E1 n’est pas son périmètre d’acceptation.

## Travail et acceptation

- [x] Échapper dans tous les rendus Graphe les identifiants dynamiques de
  `rootId`, des entrées de légende et des cibles de libellés, y compris les
  sous-builders du tableau et du SVG.
- [ ] Ajouter une régression avec un identifiant contenant guillemets et
  balisage ; vérifier que le markup conserve un seul arbre Graphe sans
  attribut ou élément injecté, en mode SVG et Tableau.
- [ ] Exécuter les tests du builder et des placements Graphe.
- [x] Vérifier le typecheck Elcé.
- [ ] Reporter le contrat et les références d’acceptation dans
  `specs/statistical-graph-spec.md` après les tests.

## Références

- [Spécification Graphe](../specs/statistical-graph-spec.md)
- [Diagnostic Elcé, E1](./2026-11-25-diagnostic-elce.md)
