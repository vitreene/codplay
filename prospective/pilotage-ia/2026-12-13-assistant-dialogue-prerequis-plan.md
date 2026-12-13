# Prérequis d’Editor pour l’assistant de dialogue — plan provisoire

Statut : **A relire**. Plan provisoire de portée indicative : il ordonne les
prérequis sans valoir décision d’implémentation. Réflexion et décisions de
l’utilisateur : [note assistant de dialogue](../../packages/editor/plan/notes/2026-12-13-assistant-dialogue-note.md).

> **Recadrage (utilisateur, 13 déc.)** : piste retenue = document
> d’intentions (option 2 de la note), co-conçu avec Claude Code + skill pour
> établir les réglages. Les actions 2, 3, 5 et 11 (résultats, groupe par tour,
> préconditions, facade d’intentions) sont à réévaluer : une réplique devient
> une seule transaction ; les actions 4, 7, 8 et 10 deviennent le cœur.

## Objectif

Coder dans Editor tout ce dont l’assistant a besoin avant la formalisation des
requêtes et la mise en place du bot (décision utilisateur, 13 déc.). Le bot se
réduit ensuite au dialogue et à l’application des règles ; la logique reste
dans Editor. Aucune modification de `packages/codplay`.

## Périmètre

| Bloc | Contenu | Dépendance |
|---|---|---|
| A. Agir | Origine des commandes, résultats, préconditions, historique par tour, facade d’intentions | aucune — ce plan |
| B. Lire | Résumé de scène, références stables des contenus | aucune — ce plan |
| D. Modèle appliqué | Objet du document, consignation, rematérialisation, proposition | aucune — ce plan |
| E. Observer | Diagnostics structurels | aucune — ce plan |
| C. Temps et voix | Audio de scène, transcript, cues, lien durable aux repères | étapes 3 et 4 de la [synthèse](../../packages/editor/plan/notes/finalisation/synthese.md) |
| F. Contexte projet | Charte, ressources, dosage entre scènes depuis Elcé | étape 6 ([pont Elcé–Editor](../../packages/editor/plan/notes/finalisation/integration-elce-editor.md)) |

C et F se codent dans leurs chantiers ; ce plan les cite pour l’ordre global.

## Circuit existant et propriétaires

- Écriture unique : [facade de commandes](../../packages/editor/src/app/commands/facade.ts)
  (`runCommand`, `runCommandWithResult`) appelée par le
  [contrôleur](../../packages/editor/src/app/controller/controller-machine.ts) ; vocabulaire
  fermé `Command` ([types](../../packages/editor/src/app/controller/types.ts)).
- Intentions UI : [EditorActionsFacade](../../packages/editor/src/app/facades/editor-actions-facade.ts)
  (`runCommand`, `runTransaction`).
- Historique : [DocumentHistory](../../packages/editor/src/app/history/document-history.ts),
  paires avant/après par transaction ;
  [spec historique](../../packages/editor/specs/editor-history-spec.md).
- Document et persistance : [modèle](../../packages/editor/specs/editor-document-model-spec.md),
  [SQLite](../../packages/editor/specs/editor-sqlite-persistence-spec.md).

## Actions ordonnées

1. **Origine des transactions (A1).** Une transaction porte son origine
   `author | assistant` jusqu’au contrôleur et à l’entrée d’historique.
   Les gestes UI restent `author` sans changement d’appel.
2. **Résultats des intentions (A2).** Les intentions de la facade renvoient
   un résultat : ids créés, refus motivé, scène obtenue ; s’appuie sur
   `runCommandWithResult`.
3. **Historique par tour (A4).** `DocumentHistory` sait ouvrir et fermer un
   groupe : un seul « avant » à l’ouverture, un seul « après » à la fermeture ;
   Undo annule le groupe entier.
4. **Consignation (D, décisions utilisateur).** Marque par item dans le
   document et SQLite. Toute transaction d’origine `author` qui modifie un item
   le consigne ; commande explicite de déconsignation (geste auteur). Une
   transaction `assistant` touchant un item consigné est refusée avec motif.
5. **Préconditions (A3).** Une intention `assistant` déclare ce qu’elle
   suppose (items existants, non consignés, bornes attendues) ; le contrôleur
   vérifie sur le document courant et refuse sinon.
6. **Résumé de scène et références (B).** Fonction pure depuis l’état
   committé : items (id, label, type), bornes résolues
   ([scene-bounds](../../packages/editor/src/scene-bounds/scene-bounds.ts)), stories, zones,
   sélection, consignation, contenus avec référence stable. À vérifier :
   l’id de `Content` suffit-il comme référence partagée avec l’
   [échange de textes](../../packages/editor/plan/notes/finalisation/echange-textes.md).
7. **Modèle appliqué (D).** Objet du document : référence de modèle, entrées
   (médias, termes, repères), dimensions, items produits, surcharges de
   l’auteur. Registre de modèles vide en production ; un modèle de test
   possédé par les tests.
8. **Rematérialisation (D).** Changer une entrée ou une dimension relance le
   modèle en une transaction : items consignés intacts, surcharges conservées,
   conflits signalés (étape 9) plutôt que tranchés.
9. **Diagnostics (E).** Fonction de diagnostic de scène : débordement de
   texte (mesure de [text-auto-size](../../packages/authoring/text-auto-size/),
   capture affine), chevauchements ; résultat structuré réutilisé par 5 et 8.
10. **Proposition (D).** Une transaction `assistant` peut être appliquée en
    attente : acceptée, elle reste ; rejetée, son groupe est annulé. Pas de
    seconde persistance.
11. **Facade d’intentions (A5).** Regroupe 1–10 derrière des intentions de
    haut niveau, distinctes des gestes UI ; même surface pour le futur bot et
    le skill MCP « construction d’une scène Editor ».

## Invariants

- Une seule voie d’écriture : la facade de commandes via le contrôleur.
- Lecture par l’état et le document, jamais par le DOM ni le rendu.
- Unités auteur en cqw ; pas de `getBoundingClientRect` hors cas autorisés.
- Aucune migration de compatibilité avant RC ; scènes de test adaptées par
  l’API Editor.

## Acceptation (indicative)

- Tests par prérequis avec fixtures propres : origine, groupe d’historique
  (Undo/Redo d’un tour), consignation automatique et refus, préconditions
  périmées, rematérialisation préservant surcharges et consignation,
  diagnostics de débordement.
- Navigateur : retouche d’un item produit par le modèle de test → item
  consigné visible ; déconsignation ; Undo/Redo d’un groupe ; rechargement
  conservant modèle appliqué et consignation.
- Typecheck, tests du paquet Editor, build.

## Ouvert

- Inspection visuelle à plusieurs instants sur le vrai player (E13) : forme à
  définir, hors de ce plan.
- Représentation de la marque de consignation dans l’interface.
- Forme des préconditions (liste de faits, empreinte d’état).
