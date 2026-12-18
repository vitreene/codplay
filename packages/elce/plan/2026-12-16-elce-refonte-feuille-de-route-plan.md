# Elcé — feuille de route de la refonte

## Objet

Ordonner l'enchaînement des travaux de la refonte d'Elcé, en trois phases
successives :

1. mettre à jour les parties dont la refonte dépend ;
2. faire le bilan des diagnostics et le traduire en plans détaillés ;
3. réaliser les refontes.

Une phase commence quand la précédente est terminée et validée. Cette
branche (`elce`) ne traite qu'Elcé. La partie Sighty est réalisée sur la
branche `sighty`.

## Phase A — mise à jour des parties

**État : fermée.**

### A1. Bibliothèques d'Elcé

Étape 0 du [plan de réalignement](2026-12-16-elce-realignement-domaine-plan.md) :
Remix 3.4, puis les mises à jour mineures.

### A2. Contrôle d'architecture

[Plan du contrôle d'architecture](../../../docs/plans/2026-12-16-controle-architecture-depot-plan.md) :
l'outil commun à la racine du dépôt, configuré pour Elcé ; la référence des
écarts d'Elcé ; le hook. Le rapport du premier passage alimente le bilan de
la phase B.

### A3. Sighty

[Scènes modifiables](../../sighty/plan/2026-12-16-sighty-scenes-modifiables-plan.md)
intégrées à `elce` depuis `develop` (`ab265dd4`). Acceptation Elcé en cours.

- Preview, copie de « Nutrition & Santé » vérifiée dans Brave : un changement
  de titre est synchronisé et enregistré, « Suivant » coupe le suivi et le
  retour à la page éditée le réactive. L'image de la page Flux s'agrandit et
  se referme avec Échap. L'édition remonte aussi le layout. Le test de
  conservation du layout et de l'état de lecture se rejoue en acceptation de
  C7, après le raccordement des mutations dans l'[étape 8 du réalignement](2026-12-16-elce-realignement-domaine-plan.md#8-preview-par-lots).
- Zoom après le verrou de transition vérifié dans Brave : un double appui
  rapide laisse une seule vue agrandie, Échap pendant l'ouverture est ignoré,
  Échap après l'ouverture referme et rend l'image d'origine. L'illustration
  d'une Question en Flux (image 1200 × 800) s'agrandit sur toute la fenêtre,
  se referme avec Échap et retrouve sa place et sa visibilité.
- Export SCORM 2004 vérifié dans Brave pour « Nutrition & Santé » et pour
  « Histoire de l’amiante » avec une Liste neuve après le raccord du BDC au
  [contrat d’export compact](../specs/sighty-export-spec.md#contrat).

Acceptation de la phase : Elcé fonctionne sur les nouvelles versions, avec la
version fusionnée de Sighty ; le contrôle d'architecture passe avec sa
référence.

## Phase B — bilan des diagnostics, plans détaillés

**État : fermée.** Les plans détaillés sont validés.

### B1. Bilan

[Tableau](../notes/2026-12-17-bilan-diagnostics-refonte.md), validé. Un tableau unique des constats, chacun avec sa destination : un plan
détaillé, une correction ponctuelle à faire avant la refonte, ou un constat
clos parce que la partie concernée est réécrite. Sources :

- le [diagnostic d'architecture](../notes/2026-12-16-diagnostic-architecture-elce.md) ;
- le [diagnostic du 25 novembre](2026-11-25-diagnostic-elce.md) ;
- le rapport du contrôle d'architecture (A2) ;
- l'[audit des frontières métier et interface](2026-10-06-audit-separation-metier-interface-remix.md) ;
- l'[audit d'organisation du code des mods](../mods/notes/2026-11-09-mods-code-organisation-audit.md) ;
- le [plan des machines explicites](2026-11-09-elce-explicit-state-machines-plan.md).

### B2. Tri des plans en cours

Chaque plan d'Elcé encore ouvert reçoit un sort :

- **terminé avant la refonte**, s'il ne touche aucune partie réécrite ;
- **absorbé**, si la refonte réécrit ce qu'il construit : il est clos et son
  intention passe dans le plan détaillé concerné. Candidats : annuler et
  rétablir, local-first et synchronisation, accès exclusif entre navigateurs,
  machines explicites, consolidation des mods ;
- **suspendu**, s'il touche une partie réécrite sans être absorbé : il
  reprend après la refonte, contre les nouveaux contrats.

### B3. Spécifications

Étape 1 du plan de réalignement : contrat de définition d'unité, transaction
d'unités, lot de changements, règles d'unités, dépendances de scène ; mise à
jour des spécifications du modèle de document et de l'historique.

### B4. Plans détaillés

Un plan détaillé par chantier de refonte, écrit contre les spécifications de
B3. Chacun précise : les fichiers créés, réécrits et supprimés ; les classes,
leurs responsabilités et leurs signatures ; les machines et leurs états ;
les tests de comptage et les écarts de référence qui doivent disparaître ;
la reprise des données existantes. Chantiers, dans l'ordre de la phase C :

| Chantier | Source | État |
| --- | --- | --- |
| C1. Banc de mesure et compteurs | Réalignement, étape 2 | Réalisé |
| C2. Magasin, transaction et lot | Réalignement, étape 3 | Réalisé |
| C3. Commandes par propriétaire et règles d'unités | Réalignement, étape 4 | Réalisé |
| C4. Historique par lots | Réalignement, étape 5 | Réalisé |
| C5. Cache local : image, journal, compaction | Réalignement, étape 6 | Réalisé |
| C6. Synchronisation et serveur | [Enregistrement granulaire](2026-12-16-elce-enregistrement-granulaire-plan.md) | Réalisé |
| C7. Preview par lots | Réalignement, étape 8 | En cours (8a à 8d réalisés ; reste la décision Sighty sur la portée de graphe et l'accès incrémental du menu) |
| C8. Rendu par unité et façades | Réalignement, étape 9 | En cours (région isolée réalisée, panneau Scénario premier consommateur ; le reste des vues, des façades et des états à migrer) |
| C9. Cycles de vie en machines | Réalignement, étape 10 | À faire |
| C10. Quiz Hunt | Réalignement, étape 11 | À faire |
| C11. Frontières et tailles | Réalignement, étape 12 | À faire |

Le plan de réalignement et le plan d'enregistrement granulaire restent le
cadre de ces plans détaillés.

Acceptation de la phase : chaque plan détaillé est validé.

## Reports des phases A et B

Points non appliqués à la fermeture, à traiter pendant la phase C sans en
bloquer les chantiers :

- Test de conservation du layout et de l'état de lecture de Sighty, rejoué en
  acceptation de C7.
- Contrôle des identifiants à la lecture du document Quiz Hunt, avec celui de
  Learning (N-E1), dans C10.
- Écriture de Quiz Hunt par unité (`patchDocument`, `readUnits`), qui retire les
  membres optionnels `temp` et l'indicateur `patchesByUnit`, dans C10.
- Reconstruction du document entier par `DocumentUnitStore.view()` après chaque
  geste, retirée du chemin de rendu par C8.

## Phase C — refontes

Les chantiers C1 à C11 sont réalisés dans l'ordre du tableau de B4. Chacun
laisse l'application fonctionnelle. Il est accepté quand :

- les tests de comptage de son plan donnent les valeurs attendues ;
- les écarts de référence qu'il visait ont disparu, et aucun écart nouveau
  n'apparaît ;
- les tests, le typecheck et le build passent ;
- dans Brave, sur une copie d'un projet réel et sur le document de 1500
  pages : saisie dans une Section, Annuler, Rétablir, déplacement de BDC et
  de pages, preview ouverte en synchronisation automatique.

## Fin de projet

Les branches `elce` et `sighty` sont fusionnées dans `develop`, qui
synchronise l'ensemble. Les paquets non configurés pour le contrôle
d'architecture le sont depuis `develop`.

## Après la refonte

S'appuient sur les contrats de la refonte, et viennent ensuite :

- les ACL ([note](../notes/2026-12-16-acl-roles-note.md)) ;
- les plans suspendus en B2 ;
- l'édition simultanée à plusieurs ;
- le [programme d'affichage dynamique](../mods/plan/2026-11-11-digital-signage-calendar-program-plan.md) ;
- le fonctionnement des BDC entièrement dans la scène. Sauf exception, un BDC
  correspond à une ou plusieurs stories de la page lue, qui est la `SceneDoc`.
  Elcé édite et pilote l'enchaînement des pages par Sighty ; il n'intervient
  dans le fonctionnement d'une scène que pour des cas précis (injection de
  variables notamment). Première action : examen global de tous les BDC sur ce
  point, qui recense chaque intervention d'Elcé à l'exécution et la classe en
  exception justifiée ou en logique à reprendre dans la scène. Interventions
  déjà relevées :
  - [`carousel-runtime-events.ts`](../src/resources/bdcs/carousel/reading/carousel-runtime-events.ts) :
    relaie vers la story les échéances planifiées du Carousel automatique,
    `ended` et `error` des vidéos, et sort du plein écran. Un événement
    planifié s'inscrit dans le journal de la track et déclenche les actions
    des persos, sans repasser par `listen` ni relancer de strap. Piste dans la
    scène : planifier les événements de vue eux-mêmes sur la track
    automatique, désactivée par une navigation manuelle ou une pause, et
    replanifiés par une commande vivante à la reprise ;
  - [`viewport-expansion-keyboard-source.ts`](../src/resources/viewport-expansion/viewport-expansion-keyboard-source.ts) :
    source HTML d'Elcé qui transmet Espace et Entrée au strap d'agrandissement ;
  - à examiner : [`page-media-playback.ts`](../src/core/reading/media-playback/page-media-playback.ts)
    et [`learning-menu-drawer.ts`](../src/mods/learning/reading/learning-menu-drawer.ts),
    qui émettent ou observent aussi des événements de scène.

Editor, d'organisation comparable, fera l'objet d'un diagnostic de même
grille sur sa propre branche.
