// ─── Icônes — glyphes lucide-static inlinés ─────────────────────────────────
//
// `stroke="currentColor"` : la couleur suit celle du bouton (héritée via CSS),
// pas de dépendance de framework, juste des chaînes SVG à injecter en innerHTML.

const ICONS: Record<string, string> = {
  'align-left': '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  'align-center': '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  'align-right': '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  'align-justify': '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  offset: '<rect x="4" y="4" width="13" height="13" rx="2"/><path d="M10 14 20 4M15 4h5v5"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
  'eye-off': '<path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 8.3 3.4 9.5 7a10.5 10.5 0 0 1-2.1 3.5"/><path d="M6.6 6.6C4.5 7.8 3.1 9.8 2.5 12c.4 1.2 1.2 2.3 2.2 3.2A10.2 10.2 0 0 0 12 19c.8 0 1.5-.1 2.2-.3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  type: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  image: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
  upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  x: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  shape: '<path d="M5 5h14v14H5z"/>',
  block: '<path d="M4 4h16v16H4z"/>',
  star: '<path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3.1-5.4 3.1 1.2-6L3.3 9.3l6.1-.7z"/>',
  carousel: '<path d="M7 6h10v12H7zM3 9v6M21 9v6"/>',
  row: '<path d="M3 8h5v8H3zM9.5 8h5v8h-5zM16 8h5v8h-5z"/>',
  column: '<path d="M8 3h8v5H8zM8 9.5h8v5H8zM8 16h8v5H8z"/>',
  lines: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  card: '<path d="M6 4h12v16H6z"/>',
  refresh: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',
  'fit-cover': '<path d="M3 5h18v14H3z"/><path d="M3 5h18v14H3z" fill="currentColor" fill-opacity="0.32"/>',
  'fit-contain': '<path d="M3 5h18v14H3z"/><path d="M3 9h18v6H3z" fill="currentColor" fill-opacity="0.32"/>',
  move: '<path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  play: '<path d="M7 4.5v15l13-7.5z"/>',
  capsule: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  story: '<path d="M3 5h18v14H3zM8 9h8v6H8z"/>',
}

export type IconName = keyof typeof ICONS

export function iconSvg(name: IconName): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">${ICONS[name]}</svg>`
}
