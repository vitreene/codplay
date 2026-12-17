# Scripts du package Elcé

Ce dossier contient les commandes qui démarrent Elcé en développement,
préparent ses fichiers générés, vérifient les dépendances entre ses modules et
fabriquent des paquets SCORM. Le code des fonctionnalités de l’application reste
dans `src/` ; ces scripts servent à travailler sur le package ou à produire ses
livrables.

Lancer les commandes depuis `packages/elce` :

```sh
cd packages/elce
npm run dev
```

`npm run dev` démarre l’éditeur sur `http://localhost:5175` et l’API locale sur
le port `5181`. Pour démarrer seulement l’API, utiliser `npm run dev:api`.
`npm run dev:network` active en plus le lien de prévisualisation sur le réseau
local ; l’éditeur auteur reste local à la machine.

## Commandes utiles

| Commande | Usage |
| --- | --- |
| `npm run check:architecture` | Contrôle d’architecture du dépôt (`scripts/architecture/`) appliqué à Elcé : frontières entre le noyau, les ressources et les mods, composants limités au rendu, état hors des fermetures, commentaires JSDoc. Échoue si un fichier dépasse le nombre d’écarts de `architecture.baseline.json`. |
| `npm test` | Lance les tests du package, y compris les tests des scripts. |
| `npm run generate:appearance` | Régénère les couleurs utilisées par le sélecteur d’apparence à partir des feuilles CSS des palettes. |
| `npm run package-scorm -- /chemin/formation.sighty.zip` | Ajoute le lecteur SCORM à un paquet Sighty existant. Les résultats sont placés à côté du fichier source dans `-=scorm_packages=-`. |
| `node scripts/package-quiz-hunt-scorm.mjs /chemin/jeu.sighty.zip /chemin/jeu.zip` | Produit l’archive SCORM monoSCO de Quiz Hunt à l’emplacement indiqué. |

La génération d’apparence est aussi lancée automatiquement avant `dev`, `build`,
`test`, `typecheck`, `preview` et `package-scorm`. Le fichier
`src/config/appearance/appearance-palette-colors.generated.ts` est donc une
sortie générée : pour changer une couleur, modifier la palette CSS puis lancer
`npm run generate:appearance`.

## Où est défini le contrôle d’architecture ?

L’outil est commun au dépôt : `../../scripts/architecture/`. Elcé n’y déclare
que sa configuration, `architecture.config.mjs` (quels dossiers sont le noyau,
les ressources et les mods, quels modules un composant peut importer), et sa
référence des écarts connus, `architecture.baseline.json`. Cette référence ne
peut que diminuer : un fichier qui dépasse son nombre d’écarts fait échouer
`npm run check:architecture`. Les tests des règles sont lancés à la racine par
`npm run test:architecture`.

`scorm-manifest-identities.mjs` est un utilitaire appelé par les deux scripts
SCORM. Il garde les identifiants de manifeste stables entre deux exports ; il
n’a pas besoin d’être lancé directement.
