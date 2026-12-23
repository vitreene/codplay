/** One safe rich-text segment that the summary menu can render. */
export type SummaryMenuInlineSegment = Readonly<
  | { kind: 'text'; html: string }
  | { kind: 'link'; pageId: string; label: string; presentation: 'text' | 'button'; marks: readonly string[] }
>

/** A page entry or a chapter with optional navigation target and nested entries. */
export type SummaryMenuEntry = Readonly<
  | { kind: 'page'; id: string; pageId: string; label: string; parentChapterId: string | null }
  | {
    kind: 'chapter'
    id: string
    label: string
    heading: readonly SummaryMenuInlineSegment[]
    target?: Readonly<{ pageId: string; label: string }>
    children: readonly SummaryMenuEntry[]
  }
>

/** Motion values needed to reproduce the configured menu drawer transition. */
export type SummaryMenuMotion = Readonly<{
  open: Readonly<{
    opacity: Readonly<{ from: number; to: number; duration: number; ease: string }>
    translateX: Readonly<{ from: string; to: string; duration: number; ease: string }>
  }>
  close: Readonly<{
    opacity: Readonly<{ from: number; to: number; duration: number; ease: string }>
    translateX: Readonly<{ from: string; to: string; duration: number; ease: string }>
  }>
}>

/** Serializable model projected from one Elcé reader document. */
export type SummaryMenuModel = Readonly<{
  documentId: string
  title: readonly SummaryMenuInlineSegment[]
  description: readonly SummaryMenuInlineSegment[]
  showSummaryLink: boolean
  entries: readonly SummaryMenuEntry[]
  motion: SummaryMenuMotion
  foldChapters: boolean
}>

/** One message received from or emitted to Sighty without importing its API. */
export type SummaryMenuMessage = Readonly<{ name: string; data?: unknown }>

/** Existing Elcé event names supplied by the provider so rendering stays pure. */
export type SummaryMenuEventNames = Readonly<{
  menuPrefix: string
  pageLinkPrefix: string
  drawerOpen: string
  drawerClose: string
  summary: string
  presentationMenu: string
  presentationMenuPagePrefix: string
  presentationChapterTitlePrefix: string
  presentationMenuAllLocked: string
  presentationMenuAllAuthored: string
}>

/** One user intent published through the existing Elcé event circuit. */
export type SummaryMenuIntent = Readonly<{ name: string }>
