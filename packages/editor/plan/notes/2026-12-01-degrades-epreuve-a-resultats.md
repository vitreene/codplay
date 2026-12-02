# Dégradés : épreuve A, résultats

Épreuve du 1er décembre 2026 (action 1A du [plan du paquet couleur](../2026-12-01-degrades-et-module-couleur-plan.md)).
Code jetable, supprimé après l'épreuve ; seuls les résultats sont conservés. **16 vérifications, toutes réussies.**

**Question.** Une chaîne de dégradé canonique, conformée par le futur paquet, s'anime-t-elle correctement avec le
mécanisme **existant** d'ACE, sans rien changer à CodPlay ?

**Réponse : oui.** Mesuré à deux niveaux : ACE seul (`prepareTween` / `resolveTween`), puis le parcours réel Builder →
instance CodPlay → état fourni au rendu, lu à six instants.

## Méthode

- Prototype de conformation (non conservé), fidèle aux décisions U-1, U-6, U-7 : forme canonique `linear-gradient(Ndeg,
  oklch(L C H / A) P%, …)` ; complément du dégradé le plus simple par des arrêts pris sur sa propre courbe ; teinte
  d'arrivée remplacée par sa valeur équivalente modulo 360 la plus proche ; refus (coupure) si le type diffère.
- Valeurs attendues recalculées indépendamment (interpolation de L, C, A, positions, angle ; teinte par le plus court
  arc).
- Validité CSS par la grammaire `background-image` de `css-tree`, déjà installé. Validateur contrôlé par des cas
  invalides (`oklch(abc)`, `#zzz`, virgule manquante) refusés. `lightningcss` écarté comme validateur : il laisse passer
  les syntaxes inconnues.

## Résultats

| Cas | Constat |
|---|---|
| Même structure, 7 progressions | écart maximal avec le calcul indépendant : **0** ; les bornes sont **identiques aux chaînes d'entrée** ; toutes les sorties sont valides |
| Parcours réel, 6 instants | valeurs distinctes à chaque instant, bornes exactes au keyframe 1 et au keyframe 2, maintien après |
| Teinte 350° vers 10° | sans conformation : **180°** (grand arc, passe par le cyan) ; conformée : **0°** (plus court arc), dans ACE seul et dans le lecteur |
| Nombre d'arrêts différent (2 contre 3) | règle actuelle de l'Editor : refusée, le lecteur **change d'un coup** au keyframe 2 ; conformée : fondu continu |
| Dégradé complété | **visuellement identique** à l'original (écart de 1e-16 sur 21 positions) |
| Type différent, même nombre de nombres (linéaire vers conique) | la règle actuelle **accepte** et ACE mélange : le lecteur affiche `conic-gradient(` dès 1 % de progression. La coupure doit être explicite |
| Couleurs en hex dans le dégradé | chiffres hexadécimaux lus comme des nombres : `#0ff0`, valide mais fausse. La forme `oklch()` est obligatoire |
| Dégradés d'Elcé (luminosité en %) | 12 paires ordonnées × 3 progressions : 36 sorties valides après conformation |
| Opaque vers transparent | ACE interpole les nombres sans prémultiplier : luminosité de 0,6 à mi-parcours au lieu de 0,9 (écart 0,30). **Corrigé** si l'arrêt transparent emprunte les canaux de son homologue : 0,9 / 0,1 / 90, comme CSS |
| Alpha partiel et couleurs différentes (1 vers 0,5) | écart résiduel de luminosité : **0,10** à mi-parcours. Limite acceptée ou à traiter plus tard |
| Précision | ACE écrit des flottants bruts (`120.95628132485686deg`) : valides, plus longs, sans arrondi. Traité par U-12 (complément ci-dessous) |

## Ce que le paquet doit garantir

1. Écriture canonique : une seule syntaxe, couleurs en `oklch()`, alpha et position explicites, angle en `deg`.
2. Même type de dégradé aux deux extrémités ; sinon la paire est **marquée non interpolable** (la règle actuelle du
   Builder ne le voit pas : `ColorPairing.classify` doit la corriger).
3. Même nombre d'arrêts, par ajout d'arrêts sans effet visible.
4. Teinte d'arrivée équivalente modulo 360, le stockage restant normalisé dans [0, 360).
5. Arrêt entièrement transparent : il emprunte les canaux de son homologue.
6. Arrêt achromatique : il emprunte la teinte de son homologue (règle déjà celle d'ACE pour les couleurs seules).

## Non prouvé

- **Rendu dans Safari** : la chaîne est valide selon la grammaire, mais l'affichage réel n'a pas été regardé (onglet de
  l'utilisateur non touché). À valider à l'action 4.
- **Radial, conique, répétés** : même mécanique, non testés (le linéaire passe d'abord, U-9).
- **Épreuve B** (compatibilité des conversions de Colorshot et d'ACE) : non faite, Colorshot n'étant pas encore cloné.

## Complément : une décimale au plus (U-12)

Demande de l'utilisateur : un nombre comme `120.95628132485686deg` n'a aucun intérêt pour le rendu ; **une décimale au
plus**. Épreuve du même jour, code jetable supprimé, **6 vérifications réussies**.

**Principe.** Luminosité, chroma et alpha sont écrits en **pourcentages** (`oklch(92% 10% 85 / 100%)`) : une décimale y
donne une précision de 0,1 %, là où la forme 0 à 1 en exigerait trois. Teinte, angle et positions ont une décimale.
ACE reste inchangé : il interpole les nombres tels quels, l'Editor arrondit à l'**affichage**.

| Mesure | Résultat |
|---|---|
| Formes en pourcentages (dont chroma : 100 % = 0,4) | valides selon la grammaire `background-image` de `css-tree`, ce qui inclut la chroma en pourcentage ; refus des chaînes invalides conservé ; la règle actuelle de l'Editor accepte la paire |
| Interpolation par ACE de la forme en pourcentages | écart nul avec le calcul indépendant ; bornes identiques aux chaînes d'entrée |
| Arrondi à une décimale sur 101 progressions | toutes valides ; **une décimale au plus** ; erreur maximale de 0,05 (dans l'unité de chaque nombre) |
| Absence de marches | sur une seconde à 60 images, la luminosité du premier arrêt varie de 0,2 % par image, au-dessus du pas d'arrondi : 61 valeurs distinctes |
| Parcours réel Builder → CodPlay, 5 instants | valeurs distinctes, bornes exactes, sorties arrondies valides |

Exemple lu dans le lecteur à mi-parcours, avant puis après arrondi : `oklch(47.5% 33.75% 320 / 90%)` devient
`oklch(47.5% 33.8% 320 / 90%)`.

**Où arrondir.** À la frontière du rendu de l'Editor (`projectItemStyle`, côté item), par une méthode du paquet
(`GradientService.formatForRender`). Une scène exportée et jouée hors de l'Editor garde les nombres d'ACE : valides,
simplement plus longs.

**Non prouvé** : l'affichage réel de la chroma en pourcentage dans Safari (MDN : `oklch()` est disponible partout
depuis mai 2023, les pourcentages sont dans la spécification). À regarder à l'action 4.
