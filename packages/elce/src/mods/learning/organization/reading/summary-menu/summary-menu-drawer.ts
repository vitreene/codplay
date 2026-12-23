import type { SummaryMenuMotion } from './summary-menu-model'

const EASING_CURVES: Readonly<Record<string, string>> = {
  outCubic: 'cubic-bezier(0.215, 0.61, 0.355, 1)',
  inCubic: 'cubic-bezier(0.55, 0.055, 0.675, 0.19)',
}

/** Owns only the drawer's visual state and CSS transition. */
export class SummaryMenuDrawer {
  /** The drawer element whose opacity and open state are projected. */
  private readonly drawer: HTMLElement
  /** The panel whose horizontal translation follows the drawer state. */
  private readonly panel: HTMLElement
  /** Motion values validated at each model boundary. */
  private motion: SummaryMenuMotion
  /** Whether the drawer is currently presented as open. */
  private open = false

  /** Creates the visual drawer controller and applies its initial closed state. */
  public constructor(drawer: HTMLElement, panel: HTMLElement, motion: SummaryMenuMotion) {
    this.drawer = drawer
    this.panel = panel
    this.motion = motion
    this.setMotion(motion)
  }

  /** Updates motion settings after validating every easing value. */
  public setMotion(motion: SummaryMenuMotion): void {
    this.validateMotion(motion)
    this.motion = motion
    this.drawer.style.transitionProperty = 'opacity'
    this.panel.style.transitionProperty = 'translate'
    this.applyState()
  }

  /** Applies a drawer state received from the existing scenario event circuit. */
  public setOpen(open: boolean): void {
    if (this.open === open) return
    this.open = open
    this.applyState()
  }

  /** Validates easing names before the model can affect rendered styles. */
  private validateMotion(motion: SummaryMenuMotion): void {
    const easings = [motion.open.opacity.ease, motion.open.translateX.ease, motion.close.opacity.ease, motion.close.translateX.ease]
    const unknown = easings.find((ease) => EASING_CURVES[ease] === undefined)
    if (unknown !== undefined) throw new Error(`Accélération de tiroir inconnue : ${unknown}`)
  }

  /** Applies the current target values and the matching CSS transition. */
  private applyState(): void {
    const state = this.open ? this.motion.open : this.motion.close
    const opacity = state.opacity
    const translateX = state.translateX
    this.drawer.dataset.open = String(this.open)
    this.drawer.style.opacity = String(opacity.to)
    this.drawer.style.transitionDuration = `${opacity.duration}ms`
    this.drawer.style.transitionTimingFunction = EASING_CURVES[opacity.ease]!
    this.panel.style.translate = translateX.to
    this.panel.style.transitionDuration = `${translateX.duration}ms`
    this.panel.style.transitionTimingFunction = EASING_CURVES[translateX.ease]!
  }
}
