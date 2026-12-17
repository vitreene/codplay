# Contrôle d'architecture du dépôt

## Objet

Rendre les exigences de construction vérifiables automatiquement, dans tout
le dépôt. Une exigence vérifiable n'est plus confiée à la vigilance de
celui qui code : un contrôle échoue quand elle n'est pas tenue, quel que soit
l'auteur du code.

L'outil est commun au dépôt ; chaque paquet y déclare ses règles. Sur la
branche `elce`, seul Elcé est configuré. Les autres paquets le sont sur leur
propre branche.

## Trois pièces

1. **Les contrôles** : un outil commun, à la racine, qui analyse le code avec
   le compilateur TypeScript. C'est la garantie.
2. **Le déclenchement automatique** : un hook Claude Code (commande lancée par
   l'outil après chaque écriture de fichier, réglée dans
   `.claude/settings.json`) exécute les contrôles du paquet touché et renvoie
   les échecs immédiatement.
3. **Un skill**, facultatif : la méthode pour écrire du code conforme du
   premier coup (schéma façade, classe propriétaire, `Store`, composant de
   rendu). Il est ajouté seulement si les échecs restent fréquents.

## Outil commun

- Emplacement : `scripts/architecture/`, à la racine du dépôt. Il généralise
  `packages/elce/scripts/check-mod-boundaries.mjs`, qui en devient la règle
  de frontières.
- Commande : `npm run check:architecture` à la racine, pour tous les paquets ;
  `--package <nom>` pour un paquet, `--file <chemin>` pour les fichiers d'un
  paquet (emploi du hook).
- Chaque paquet déclare ses règles dans `architecture.config.mjs` : règles
  activées, frontières entre ses parties, dossiers de composants, classes
  qu'un composant peut créer.
- Aucune dépendance nouvelle : l'outil emploie le TypeScript du dépôt.
- Chaque règle a ses tests : des exemples conformes et non conformes, y
  compris les cas limites qui ne doivent pas échouer.

## Règles

| Règle | Échoue quand |
| --- | --- |
| `frontieres` | un fichier importe une partie que la configuration du paquet lui interdit (par exemple un module du noyau qui importe un mod). |
| `composant-rendu` | un composant importe autre chose qu'une façade, un type de lecture ou un composant, ou crée par `new` une classe hors de la liste permise (`Store`, `Emitter`). |
| `composant-sans-let` | un composant déclare une variable modifiable (`let`) : son état passe par un `Store`, dont le type est déclaré à part. |
| `etat-hors-fermeture` | une variable `let` est capturée par une fonction imbriquée qui survit à l'appel : retournée, placée dans l'objet retourné, ou enregistrée comme écouteur ou minuterie. |
| `jsdoc` | une classe, une méthode, un champ de classe ou une fonction exportée n'a pas de commentaire JSDoc. |
| `taille` | jamais : un fichier de plus de 400 lignes est signalé dans le rapport, comme fichier à examiner. |

Précisions de chaque règle :

- `composant-rendu` : un composant est un fichier `.tsx`. Ce qu'il peut
  importer à l'exécution est une liste de motifs de la configuration du paquet.
  Les imports de types et ceux des bibliothèques extérieures ne sont pas
  contrôlés. `new` d'une classe du paquet est refusé, sauf celles de la liste
  (`Store`, `Emitter`).
- `composant-sans-let` : tout `let`, sauf l'en-tête d'une boucle.
- `etat-hors-fermeture` : une variable `let` réaffectée et lue ou écrite par
  une fonction imbriquée. Ne sont pas relevés : une variable jamais
  réaffectée, une fonction qui redéclare le même nom, un rappel passé
  directement à une méthode d'itération synchrone (`map`, `filter`,
  `forEach`…) ou l'exécuteur de `new Promise(…)`.
- `jsdoc` : classes, tous leurs membres (constructeur, méthodes, accesseurs,
  champs, privés compris) et fonctions exportées. Un commentaire vide ne
  compte pas.

Les exigences garanties par le typage (une commande sans traitement ne
compile pas) restent dans le typecheck. Les critères de coût (traitements par
geste) restent dans les tests de comptage de chaque paquet.

## Application

Elcé active toutes les règles. Pour les autres paquets, les règles pressenties
sont : toutes pour Editor ; toutes sauf les deux règles de composant pour
`codplay`, `sighty`, `sighty-scorm` et `authoring/*` ; `frontieres` et `taille`
pour les démos ; aucune pour `codplay-v1`, référence de documentation.

## Écarts existants

Au premier passage, les contrôles relèvent les écarts du code actuel. Ils
sont enregistrés par paquet dans `architecture.baseline.json` : règle,
fichier et nombre d'écarts. Ce fichier ne peut que diminuer :

- un écart absent de la référence fait échouer le contrôle ;
- un fichier réécrit ou modifié par un plan sort de la référence dans la
  même étape ;
- la référence n'est jamais augmentée pour faire passer un contrôle ;
- une baisse est signalée sans faire échouer le contrôle ; elle est enregistrée
  par `--shrink-baseline`, qui n'ajoute jamais d'écart ;
- la référence compte les écarts par fichier et par règle : un écart corrigé
  et un autre introduit dans le même fichier se compensent.

## Étapes

### 1. Outil et règles

L'outil commun, les six règles et leurs tests. La règle `frontieres` reprend
le comportement actuel du contrôle d'Elcé, qui est retiré du paquet.

### 2. Configuration et références

Le `architecture.config.mjs` d'Elcé, puis le premier passage et sa
référence. Le rapport du premier passage donne, par règle, le nombre
d'écarts.

### 3. Hook

Le hook Claude Code : après une écriture dans `packages/`, contrôle des
fichiers écrits ; les échecs sont renvoyés tels quels.

### 4. Plans en cours

Les plans d'Elcé emploient ces contrôles comme critères d'acceptation de
chaque étape, en plus de leurs tests propres :

- [réalignement du domaine d'Elcé](../../packages/elce/plan/2026-12-16-elce-realignement-domaine-plan.md) ;
- [enregistrement granulaire d'Elcé](../../packages/elce/plan/2026-12-16-elce-enregistrement-granulaire-plan.md) ;
- [feuille de route de la refonte](../../packages/elce/plan/2026-12-16-elce-refonte-feuille-de-route-plan.md).

## Vérification

- Les tests des règles.
- Le contrôle passe sur Elcé avec la référence de l'étape 2.
- Un écart introduit volontairement dans un fichier d'Elcé est signalé par le
  hook à l'écriture.
