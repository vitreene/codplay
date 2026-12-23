# Elcé — bilan des diagnostics (B1)

**Statut : validé.** Tableau unique des constats des six sources de la
[feuille de route](../plan/2026-12-16-elce-refonte-feuille-de-route-plan.md#b1-bilan),
chacun avec sa destination. La colonne « État » est vérifiée sur le code du
17 décembre 2026 ; un constat corrigé depuis son diagnostic est clos.

Destinations :

- **Cn** : plan détaillé du chantier Cn (tableau de B4) ;
- **Avant** : correction ponctuelle à faire avant la refonte ;
- **Clos** : corrigé, ou la partie concernée est réécrite sans reprise du constat ;
- **Après** : hors refonte.

Sources : diagnostic d'architecture (**A**), diagnostic du 25 novembre (**N**),
rapport du contrôle d'architecture (**R**), audit des frontières métier et
interface (**F**), audit d'organisation des mods (**M**), plan des machines
explicites (**X**).

## Domaine et commandes

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| A1 | Document monolithique : valeur unique, listes sans index ni propriétaire par unité | Présent | C2 |
| A2 | Opérations en fonctions libres qui reconstruisent le document (28 `new LearningDocument`, 15 `withData`) | Présent | C3 |
| A3 | Routage des commandes par essais successifs (`?? … ??`) | Présent | C3 |
| A4 | Deux passes sur le document entier par commande (94 % des 8,2 ms mesurés) | Présent | C3 |
| A5 | Règles partagées entre ressource et mod ; Avatar, Liste et Sommaire sans codec propre | Présent | C3 |
| A6 | `domain/commands/` dépend de `mods/learning` ; `core/preview/popup-preview-window.tsx` importe un type d'un mod (seul écart `frontieres` de R) | Présent | C7 (preview), C11 (`domain/commands/`) |
| A7 | Contrôleur : `createControllerMachine`, 11 paramètres de type, fonctions de travail en fermeture | Présent | C2 |
| N-E1 | Identifiants interpolés sans échappement dans le HTML généré ; le lecteur de document accepte tout texte comme `id` | Corrigé : la forme des identifiants est contrôlée à la lecture du document (`UNIT_ID_PATTERN`) | Clos |
| N-E4 | Deux conventions de codec de document (12 lignes contre 207) | Présent | C6, C10 |

## Cycles de vie, états et contrôleur

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| A8 | Verrou, synchronisation, session de projet et enregistrement local : états en booléens, promesses et minuteries autour du contrôleur | Présent (R : 111 écarts `etat-hors-fermeture`) | C5 (enregistrement local), C6 (synchronisation), C9 (verrou, session) |
| X1 | Plan des machines explicites (verrou, file de synchronisation, session de preview), non appliqué | Plan `A relire` | Absorbé par C9 ; la preview par C7 |
| A9 | `attachDocumentPersistence` tient son état dans une fermeture | Présent | C5 |
| A10 | Composants racine : états en variables locales (22 dans `LearningProjectApplication`, 15 dans `QuizHuntProjectApplication`) ; copies de valeurs du contrôleur (`appearanceProjectId`, `themeProjectId`, `view`) | Présent (R : 67 écarts `composant-sans-let`) | C8 |

## Interface

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| A11 | Vues qui instancient un service métier ou calculent un contenu (`learning-evaluation-result-editor`, `list-editor`, `remix-card-editor-fields`, `summary-profile-settings`) | Présent (R : 141 écarts `composant-rendu`) | C8 |
| A12 | Rendu de toute l'application à chaque geste ; panneau Scénario par `pages.find` (de l'ordre de 2 millions de comparaisons) ; table des médias reconstruite à chaque instantané | Présent | C8 |
| F1 | Découpage des surfaces auteur (Scénario, zone d'édition, contenus, preview) : « À faire » dans l'audit | Non fait | Absorbé par C8 |
| F2 | Éditeur de Résultat à ramener sur une façade | Présent (même constat que A11) | C8 |
| F3 | Commandes dans `domain/commands/`, façades classées, façade d'actions et sélecteur, port de stockage du contrôleur, passage à Remix | Fait | Clos |
| M1 | Comportements d'éditeur réécrits dans chaque mod : menus, panneaux, focus, animations de suppression, état des exports | Présent | C8 |

## Enregistrement local, synchronisation et serveur

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| A13 | IndexedDB : document complet à chaque changement d'état ; deux documents sérialisés au retour du focus ; `retainedHistoryMediaIds` parcourt les 100 entrées d'historique à chaque instantané | Présent | C4 (historique), C5 (cache) |
| A14 | Synchronisation : document complet après 500 ms de calme | Présent | C6 |
| A15 | Serveur : `saveDocument` supprime puis réinsère toutes les lignes (127 ms) ; diffusion qui relit le document complet (253 ms) | Présent | C6 |
| A16 | Persistance SQLite dupliquée entre Learning (902 lignes) et Quiz Hunt (620) : 16 fonctions de même nom | Présent | C6 |
| N-E3 | SQL des médias dupliqué dans deux mods ; `queryRows` en quatre versions | Présent | C6 |
| M2 | Baux et accès aux fichiers média réécrits dans chaque dépôt SQLite | Présent | C6 |
| M3 | Migrations communes rangées sous Learning | Corrigé : `src/server/sqlite/migrations` | Clos |

## Preview

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| A17 | Document complet transporté par `postMessage` ; lecteur détruit et recréé à chaque instantané ; signature par `JSON.stringify` après recherches linéaires (157 ms à chaud) | Présent | C7 |
| A18 | Protocole de preview recodé dans les deux sessions (532 et 279 lignes), une dizaine de booléens chacune | Présent | C7 |
| A19 | Sighty ne remplace pas une scène en cours de lecture | Fait (scènes modifiables intégrées) | Clos |

## Quiz Hunt, ressources et exports

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| M4 | Quiz Hunt réécrit les actions Question et Carte déjà portées par les façades des ressources (`canRemoveAnswer`, vocabulaire `question.update`) | Présent dans le raccord auteur | C10 |
| M5 | Clients d'export Sighty : préparation du formulaire, lecture des médias et contrôles HTTP répétés | Présent | C11 |
| M6 | Ressources qui importent Learning (`plainTextFromValue`, presets d'ancrage) ; client d'export Quiz Hunt qui rejoint le lecteur Learning ; type SCORM du noyau | Corrigé : aucun import de `resources/` vers un mod ; `ScormVersion` vient de `@codplay/sighty-scorm` | Clos |
| M7 | Règles `.elce-page-bdc-*` possédées par la feuille Learning | Corrigé : absentes de `learning-workspace.css` | Clos |
| M8 | Contrôle des frontières d'import à ajouter aux vérifications | Fait (A2, règle `frontieres`) | Clos |
| M9 | Guide et skill embarqués (`src/mods/docs/`) qui décrivent un seul mod | Corrigé : guide et skill décrivent les deux mods et le routage par document | Clos |

## Tailles, utilitaires et dette de surface

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| A20 | Fichiers au-delà du repère de 400 lignes : 40 aujourd'hui (le diagnostic en comptait 30), dont `summary-profile-settings.tsx` (1329), `quiz-hunt-workspace.tsx` (1047), `quiz-hunt-scenario-builder.ts` (1036) | Présent | Dans le chantier qui touche chaque fichier ; le reste en C11 |
| M10 | Découpage de `quiz-hunt-workspace.tsx` et `quiz-hunt-scenario-builder.ts` selon les responsabilités du jeu | Présent | C10 |
| R1 | Écarts `jsdoc` : 355 dans 70 fichiers | Présent | Chaque chantier documente ce qu'il écrit ; le reste en C11 |
| N-E2 | Terme interdit `shell` : `chart-shell` dans le CSS du graphe, son builder, sa feuille générée et le modèle de thème | Corrigé : plus aucune occurrence dans le code | Clos |
| N-U | Utilitaires répétés : `isRecord` ×15, `errorMessage` ×7, `isStringArray` ×7, `readRecord` ×4 ; échappement HTML sous trois noms (×9, ×3, ×3) | Présent, en hausse | C11 ; l'échappement HTML ne concerne plus les identifiants, seulement les textes d'auteur |
| N-D | Six modules de réexportation sans importeur (`app/controller/document-persistence`, `app/history/document-history`, `app/projects/project-session-coordinator`, `app/sync/project-sync-coordinator`, `infrastructure/indexed-db/document-store`, `infrastructure/project-api/project-api-client`) | Corrigé : les six modules n'existent plus | Clos |
| N-X | Exports sans référence (liste du diagnostic du 25 novembre) | Non revérifié | C11 |
| N-B | Trois bundles au-dessus de la limite d'avertissement de Vite | Présent | Après |
| N-T | Deux conventions de colocalisation des tests (Elcé, CodPlay et Sighty) | Présent | Après |

## Documentation

| Réf | Constat | État | Destination |
| --- | --- | --- | --- |
| N-S | Comptes rendus de validation dans les spécifications : 22 des 31 fichiers | Corrigé : sections de preuves réduites aux références de tests, bandeaux de statut et comptes rendus datés retirés | Clos |
| N-P | Plans « Fini » encore présents (`plan-transposition-remix-3`, `elce-mods-into-elce`, `elce-document-routing`, `remix-latest-upgrade`) et deux rapports de reprise | Corrigé : plans et rapports de reprise retirés, liens réparés, reports transférés dans le plan local-first | Clos |

## Résultat

- **Clos** : F3, A19, M3, M6, M7, M8, N-E1, N-E2, N-D, M9, N-S, N-P.
- **Après la refonte** : N-B, N-T.
- **Reste pour N-E1** : le lecteur de document Quiz Hunt reprend le même
  contrôle d'identifiants dans C10.
- **Par chantier** : C2 (A1, A7) ; C3 (A2 à A5) ; C4 (A13, historique) ;
  C5 (A8, A9, A13) ; C6 (A8, A14 à A16, N-E3, N-E4, M2) ; C7 (A6, A17, A18) ;
  C8 (A10 à A12, F1, F2, M1) ; C9 (A8, X1) ; C10 (M4, M10, N-E4) ;
  C11 (A6, A20, R1, M5, N-U, N-X).
- Les plans en cours qui touchent une partie réécrite sont triés en B2.
