import { Eye, LockKeyhole } from 'lucide-static'

const filledEyeIcon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="black" fill-rule="evenodd" d="M12 4.5c-5.2 0-9.4 4.4-10.8 7.1a.8.8 0 0 0 0 .8C2.6 15.1 6.8 19.5 12 19.5s9.4-4.4 10.8-7.1a.8.8 0 0 0 0-.8C21.4 8.9 17.2 4.5 12 4.5Zm0 12a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z"/></svg>'

/** Encodes a static Lucide SVG for use as a CSS mask image. */
function svgMaskUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg.replaceAll('currentColor', 'black'))}")`
}

/** Player style rules owned by this reading resource. */
export const LEARNING_LAYOUT_STYLE_RULES = [
  [1, `
.elce-player-layout {
  display: grid;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 100%;
  grid-template-columns: minmax(12rem, 17rem) minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas: 'menu title' 'menu content' 'menu navigation';
  overflow: hidden;
  color: var(--elce-appearance-text);
}`],
  [2, `

.elce-player-menu-drawer {
  display: contents;
}`],
  [3, `

.elce-player-layout[data-menu-visible='false'] {
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: 'title' 'content' 'navigation';
}

.elce-player-layout[data-menu-visible='false'] .elce-player-layout__menu,
.elce-player-layout[data-menu-visible='false'] .elce-player-menu-toggle {
  display: none;
}

.elce-player-menu-toggle,
.elce-player-menu-close {
  display: none;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  border: 1px solid var(--elce-appearance-border);
  border-radius: 0.45rem;
  color: var(--elce-appearance-menu-foreground);
  background: var(--elce-appearance-menu-background);
  font: inherit;
  line-height: 1;
  cursor: pointer;
}`],
  [4, `

.elce-player-menu-toggle svg,
.elce-player-menu-close svg {
  width: 1.15rem;
  height: 1.15rem;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-width: 2;
}`],
  [5, `

.elce-player-layout__menu,
.elce-player-layout__title,
.elce-player-layout__content,
.elce-player-layout__navigation,
.elce-player-layout__menu-slot,
.elce-player-layout__title-slot,
.elce-player-layout__content-slot,
.elce-player-layout__navigation-slot {
  box-sizing: border-box;
  min-width: 0;
  min-height: 0;
}`],
  [6, `

.elce-player-layout__menu {
  grid-area: menu;
  overflow: hidden;
  color: var(--elce-appearance-menu-foreground);
  background: var(--elce-appearance-menu-background);
}`],
  [7, `

.elce-player-layout__title {
  display: flex;
  min-height: 4.25rem;
  grid-area: title;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem clamp(1rem, 3vw, 2rem);
  border-bottom: 1px solid var(--elce-appearance-border);
  background: var(--elce-appearance-surface);
}`],
  [8, `

.elce-player-layout__content {
  grid-area: content;
  min-height: 0;
  padding: 1rem;
  overflow: hidden;
}`],
  [9, `

.elce-player-layout__navigation {
  min-height: 4rem;
  grid-area: navigation;
  border-top: 1px solid var(--elce-appearance-border);
  color: var(--elce-appearance-navigation-foreground);
  background: var(--elce-appearance-navigation-background);
}`],
  [10, `

.elce-player-layout__menu-slot,
.elce-player-layout__title-slot,
.elce-player-layout__content-slot,
.elce-player-layout__navigation-slot {
  width: 100%;
  height: 100%;
}`],
  [11, `

.elce-player-layout__title-slot {
  min-width: 0;
  flex: 1;
  container-type: inline-size;
}`],
  [12, `

.elce-player-title {
  margin: 0;
  color: var(--elce-appearance-title);
  font-size: clamp(1.41rem, 3.8916cqi, 2.4675rem);
  line-height: 1.2;
}`],
  [13, `

.elce-player-layout__content :is(h1, h2, h3, h4, h5, h6) {
  color: var(--elce-appearance-intertitle);
}`],
  [14, `

.elce-player-layout__content :is(h1) {
  color: var(--elce-appearance-title);
}`],
  [15, `

.elce-player-menu {
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 0.5rem;
  padding: 1rem 0.8rem;
  box-sizing: border-box;
}`],
  [16, `

.elce-player-menu__title {
  margin: 0;
  padding: 0.2rem 0.45rem 0.6rem;
  border-bottom: 1px solid color-mix(in srgb, var(--elce-appearance-menu-foreground) 20%, transparent);
  font-size: 1.128rem;
  line-height: 1.2;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}`],
  [17, `

.elce-player-menu__description {
  margin: 0 0.45rem;
  color: color-mix(in srgb, var(--elce-appearance-menu-foreground) 82%, transparent);
  font-size: 0.9rem;
  line-height: 1.45;
}`],
  [18, `

.elce-player-menu__scroll {
  min-height: 0;
  overflow: auto;
  padding: 0.2rem 0.2rem 1rem;
}`],
  [19, `

.elce-player-menu__entries {
  display: grid;
  gap: 0.3rem;
  margin: 0;
  padding: 0;
  list-style: none;
}`],
  [20, `

.elce-player-menu__group {
  margin: 0;
}

.elce-player-menu__group--foldable {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}`],
  [21, `

.elce-player-menu__group-title {
  display: flex;
  min-height: 2rem;
  margin: 0;
  padding: 0;
  align-items: center;
  color: var(--elce-appearance-menu-foreground);
  font-size: 1.1562rem;
  line-height: 1.2;
}`],
  [21.5, `

.elce-player-menu__group--foldable .elce-player-menu__group-title {
  padding-inline-start: 2.45rem;
}`],
  [22, `

.elce-player-menu__pages {
  display: grid;
  gap: 0.12rem;
  margin: 0.15rem 0 0;
  padding: 0 0 0 0.75rem;
  list-style: none;
}`],
  [23, `

.elce-player-menu__pages--root {
  padding-left: 0;
}`],
  [24.5, `

.elce-player-menu__chapter-disclosure > summary,
.elce-summary__chapter-disclosure > summary {
  display: grid;
  position: absolute;
  top: 0;
  inset-inline-start: 0;
  width: 2rem;
  height: 2rem;
  place-items: center;
  border-radius: 0.35rem;
  color: var(--elce-appearance-menu-foreground);
  list-style: none;
  cursor: pointer;
}

.elce-player-menu__chapter-disclosure > summary::-webkit-details-marker,
.elce-summary__chapter-disclosure > summary::-webkit-details-marker {
  display: none;
}

.elce-player-menu__chapter-disclosure > summary::before,
.elce-summary__chapter-disclosure > summary::before {
  content: '▸';
  font-size: 1.15rem;
  line-height: 1;
}

.elce-player-menu__chapter-disclosure[open] > summary::before,
.elce-summary__chapter-disclosure[open] > summary::before {
  content: '▾';
}

.elce-player-menu__chapter-disclosure > summary:hover,
.elce-summary__chapter-disclosure > summary:hover {
  background: color-mix(in srgb, var(--elce-appearance-menu-foreground) 12%, transparent);
}

.elce-player-menu__chapter-disclosure > summary:focus-visible,
.elce-summary__chapter-disclosure > summary:focus-visible {
  outline: 2px solid var(--elce-appearance-accent);
  outline-offset: 2px;
}`],
  [24, `

.elce-player-menu__page-row {
  margin: 0;
  padding: 0;
}`],
  [25, `

.elce-player-menu__chapter-button,
.elce-player-menu__page-button {
  width: 100%;
  border: 0;
  color: var(--elce-appearance-menu-foreground);
  background: transparent;
  text-align: left;
  cursor: pointer;
}`],
  [26, `

.elce-player-menu__chapter-button {
  padding: 0.2rem 0.5rem;
  border-radius: 0.35rem;
}`],
  [27, `

.elce-player-menu__page-button {
  padding: 0.42rem 0.5rem;
  border-left: 2px solid transparent;
  border-radius: 0.25rem;
  font-size: 0.76rem;
  line-height: 1.35;
}`],
  [28, `

.elce-player-menu__page-button[data-active='true'] {
  border-left-color: var(--elce-appearance-accent-secondary);
  color: var(--elce-appearance-menu-foreground);
  background: color-mix(in srgb, var(--elce-appearance-menu-foreground) 12%, transparent);
}`],
  [29, `

.elce-player-menu__page-button[data-locked='true'] {
  color: var(--elce-appearance-muted);
  font-style: italic;
}`],
  [30, `

.elce-player-menu__chapter-button[data-locked='true'],
.elce-player-menu__page-button[data-locked='true'],
.elce-summary__entry-link[data-locked='true'] {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: not-allowed;
}`],
  [31, `

.elce-player-menu__chapter-button[data-locked='true']::after,
.elce-player-menu__page-button[data-locked='true']::after,
.elce-summary__entry-link[data-locked='true']::after {
  content: '🔒';
  margin-inline-start: auto;
  font-size: 0.9em;
  font-style: normal;
}`],
  [32, `

.elce-player-menu__navigation,
.elce-player-navigation {
  width: 100%;
  height: 100%;
}`],
  [33, `

.elce-player-navigation {
  box-sizing: border-box;
  display: grid;
  min-width: 0;
  min-height: 4rem;
  grid-template-columns: auto minmax(4rem, 1fr) auto;
  grid-template-areas: 'previous status next';
  align-items: center;
  gap: 0.75rem;
  padding: 0.55rem clamp(0.75rem, 2vw, 1.5rem);
}`],
  [34, `

.elce-player-navigation--with-summary {
  grid-template-columns: auto auto minmax(4rem, 1fr) auto;
  grid-template-areas: 'previous summary status next';
}

.elce-player-navigation--with-summary[data-summary-button-visible='false'] {
  grid-template-columns: auto minmax(4rem, 1fr) auto;
  grid-template-areas: 'previous status next';
}

.elce-player-navigation[data-summary-button-visible='false'] .elce-player-navigation__button--summary {
  display: none;
}

.elce-player-navigation__button {
  min-width: 6.5rem;
  padding: 0.55rem 0.85rem;
  border: 1px solid var(--elce-appearance-border);
  border-radius: 0.45rem;
  color: var(--elce-appearance-surface-foreground);
  background: var(--elce-appearance-surface);
  font-weight: 700;
  cursor: pointer;
}`],
  [35, `

.elce-player-navigation__button--previous {
  grid-area: previous;
}

.elce-player-navigation__button--summary {
  grid-area: summary;
}

.elce-player-navigation__button--next {
  grid-area: next;
  width: fit-content;
  flex: 0 0 auto;
  justify-self: end;
  border-color: var(--elce-appearance-accent);
  color: var(--elce-appearance-accent-foreground);
  background: var(--elce-appearance-accent);
}`],
  [36, `

.elce-player-navigation__button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}`],
  [37, `

.elce-player-navigation__status {
  grid-area: status;
  margin: 0;
  color: var(--elce-appearance-muted);
  font-size: 0.78rem;
  text-align: center;
}`],
  [38, `

.elce-player-empty-page {
  margin: auto;
  padding: 2rem;
  color: var(--elce-appearance-muted);
}`],
  [122, `

.elce-flow-slot {
  display: inline-block;
  width: 0;
  height: 0;
  margin: 0;
  position: static;
  padding-inline: 0;
  padding-block-start: 0;
  vertical-align: baseline;
  box-sizing: border-box;
}`],
  [123, `

@media (max-width: 800px) {
  .elce-player-layout[data-menu-visible='true'] {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas: 'title' 'content' 'navigation';
  }

  .elce-player-navigation--with-summary {
    gap: 0.35rem;
    grid-template-columns: auto auto minmax(2rem, 1fr) auto;
    grid-template-areas: 'previous summary status next';
    padding-inline: 0.5rem;
  }

  .elce-player-navigation--with-summary[data-summary-button-visible='false'] {
    grid-template-columns: auto minmax(2rem, 1fr) auto;
    grid-template-areas: 'previous status next';
  }

  .elce-player-navigation--with-summary .elce-player-navigation__button {
    min-width: 0;
    padding-inline: 0.45rem;
    font-size: 0.875rem;
  }

  .elce-player-layout[data-menu-visible='true'] .elce-player-menu-toggle {
    display: inline-grid;
    flex: 0 0 auto;
  }

  .elce-player-layout__menu {
    display: contents;
  }

  .elce-player-layout__menu-slot {
    display: contents;
  }

  .elce-player-layout[data-menu-visible='true'] .elce-player-menu-drawer {
    position: fixed;
    z-index: 1000;
    inset: 0;
    display: block;
    width: 100vw;
    height: 100vh;
    height: 100dvh;
    opacity: 0;
    pointer-events: none;
  }

  .elce-player-layout[data-menu-visible='true'] .elce-player-menu-drawer[data-open='true'] {
    pointer-events: auto;
  }

  .elce-player-menu-backdrop-host,
  .elce-player-menu-backdrop {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .elce-player-menu-backdrop {
    display: block;
    padding: 0;
    border: 0;
    background: color-mix(in srgb, var(--elce-appearance-menu-background) 70%, transparent);
    cursor: pointer;
  }

  .elce-player-menu-panel {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    display: flex;
    width: min(20rem, 88vw);
    max-height: 100%;
    flex-direction: column;
    overflow: hidden;
    background: var(--elce-appearance-menu-background);
    box-shadow: 0.75rem 0 2rem color-mix(in srgb, var(--elce-appearance-menu-background) 25%, transparent);
  }

  .elce-player-layout__menu-slot {
    height: auto;
    min-height: 0;
    flex: 1;
  }

  .elce-player-layout[data-menu-visible='true'] .elce-player-menu-close {
    position: absolute;
    z-index: 1;
    inset-block-start: 0.5rem;
    inset-inline-end: 0.65rem;
    display: inline-grid;
  }

  .elce-player-menu__title {
    padding-inline-end: 3rem;
  }

  .elce-player-menu-panel .elce-player-menu__scroll,
  .elce-player-menu-panel .elce-player-menu {
    flex: 1;
    min-height: 0;
  }

  .elce-player-menu-panel .elce-player-menu {
    height: auto;
  }
}`],
  [124, `

@media (min-width: 801px) {
  .elce-player-layout__menu-slot {
    display: flex;
    min-height: 0;
    flex-direction: column;
  }

  .elce-player-layout__menu-slot > div {
    width: 100%;
    height: 100%;
    min-height: 0;
    flex: 1;
  }

  .elce-player-menu-scene {
    width: 100%;
    height: 100%;
    min-height: 0;
  }

  .elce-player-menu-drawer {
    display: contents;
    opacity: 1 !important;
    pointer-events: auto;
  }

  .elce-player-menu-backdrop-host,
  .elce-player-menu-backdrop,
  .elce-player-menu-close {
    display: none;
  }

  .elce-player-menu-panel {
    position: static;
    width: 100%;
    height: 100%;
    transform: none !important;
    translate: none !important;
    box-shadow: none;
    background: transparent;
  }

  .elce-player-menu-panel .elce-player-menu {
    height: 100%;
  }
}`],
  [125, `

.elce-summary--root {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--elce-appearance-text);
  background: transparent;
}`],
  [155, `

.elce-summary--embedded {
  width: 100%;
  min-width: 0;
  color: var(--elce-appearance-text);
}`],
  [156, `

.elce-summary--embedded .elce-summary__entries {
  gap: 0.35rem;
}`],
  [157, `

.elce-summary--embedded .elce-summary__chapter-row {
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
}`],
  [158, `

.elce-summary__return-to-main {
  display: inline-flex;
  margin-block-start: 0.75rem;
  padding: 0.45rem 0.7rem;
  border: 1px solid var(--elce-appearance-border);
  border-radius: 0.35rem;
  color: var(--elce-appearance-accent);
  background: transparent;
  font: inherit;
  cursor: pointer;
}`],
  [126, `

.elce-player-layout.project-layout.has-background .elce-summary--root {
  background: var(--elce-appearance-background);
}`],
  [127, `

.elce-summary__background-host,
.elce-summary__background-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}`],
  [128, `

.elce-summary__background-image {
  object-fit: cover;
}`],
  [129, `

.elce-summary__content {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 1rem;
  box-sizing: border-box;
  overflow: auto;
  padding: clamp(1.25rem, 4vw, 3rem);
  background: color-mix(in srgb, var(--elce-appearance-surface) 88%, transparent);
}`],
  [130, `

.elce-summary__title {
  margin: 0;
  color: var(--elce-appearance-title);
  font-size: clamp(2.115rem, 4.23vw, 3.525rem);
  line-height: 1.2;
}`],
  [131, `

.elce-summary__description {
  max-width: 70ch;
  margin: 0;
  line-height: 1.55;
}`],
  [132, `

.elce-summary__entries {
  display: grid;
  align-content: start;
  gap: 0.65rem;
  margin: 0;
  padding: 0;
  list-style: none;
  list-style-position: outside;
}`],
  [133, `

.elce-summary__chapter-row {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(10rem, 0.8fr) minmax(0, 1.2fr);
  align-items: start;
  gap: 0.5rem clamp(1rem, 3vw, 2rem);
  list-style-position: outside;
}

.elce-summary__chapter-row--foldable {
  position: relative;
}

.elce-summary__chapter-row--foldable > .elce-summary__chapter-title {
  padding-inline-start: 2.45rem;
}

.elce-summary__chapter-row--foldable > .elce-summary__chapter-disclosure {
  grid-column: 1 / -1;
}

.elce-summary__chapter-row--levels-only {
  grid-template-columns: minmax(0, 1fr);
}

.elce-summary__chapter-row--nested {
  grid-template-columns: minmax(0, 1fr);
  margin-inline-start: 0.75rem;
  gap: 0.35rem;
}

.elce-summary__chapter-row--standalone .elce-summary__chapter-spacer {
  grid-column: 1;
}`],
  [134, `

.elce-summary__chapter-title {
  display: flex;
  min-width: 0;
  margin: 0;
  align-items: center;
  gap: 0.55rem;
  color: var(--elce-appearance-intertitle);
  font-size: 1.41rem;
  line-height: 1.2;
}`],
  [135, `

.elce-summary__chapter-title--with-status {
  position: relative;
  padding-inline-start: 1.65em;
}

.elce-summary__chapter-status-host {
  display: contents;
}

.elce-summary__chapter-status {
  display: flex;
  position: absolute;
  flex: 0 0 auto;
  width: 1.1em;
  height: 1.1em;
  inset-inline-start: 0;
  top: 50%;
  margin: 0;
  transform: translateY(-50%);
  align-items: center;
  justify-content: center;
  color: var(--elce-appearance-muted);
}

.elce-summary__chapter-status[data-reading-status='unread'] {
  display: none;
}

.elce-summary__chapter-status::before,
.elce-summary__entry-link--chapter::before {
  display: none;
  width: 1.1em;
  height: 1.1em;
  flex: 0 0 1.1em;
  background-color: currentColor;
  content: '';
  mask-position: center;
  mask-repeat: no-repeat;
  mask-size: contain;
  -webkit-mask-position: center;
  -webkit-mask-repeat: no-repeat;
  -webkit-mask-size: contain;
}

:is(.elce-summary__chapter-status, .elce-summary__entry-link--chapter)[data-reading-status='locked']::before {
  display: block;
  mask-image: ${svgMaskUrl(LockKeyhole)};
  -webkit-mask-image: ${svgMaskUrl(LockKeyhole)};
}

:is(.elce-summary__chapter-status, .elce-summary__entry-link--chapter)[data-reading-status='read']::before {
  display: block;
  mask-image: ${svgMaskUrl(filledEyeIcon)};
  -webkit-mask-image: ${svgMaskUrl(filledEyeIcon)};
}

:is(.elce-summary__chapter-status, .elce-summary__entry-link--chapter)[data-reading-status='partial']::before {
  display: block;
  mask-image: ${svgMaskUrl(Eye)};
  -webkit-mask-image: ${svgMaskUrl(Eye)};
}

.elce-summary__chapter-pages {
  display: grid;
  min-width: 0;
  gap: 0.2rem;
  margin: 0;
  padding: 0;
  list-style: none;
}`],
  [136, `

.elce-summary__entry {
  min-width: 0;
  list-style: none;
}

.elce-summary__entry-link {
  display: block;
  width: 100%;
  box-sizing: border-box;
  border-radius: 0.25rem;
  padding: 0.55rem 0.7rem;
  color: var(--elce-appearance-accent);
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}

.elce-summary__entry-link:hover {
  background: color-mix(in srgb, var(--elce-appearance-accent) 12%, transparent);
  text-decoration: none;
}`],
  [137, `

.elce-summary__entry-button[data-active='true'] {
  border-color: var(--elce-appearance-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--elce-appearance-accent) 18%, transparent);
}`],
  [138, `

.elce-summary__entry-link:focus-visible {
  outline: 2px solid var(--elce-appearance-accent);
  outline-offset: 2px;
}

.elce-summary__entry-link--chapter {
  display: flex;
  position: relative;
  align-items: center;
  gap: 0.55rem;
  padding-inline-start: calc(0.7rem + 1.65em);
  color: var(--elce-appearance-intertitle);
  font-size: 1.41rem;
  font-weight: 700;
  line-height: 1.2;
}

.elce-summary__entry-link--chapter::before {
  position: absolute;
  inset-inline-start: 0.7rem;
  top: 50%;
  margin: 0;
  transform: translateY(-50%);
}

.elce-summary__entry-link[data-active='true'] {
  background: color-mix(in srgb, var(--elce-appearance-accent) 14%, transparent);
}

.elce-summary__entry-link[data-locked='true'] {
  color: var(--elce-appearance-muted);
  background: var(--elce-appearance-surface);
}`],
  [139, `

.elce-summary__entry-link--chapter[data-locked='true']::after {
  content: none;
}

.elce-summary__entry-link[aria-disabled='true'] {
  cursor: not-allowed;
}`],
  [140, `

@media (max-width: 800px) {
  .elce-summary__chapter-row {
    grid-template-columns: minmax(6rem, 0.8fr) minmax(0, 1.2fr);
    gap: 0.5rem;
  }

  .elce-summary__chapter-row.elce-summary__chapter-row--levels-only {
    grid-template-columns: minmax(0, 1fr);
  }
}

.elce-summary--menu {
  width: 100%;
}`],
  [141, `

.elce-summary--menu .elce-summary__content {
  width: 100%;
  height: auto;
  gap: 0.5rem;
  overflow: visible;
  padding: 0;
  color: var(--elce-appearance-menu-foreground);
  background: transparent;
}`],
  [142, `

.elce-summary--menu .elce-summary__title {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}`],
  [143, `

.elce-summary--menu .elce-summary__chapter-title {
  color: var(--elce-appearance-menu-foreground);
}`],
  [144, `

.elce-summary--menu .elce-player-menu__entries {
  display: grid;
  gap: 0.3rem;
  margin: 0;
  padding: 0;
  list-style: none;
}`],
  [145, `

.elce-summary--menu .elce-player-menu__pages {
  display: grid;
  gap: 0.12rem;
  margin: 0.15rem 0 0;
  padding: 0 0 0 0.75rem;
  list-style: none;
}`],
  [146, `

.elce-player-menu__summary-slot {
  width: 100%;
  min-height: 0;
}`],
  [147, `

.elce-profile-form {
  display: grid;
  width: 100%;
  height: 100%;
  align-content: start;
  gap: 1rem;
  box-sizing: border-box;
  overflow: auto;
  padding: clamp(1rem, 4vw, 2rem);
  background: var(--elce-appearance-surface);
}`],
  [148, `

.elce-profile-form__page > h1 {
  margin: 0;
  font-size: 2.82em;
  line-height: 1.2;
}`],
  [149, `

.elce-profile-form__fields {
  display: grid;
  max-width: 48rem;
  gap: 1rem;
}`],
  [150, `

.elce-profile-form__field {
  display: grid;
  gap: 0.6rem;
  border: 1px solid var(--elce-appearance-border);
  border-radius: 0.5rem;
  padding: 0.85rem;
}`],
  [151, `

.elce-profile-form__choice {
  padding: 0.2rem 0;
}`],
  [152, `

.elce-profile-form__submit {
  min-height: 2.75rem;
  justify-self: start;
  border: 1px solid var(--elce-appearance-accent);
  border-radius: 0.45rem;
  padding: 0.55rem 1rem;
  color: var(--elce-appearance-accent-foreground);
  background: var(--elce-appearance-accent);
  cursor: pointer;
}`],
  [153, `

.elce-profile-form [role='status']:not(:empty) {
  color: var(--elce-appearance-accent-secondary);
}`],
  [154, `

.elce-player-profile-complete {
  margin: auto;
  padding: 2rem;
  color: var(--elce-appearance-muted);
}`],
] as const
