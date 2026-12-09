import type { DecorPreset } from './types'
import type { PaletteConfig } from './palette-panel'
import { ITEM_ANIMATIONS, MAX_ANIMATION_REPETITIONS, NO_ANIMATION_LABEL } from '../app/config/item-animations'

/**
 * Palette réelle de dedit — récupérée depuis `dedit-demo.ts` (démo isolée, supprimée après
 * extraction complète de sa mécanique dans `mount.ts`) plutôt que réinventée : c'était déjà
 * l'exemple de référence du moteur de panneaux. Un exemple d'usage, pas une norme imposée par dedit —
 * `style` est une carte OUVERTE de propriétés CSS (modèle du décor).
 */
export const DEFAULT_PALETTE: PaletteConfig = {
  panels: [
    {
      id: 'shape',
      label: 'Forme',
      icon: 'shape',
      fields: [
        { kind: 'zone-placement', label: 'Placement par zone', section: 'Placement', help: 'La capsule place l’élément dans sa cellule' },
        { path: 'style.background-color', kind: 'color', label: 'Fond', section: 'Remplissage' },
        { path: 'style.border-color', kind: 'color', label: 'Couleur', section: 'Bordure' },
        { path: 'style.border-width', kind: 'slider', label: 'Épaisseur', min: 0, max: 20, step: 0.1, fallback: 0, section: 'Bordure' },
        { path: 'style.border-radius', kind: 'slider', label: 'Rayon', min: 0, max: 40, step: 0.5, fallback: 0, section: 'Bordure' },
        { path: 'style.padding', kind: 'slider', label: 'Padding', min: 0, max: 40, step: 0.5, fallback: 0, section: 'Espacement et apparence' },
        { path: 'style.opacity', kind: 'slider', label: 'Opacité', min: 0, max: 100, step: 5, fallback: 100, unit: '%', section: 'Espacement et apparence' },
      ],
    },
    {
      // Style and colour first, then the content, then the font and its size (U-8).
      id: 'text',
      label: 'Texte',
      icon: 'type',
      fields: [
        { path: 'style.font-weight', kind: 'boolean', label: 'B', glyph: 'B', glyphStyle: 'bold', trueValue: 'bold', falseValue: 'normal', section: 'Style' },
        { path: 'style.font-style', kind: 'boolean', label: 'I', glyph: 'I', glyphStyle: 'italic', trueValue: 'italic', falseValue: 'normal', section: 'Style' },
        {
          path: 'style.text-align',
          kind: 'icon-select',
          label: 'Alignement',
          section: 'Style',
          iconOptions: [
            { value: 'left', icon: 'align-left' },
            { value: 'center', icon: 'align-center' },
            { value: 'right', icon: 'align-right' },
            { value: 'justify', icon: 'align-justify' },
          ],
        },
        { path: 'style.color', kind: 'color', label: 'Couleur', section: 'Style' },
        { path: 'text', kind: 'text', label: 'Texte', section: 'Contenu' },
        { path: 'style.font-family', kind: 'font', label: 'Fonte', section: 'Police' },
        { path: 'style.font-size', kind: 'slider', label: 'Taille', min: 1, max: 20, step: 0.5, section: 'Police', automaticWhen: 'textAutoSize.enabled' },
        { path: 'textAutoSize.enabled', kind: 'boolean', label: 'Taille automatique', section: 'Police', help: 'Le texte s’adapte à son cadre' },
      ],
    },
    {
      id: 'media',
      label: 'Média',
      icon: 'image',
      fields: [{
        path: 'mediaFit',
        kind: 'icon-select',
        label: 'Cadrage',
        section: 'Cadrage',
        fallbackValue: 'cover',
        iconOptions: [
          { value: 'cover', icon: 'fit-cover', label: 'Couvrir' },
          { value: 'contain', icon: 'fit-contain', label: 'Contenir' },
        ],
      },
      { kind: 'info', label: 'Nom', show: 'file-name', section: 'Fichier' },
      { kind: 'info', label: 'Dimensions', show: 'file-dimensions', section: 'Fichier' }],
    },
    {
      // The pose of the item: position, size, rotation and scale, in the numbers the frame writes.
      id: 'pose',
      label: 'Pose',
      icon: 'move',
      needsPose: true,
      fields: [
        { path: 'offset.translate.x', kind: 'slider', label: 'X', min: -50, max: 150, step: 1, plain: true, editable: true, section: 'Position', sectionReset: ['offset.translate.x', 'offset.translate.y'] },
        { path: 'offset.translate.y', kind: 'slider', label: 'Y', min: -50, max: 150, step: 1, plain: true, editable: true, section: 'Position' },
        { path: 'offset.width', kind: 'slider', label: 'Largeur', min: 0, max: 200, step: 1, plain: true, editable: true, section: 'Taille', sectionReset: ['offset.width', 'offset.height'] },
        { path: 'offset.height', kind: 'slider', label: 'Hauteur', min: 0, max: 200, step: 1, plain: true, editable: true, section: 'Taille' },
        { path: 'offset.rotate', kind: 'slider', label: 'Angle', min: -180, max: 180, step: 1, plain: true, editable: true, unit: '°', fallback: 0, rowReset: ['offset.rotate'] },
        // Whole turns added to the rotation of the segment ending at this keyframe (L-11).
        { path: 'offset.turns', kind: 'slider', label: 'Tours', min: -10, max: 10, step: 1, plain: true, editable: true, fallback: 0, rowReset: ['offset.turns'], hiddenOnTangent: true, help: 'Tours complets ajoutés à la rotation du segment qui arrive sur ce keyframe (positif : sens horaire)' },
        { path: 'offset.scale.x', kind: 'slider', label: 'Échelle', min: 0, max: 400, step: 1, plain: true, editable: true, factor: 100, unit: '%', fallback: 1, mirrorPaths: ['offset.scale.y'], rowReset: ['offset.scale.x', 'offset.scale.y'] },
      ],
      actions: [
        { kind: 'action', action: 'reset-pose', label: 'Tout remettre à zéro', paths: ['offset.translate.x', 'offset.translate.y', 'offset.width', 'offset.height', 'offset.rotate', 'offset.turns', 'offset.scale.x', 'offset.scale.y'] },
        { kind: 'action', action: 'remove-trajectory', label: 'Retirer la trajectoire', help: 'L’item ne se déplace plus : chaque position reprend celle du premier keyframe' },
      ],
    },
    {
      // The pre-designed animation the selected keyframe plays up to the next pose keyframe.
      id: 'animation',
      label: 'Animation',
      icon: 'refresh',
      fields: [{
        kind: 'item-animation',
        label: 'Animation',
        help: 'Jouée depuis ce keyframe jusqu’au keyframe de pose suivant',
        choices: Object.entries(ITEM_ANIMATIONS).map(([name, { label }]) => ({ name, label })),
        none: NO_ANIMATION_LABEL,
        maxRepetitions: MAX_ANIMATION_REPETITIONS,
      }],
    },
    { id: 'custom', label: 'CSS', icon: 'code', kind: 'custom-code' },
    { id: 'presets', label: 'Presets', icon: 'star', kind: 'preset-list' },
  ],
  panelsByItemType: {
    bloc: ['shape', 'pose', 'animation', 'presets', 'custom'],
    text: ['shape', 'text', 'pose', 'animation', 'presets', 'custom'],
    image: ['shape', 'media', 'pose', 'animation', 'presets', 'custom'],
    media: ['shape', 'pose', 'animation', 'presets', 'custom'],
    video: ['shape', 'media', 'pose', 'animation', 'presets', 'custom'],
    capsule: ['shape', 'pose', 'animation', 'presets', 'custom'],
    story: ['shape', 'pose', 'animation', 'presets', 'custom'],
  },
}

export const DEFAULT_PRESETS: DecorPreset[] = [
  { name: 'Étiquette', patch: { style: { 'font-size': '3cqw', 'font-weight': 'bold', 'background-color': 'oklch(0.3 0.05 250)' } } },
]
