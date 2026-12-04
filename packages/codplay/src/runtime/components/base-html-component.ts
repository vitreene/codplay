import type {
  ComponentInput,
  MaterializedPart,
} from './component-types'
import { BaseComponent } from './base-component'

/** Root properties applied to the materialized root by the HTML services. */
const ROOT_SERVICE_PROPERTIES = ['className', 'style', 'attr'] as const

/** Provides the HTML/SVG markup projection contract for current V2 components. */
export abstract class BaseHTMLComponent<Initial extends Record<string, unknown>>
  extends BaseComponent<Initial> {
  public node: unknown | null = null
  private parts: readonly MaterializedPart[] = []

  /** Creates one markup component through the substrate-neutral component boundary. */
  constructor(input: ComponentInput<Initial>) {
    super(input)
  }

  /** Declares the markup representation consumed by an HTML materializer. */
  abstract render(): string

  /** Stores one materialized root and its internal template parts. */
  _materialize(rootNode: unknown, parts: readonly MaterializedPart[]): void {
    this.node = rootNode
    this.parts = parts.map((part) => ({ ...part }))
  }

  /**
   * Lists the root properties applied by the services (`className`, `style`, `attr`) that the perso
   * declares in its initial state or in the payload of its actions, in that order. A value carried
   * by event data (action `true`) is only known when the event occurs and is not listed.
   */
  listDeclaredRootProperties(): readonly string[] {
    const sources: unknown[] = [this.perso.initial, ...Object.values(this.perso.actions ?? {})]
    return ROOT_SERVICE_PROPERTIES.filter((property) => sources.some((source) => (
      typeof source === 'object'
        && source !== null
        && !Array.isArray(source)
        && (source as Readonly<Record<string, unknown>>)[property] !== undefined
    )))
  }

  /** Returns the internal parts discovered by the HTML materialization boundary. */
  protected getPartsSnapshot(): readonly MaterializedPart[] {
    return this.parts.map((part) => ({ ...part }))
  }

  /** Resolves one private materialized part without exposing the part registry publicly. */
  protected getPart(partId: string): unknown {
    return this.parts.find((part) => part.partId === partId)?.nodeRef
  }
}
