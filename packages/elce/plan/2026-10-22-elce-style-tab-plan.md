# Plan — CSS des documents Elcé

**Périmètre.** Documents Learning en preview et dans les exports Sighty et
SCORM. Les feuilles du document s’arrêtent à la racine du lecteur. L’interface
auteur et la barre technique de preview restent hors de cette portée.

## Presets et feuilles custom par document

**En cours.** Pour les déclarations ordinaires, la priorité monte de
`elce.base` à `elce.defaults`, puis à `elce.admin` et à `elce.author`.

L’auteur choisit au niveau document un thème par défaut dans la liste
restreinte d’Elcé. Réutiliser le sélecteur et les noms du catalogue existant.
Presets et customs sont des sources CSS du même format. Ils suivent les mêmes
étapes de compilation et d’application dans le lecteur. Les feuilles du
preset choisi alimentent `elce.defaults`. L’admin peut affecter un ou plusieurs
fichiers custom à un document. L’activation rend ce décor disponible comme
défaut dans `elce.admin`. L’auteur peut changer le défaut du document.
À chaque niveau de la cascade (`elce.base`, `elce.defaults`, `elce.admin`,
`elce.author`), assembler le layout avant l’apparence. La priorité suit les
`@layer` et la cascade CSS à l’intérieur de chaque couche.
[Catalogue d’apparence existant](../specs/appearance-spec.md#catalogue)

En cas de suppression, le custom est retiré des documents auxquels il est
affecté et ces documents basculent sur le défaut de l’application. La
réservation par utilisateur, le filtrage utilisateur et la duplication vers un
autre utilisateur relèvent du contrat ultérieur sur les comptes et les ACL.
Pendant cette tranche locale, la configuration d’essai ouvre l’accès Admin et
fournit le catalogue de test sans filtrage par document, auteur ou rôle ; les
choix de décor restent enregistrés par document.

Le panneau **Admin**, activé par cette configuration locale, donne accès au
catalogue de test : l’admin peut créer, supprimer et affecter ses customs à un
document, puis activer le décor.

Une seule feuille CSS peut contenir l’habillage et le placement. Les
variables de couleur et de police sont définies dans les sources initiales.

Le modèle custom préremplit les sélecteurs stables du lecteur avec des blocs
vides, en séparant layout et apparence dans cet ordre. Il inclut les classes de
page, navigation et BDC ; les marqueurs techniques et classes de calage
générées par occurrence restent hors du modèle.
[Relevé des classes et états des BDC](../notes/2026-12-15-releve-classes-bdc.md)

1. [x] Conserver le sélecteur auteur de preset et exposer Admin avec la
   configuration locale `ELCE_ADMIN_ENABLED=1`. Le catalogue de customs est
   local ; les affectations et activations sont enregistrées par identifiant de
   document, sans comptes ni ACL.
2. [x] Créer et supprimer les sources CSS custom. À chaque sauvegarde externe,
   valider avec PostCSS, retirer les règles vides de la copie compilée et
   publier uniquement la dernière feuille valide sur le SSE du projet, dans
   un événement CSS distinct des révisions.
3. [x] Relayer le CSS compilé par le `postMessage` de la session existante et
   remplacer la feuille du lecteur sans reconstruire ses scènes. Sighty expose
   `runtime.setStyle()` sur son canal CSS existant.
4. [ ] Valider l’acceptation ci-dessous dans le lecteur réel, puis inclure les
   presets et customs actifs dans les exports selon la section dédiée.
   [Session de projet](../specs/project-session-spec.md) ·
   [Canal CSS en mémoire](../../codplay/specs/preload-v2-spec.md#canal-css-en-mémoire)

**Acceptation.** Choisir un preset dans la liste auteur. Dans le panneau
Admin activé par la configuration locale, affecter un premier
fichier custom à un document, activer le décor et ajouter un second fichier.
Vérifier le circuit commun, la priorité selon les couches CSS et la possibilité
pour l’auteur de changer le défaut. Vérifier le retour au défaut de
l’application après suppression d’un custom affecté. Le filtrage et la
duplication entre utilisateurs attendent le contrat ultérieur sur les comptes
et les ACL.
Vérifier ensuite les variables initiales et les sélecteurs vides des sources.
Modifier un fichier d’un document dans un éditeur externe. Sa preview change
en gardant la page et la position. Un autre document dont les affectations
sont distinctes garde son rendu après réouverture. Une erreur de syntaxe
laisse la dernière version valide en place. Vérifier la reprise après
correction ou réactivation de la synchronisation, puis l’arrêt des mises à
jour à la fermeture.

## Suites du chantier CSS

### Cascade et option Document par défaut

**Comportement convenu.** L’option **Document par défaut** est disponible
uniquement au niveau document. Le choix du défaut admin ou du défaut de
l’application se fait à ce niveau. Les pages et les BDC héritent de ce
choix selon la cascade existante, sauf exception locale. **Réinitialiser**
retire l’exception locale et rétablit l’héritage.

**À réaliser.** Éprouver la cascade sur Carte et Question. Alimenter les modèles éditables et
`elce.defaults` à partir du même répertoire de sélecteurs documentés. Les
sources gardent les sélecteurs vides et commentés. La compilation retire les
règles vides sur sa copie. Dans `appearance-scene-style-sheet.ts`, mutualiser
les variables de palette communes à la racine du document, garder les
exceptions nécessaires et raccorder le cadre à la palette. Dans le panneau
Style, proposer **Document par défaut** dans les sélecteurs de couleurs et
de fontes du document. [Sources CSS du lecteur](../specs/player-preview-spec.md#sources-de-style-du-scénario)

**Acceptation.** Vérifier que l’option figure au niveau document. Basculer
entre les défauts admin et application, puis vérifier l’héritage sur une
page, une Carte et une Question. Une exception locale reste prioritaire
jusqu’à sa réinitialisation. Vérifier aussi le retrait d’une règle admin
sur un BDC.
Comparer le rendu avec les feuilles admin initiales à la référence en Flux
et en Diapo.

### Exports autonomes

**À réaliser et à vérifier.** Dans `learning-scenario-exporter.ts`, embarquer
les feuilles du preset choisi et des customs actifs, avec leurs ressources.
Réutiliser le compilateur de scène
pour regrouper le CSS commun dans la feuille layout. Les CSS propres aux pages
restent dans leurs paquets. Ouvrir le Sighty autonome, puis le SCORM issu du
même paquet. Vérifier couleurs, fontes, ressources locales, sélecteurs de zone,
priorité des choix auteur et présence d’une feuille propre à une page.
[Contrat Sighty](../specs/sighty-export-spec.md) · [Contrat SCORM](../specs/scorm-export-spec.md)

### Classes des BDC

**À décider.** À partir du relevé, valider les noms documentés, les sélecteurs à
migrer et le propriétaire et la valeur initiale du préfixe configurable, qui
peut être vide. Traiter séparément la liberté de disposition des Cartes.

**À réaliser et à vérifier.** Reprendre les builders et feuilles de lecture des
BDC, ainsi que `scene-style-classes.ts` pour les classes générées. Sortir les
déclarations statiques des styles d’item, notamment le cadre de l’Avatar, et
regrouper les règles répétées du Graphe. Préserver les réglages dynamiques
CodPlay, dont les révélations et l’agrandissement des images. Comparer les
répétitions avant et après en Flux et Diapo. Vérifier les sélecteurs avec et
sans préfixe dans le markup, l’aperçu d’ancre, les actions de lecture, les
thèmes et les exports. Vérifier le Carousel animé ainsi que l’alignement,
l’accès clavier et la lisibilité des libellés du Graphe en largeur réduite.

### Édition intégrée pour un serveur distant

**À décider.** Placer l’accès aux feuilles entières et préciser le raccord à
l’accès administrateur du déploiement. La définition des rôles et ACL relève
de son chantier dédié.

**À réaliser et à vérifier.** Ajouter un champ CSS léger dans le navigateur
pour ouvrir une feuille custom affectée au document, ou une règle de zone
depuis Palette. Les choix de couleur et de typo écrivent des déclarations
dans la feuille custom sous la classe ou l’ID de la cible. L’API
valide et enregistre dans les mêmes fichiers que l’éditeur externe, réemploie le
signal de mise à jour des feuilles admin et refuse une sauvegarde issue d’une version dépassée. Le
navigateur conserve alors le brouillon. Une éventuelle bibliothèque de saisie
est chargée à la demande et son poids vérifié en production.

Avant une mise en service administrable depuis le seul navigateur, ouvrir et
modifier la feuille admin d’un document à distance. Vérifier la correction d’une erreur CSS, le
conflit avec une sauvegarde externe, la portée, la persistance après réouverture,
la mise à jour de la preview et l’inclusion dans les deux exports.
[Édition en production](../notes/2026-12-14-themes-elce.md#édition-avec-un-serveur-en-production) ·
[Révisions dans l’API Elcé](../specs/project-api-spec.md#requêtes-et-réponses)

### Évolution du panneau Admin

Étudier ensuite l’accès aux documents et aux réglages de l’application.
Évaluer un accès général depuis le panneau Admin ou des accès distincts.

## Reprise de la chaîne des portées

**Portée de page convenue.** Le style de page couvre sans exception tout ce
qui appartient à la page, y compris les éléments rendus hors de son article
comme son titre et ses retraits extérieurs. [Audit des portées](../notes/2026-10-22-style-tab-analysis.md#audit-de-la-chaîne-des-portées--9-novembre-2026)

| Sujet | Proposition à valider |
| --- | --- |
| Projet | Porte le cadre du document, le sommaire et la navigation. |
| BDC | Possède sa propre surface. Ses enfants héritent du parent métier, y compris si leur montage visuel est ailleurs. |
| Fond hérité | Fixer, pour chaque cible, si elle peint son propre fond ou laisse voir celui de la surface parente. |
| Sélection auteur | Sélectionner une page dans Scénario cible cette page dans Style sans ouvrir l’onglet. Chaque bouton Palette garde sa cible explicite. |

Après validation, écrire la matrice **cible métier → valeur héritée → surface
peinte** pour Projet, Flux, Diapo et les BDC du relevé. Raccorder le panneau
Scénario à la sélection existante, puis aligner `learning-layout-scene-builder.ts`,
les builders Flux et Diapo et `appearance-scene-style-sheet.ts` sur la matrice.
Modifier le résolveur ou la persistance uniquement si la décision change leurs
contrats. Préserver les identités de placement, la réinitialisation par
propriété et les commandes composées de Palette et Transparent. [Contrat d’apparence](../specs/appearance-spec.md)

**Acceptation.** Appliquer des exceptions distinctes sur deux pages et leurs
BDC, puis réinitialiser une seule propriété. Vérifier que la portée couvre
toute la page, dont le titre, les retraits et l’espace autour des BDC.
Contrôler les surfaces peintes et transparentes, ainsi que l’héritage après déplacement
ou réinsertion d’un BDC ancré ou d’un enfant du Carousel. Vérifier après
réouverture que les choix locaux et les pages sœurs sont préservés, puis
comparer la preview et l’export sur une navigation A → B → A.

## Vérifications du rendu existant

| Vérification ouverte | Critère d’acceptation |
| --- | --- |
| Palette et surfaces du lecteur | Sur ordinateur et téléphone, contrôler le cadre, le sommaire ouvert et fermé, le titre, la navigation et le contenu, avec fond transparent et exceptions page/BDC. Couvrir les couleurs libres, le contraste, le gamut et les retraits. Vérifier les couleurs de Courbes et Secteurs dans le lecteur réel. |
| Typographie et layouts de BDC | Mesurer avec les fontes du projet à largeur étroite et jusqu’à `55rem`. Viser environ 75 caractères par ligne, avec 80 comme maximum visé. Vérifier les contenus courts et enrichis, le facteur `1.41` des H1–H6 et des titres dédiés, le plancher, le zoom et l’absence de débordement. Couvrir les Cartes du Carousel et le Résultat dans le lecteur. |
| Coefficient typographique | La feuille et son test ciblé indiquent `2.9cqi`, tandis que la spécification décrit `2.76cqi`. Vérifier le coefficient dans le lecteur et mesurer le résultat avant de consolider la spécification. [Feuille de lecture](../src/config/appearance/css/typography/reading.css) · [Taille responsive](../specs/responsive-text-sizing-spec.md) |
| Classes de portée compactes | Vérifier la longueur et la correspondance des classes entre le markup du lecteur, la feuille de preview et l’export. [Générateur de classes](../src/builders/scene-style/appearance-class-names.ts) |
| Composition Flux | Contrôler dans le lecteur les transitions Capsule sur média, la stabilité de la racine observée et le défilement d’un BDC plus haut que le viewport. [Contrat Flux](../specs/flux-scene-builder-spec.md) |

Pour chaque tranche, rejouer les tests ciblés, la suite Elcé avec le contrôle
de streaming SQLite, le typecheck et le build du paquet. En navigateur, couvrir
les chemins concernés du lecteur réel, dont resize, Play, Seek, replay et
remontage lorsque la composition est touchée. Reporter le comportement
vérifié dans les spécifications propriétaires après acceptation.

## Essai distinct en fin d’élaboration · Chrome DevTools

Évaluer Workspaces comme commodité locale. Vérifier que `⌘S` modifie la
bonne source, préserve les blocs vides et les commentaires, puis déclenche
le circuit de compilation et de preview d’Elcé. Une sauvegarde invalide
laisse la dernière version valide affichée.

Si l’essai passe, vérifier sur `localhost` que la découverte automatique
du dossier permet à l’admin de retrouver les feuilles du document après
changement de document et réouverture, avec une seule autorisation du dossier.
[Workspaces](https://developer.chrome.com/docs/devtools/workspaces) ·
[Connexion automatique](https://developer.chrome.com/docs/devtools/automatic-workspaces)
