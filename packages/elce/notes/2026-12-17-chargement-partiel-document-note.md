# Chargement partiel d'un document long

Question : un document de 1500 pages peut-il ne se charger que partiellement,
à la demande ? Cette note rassemble l'analyse ; aucune décision n'est prise.

## Constat

Après l'enregistrement granulaire, un geste et sa synchronisation coûtent le
nombre d'unités touchées. Trois coûts restent proportionnels au document :

- l'ouverture (`GET /api/projects/:id` lit toutes les lignes et les envoie) ;
- la mémoire du navigateur (le magasin d'unités tient toutes les unités, le
  cache local aussi) ;
- l'assemblage de `view()` (`codec.read` reconstruit le document entier après
  un changement), que le chantier C8 (rendu par unité) doit retirer du chemin
  des composants.

## Ce que le modèle permet

Les unités ont un poids très inégal. Le squelette est léger : `document`,
`catalog`, `scenario:*`, `chapter:*`, `page:*` (nom, type, liste d'identifiants
de BDC). Le volume est dans `bdc:*` (contenu) et `media:*`. Un chargement
partiel naturel tient le squelette et charge les BDC d'une page quand elle est
affichée.

Le serveur sait déjà lire par clés (`GET …/units?keys=`) ; il manque la lecture
par type (`keysOfKind`) pour ouvrir sur le squelette seul.

Un point rend le chargement paresseux sûr : un seul éditeur détient le droit
d'écriture. Une unité chargée tard a la valeur que cet éditeur a lui-même
écrite, sans risque d'être périmée. Les fenêtres en lecture seule n'appliquent
que les clés qu'elles ont déjà chargées ; les autres seront lues fraîches à leur
premier besoin.

## Ce qu'il faut avant

1. **Distinguer « absent » de « non chargé »** dans le magasin d'unités, et
   charger avant un geste les unités qu'il lit (les règles lisent de façon
   synchrone ; le serveur a déjà son lecteur paresseux).
2. **Plus de consommateur du document entier** dans le chemin d'édition : le
   sommaire, la sélection et les composants lisent des unités (C8).
3. **Les données agrégées** : la règle `summary-profile` assemble le document
   entier, `assertDocumentInvariants` aussi. Soit elles deviennent des index
   tenus par unité, soit elles s'évaluent côté serveur, qui voit tout.
4. **Cache local partiel** : l'image doit dire quelles unités elle contient.
5. **Preview et exports** : ils lisent tout ; côté serveur (le plus simple), ou
   par chargement complet à la demande.

## Position

Réalisable, mais c'est un chantier propre, après C8 : il dépend du rendu par
unité et des règles d'agrégat. L'enregistrement granulaire en cours ne ferme pas
cette porte : patch, lecture par clés et application par clés côté lecteur
suivent déjà ce modèle.
