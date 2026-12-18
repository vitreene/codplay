# Learning — export SCORM

Cette spécification décrit l’export SCORM de Learning. Quiz Hunt possède un
exporteur monoSCO dédié décrit dans la
[spécification de son mod](./quiz-hunt-mod-spec.md#export-scorm).

## Rôle

L’action « Exporter en SCORM » est distincte de l’export Sighty simple. Elle
construit d’abord le paquet Sighty existant, puis le transmet avec les options
SCORM à `POST /api/exports/scorm`. La génération ne persiste rien dans le
projet. En monoSCO, le téléchargement contient l’archive des packages par
chapitre à extraire avant leur import dans le LMS.

Chaque SCO de chapitre utilise le nom auteur du chapitre dans le titre de son
item de manifeste et dans le titre de l’onglet de son lanceur. L’identifiant
technique du chapitre continue de déterminer le nom du lanceur et les
identifiants stables du manifeste ; changer le libellé ne change donc pas
l’identité LMS du chapitre.

Le nom du document Elcé est transmis au packageur via `--title`. Il devient le
titre de l’organisation dans `imsmanifest.xml`, que la LMS présente comme nom
du package importé, ainsi que le préfixe du titre d’onglet du lanceur. Le titre
de chaque item de chapitre conserve son nom auteur. Le runner reçoit ce titre
depuis le champ `documentName` validé par
[`ScormExportApiController`](../src/server/export/scorm-export-api-controller.ts)
et le transmet à la CLI dans
[`scorm-package-runner.ts`](../src/server/export/scorm-package-runner.ts).

Le package SCORM conserve la feuille layout et les assets de fontes du package
Sighty. La pile typographique de base du layout est portée par le CSS partagé
du lecteur ; l’export ne dépend pas du CSS global de l’application auteur. Les
familles choisies dans l’apparence du document restent fournies par les assets
de fontes locaux du package Sighty, comme décrit dans la
[spécification preview](./player-preview-spec.md#sources-de-style-du-scenario).

## Nom du téléchargement

L’API construit le nom de base à partir du nom du document, de l’édition,
de l’option monoSCO et de la date UTC :

```text
[nom]-scorm[-monosco]-[YYYY-MM-DD]([version]).zip
```

Par exemple, `Demo-5-comparaison-Elce-scorm-2026-10-22(2004v4).zip` ou
`Demo-5-comparaison-Elce-scorm-monosco-2026-10-22(1.2).zip`. Le nom de
document est normalisé en ASCII, sans accents, avec les séparateurs regroupés
en tirets. La version SCORM reste entre parenthèses après la date ; le nom de
base n’invente pas de numéro de révision. Si un fichier identique existe déjà
dans la destination de téléchargement, le navigateur ajoute son suffixe de
collision, comme `(1)` ou `(2)`.

`Content-Disposition` et `X-Elce-Scorm-Filename` portent le même nom. Le client
utilise `X-Elce-Scorm-Filename` pour le lien de téléchargement ; l’API expose
ces en-têtes aux origines locales de l’éditeur.

## Tests de référence

- [`scorm-archive-filename.test.ts`](../src/server/export/scorm-archive-filename.test.ts)
  vérifie la normalisation, l’édition, le suffixe monoSCO et la date.
- [`scorm-export-api-controller.test.ts`](../src/server/export/scorm-export-api-controller.test.ts)
  vérifie les en-têtes HTTP et l’absence de persistance.
- [`learning-scorm-export-client.test.ts`](../src/mods/learning/persistence/learning-scorm-export-client.test.ts)
  vérifie le nom transmis à l’API et repris par le client.
- [`project-application.test.tsx`](../src/app/remix/project-application.test.tsx)
  vérifie que le nom fourni par l’API est celui remis au téléchargement.
- [`scorm-package-runner.test.ts`](../src/server/export/scorm-package-runner.test.ts)
  génère un vrai package SCORM et vérifie le titre du document au niveau de
  l’organisation, le nom auteur du chapitre dans le manifeste et le lanceur,
  ainsi que le chemin technique fondé sur son identifiant. Il vérifie aussi
  que le lanceur transmet au runtime la table des identifiants SCORM des
  chapitres.
- [`learning-scenario-exporter.test.ts`](../src/mods/learning/persistence/server/learning-scenario-exporter.test.ts)
  enchaîne l’export Sighty Learning réel avec le packageur SCORM et ouvre le
  ZIP résultant pour vérifier les chapitres et leurs lanceurs. Le package
  monoSCO Quiz Hunt réel est vérifié dans
  [`quiz-hunt-scorm-package.test.ts`](../src/mods/quiz-hunt/scorm/quiz-hunt-scorm-package.test.ts).
- [`sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts)
  vérifie l’exposition CORS de l’en-tête de nom de fichier.
