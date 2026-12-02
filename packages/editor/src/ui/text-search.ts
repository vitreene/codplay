/** Whether a text contains what was typed, ignoring case and accents; everything matches when nothing is typed. */
export function matchesSearch(text: string, query: string): boolean {
  const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const wanted = fold(query.trim())
  return wanted === '' || fold(text).includes(wanted)
}
