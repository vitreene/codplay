# Polices de l'Editor — plan

Statut : **Fixe** (décisions de l'utilisateur, 2 déc.). Réalise l'action 9 et la décision O-4 du
[plan de refonte de l'interface](./2026-12-01-refonte-interface-plan.md) ; le canevas est `Police`.

## Constat

Le menu natif de la fonte du Décor ne peut pas montrer chaque police dans sa fonte (Safari ignore le style des
options), et aucune police n'est chargée dans l'Editor : elles ne s'affichent que si la machine les a.

## Décisions

- **P-1. Liste.** Celle d'Elcé : les seize familles de `APPEARANCE_FONT_DEFINITIONS`
  (`packages/elce/src/config/appearance/appearance-definitions.ts`). L'Editor l'importe, sans la recopier ; elle
  remplace la liste actuelle de la palette (Roboto, Lato, Playfair Display, Source Serif Pro et Lora n'y sont pas).
- **P-2. Fichiers.** Ceux d'Elcé (`packages/elce/src/assets/fonts/<famille>/<style>-<poids>.ttf`, licences OFL à côté),
  servis par Vite : aucune copie. Une règle `@font-face` par famille, style (normal, italique) et poids (400, 700),
  installée au démarrage dans la page, que la scène partage.
- **P-3. Sélecteur.** Une couche qui recouvre la palette, d'après `Police` : titre et fermeture, recherche, une ligne
  par police (« Aa » et le nom, chacun dans sa fonte ; coche sur la courante), aperçu du texte de l'élément. Il
  remplace le menu natif et écrit la même propriété (`style.font-family`) par le même circuit.
- **P-4. Diffusion.** À l'export futur, seules les familles utilisées par la scène sont copiées avec leur licence
  (hors de ce plan ; l'exporteur d'Elcé le fait déjà pour ses duos).
- **P-5. Plus tard** (utilisateur, 2 déc.). De retour dans `develop`, on cherchera à créer une **ressource partagée**
  (liste, fichiers, licences) pour Elcé et l'Editor ; l'Editor aura aussi besoin de typos plus graphiques
  (titrage, fantaisie). L'accès aux fichiers et à la liste passe donc par **un seul module**
  (`src/decor-editor/fonts/font-catalogue.ts`), de sorte que changer de source ne touche pas le sélecteur.
- **Latent (U-0 b).** Les catégories et le genre de chaque police : Elcé n'en porte pas.

## Acceptation

- Les seize familles se chargent (une règle par face), la liste de la palette est celle d'Elcé.
- Chaque ligne du sélecteur est dans sa fonte ; choisir écrit `style.font-family` ; recherche, fermeture (croix,
  Échap) ; la valeur non partagée d'une sélection multiple se lit « — ».
- Safari : les polices s'affichent dans la liste et sur la scène, sans qu'elles soient installées.
