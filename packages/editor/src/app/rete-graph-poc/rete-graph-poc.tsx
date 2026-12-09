import { createRoot, on, ref, type Handle, type VirtualRoot } from 'remix/component'
import { ClassicPreset, NodeEditor, Scope, type GetSchemes } from 'rete'
import { AreaPlugin, type Area2D, type RenderSignal } from 'rete-area-plugin'
import { ConnectionPlugin, Presets, type ConnectionExtra, type Side } from 'rete-connection-plugin'
import { classicConnectionPath, getDOMSocketPosition } from 'rete-render-utils'

type StoryNode = ClassicPreset.Node<{ incoming: ClassicPreset.Socket }, { outgoing: ClassicPreset.Socket }>
type StoryConnection = ClassicPreset.Connection<StoryNode, StoryNode> & ConnectionExtra
type GraphSchemes = GetSchemes<StoryNode, StoryConnection>
type SocketRenderSignal = RenderSignal<'socket', { nodeId: string; side: Side; key: string }>
type GraphAreaSignals = Area2D<GraphSchemes> | SocketRenderSignal

type StoryNodeProps = Readonly<{
  node: StoryNode
  area: AreaPlugin<GraphSchemes, SocketRenderSignal>
  onRemove: (id: string) => void
}>

type StorySocketProps = Readonly<{
  area: AreaPlugin<GraphSchemes, SocketRenderSignal>
  nodeId: string
  side: Side
  socketKey: string
  label: string
}>

type GraphCounts = Readonly<{ stories: number; links: number }>

type StoryGraph = Readonly<{
  addStory: () => Promise<void>
  removeStory: (id: string) => Promise<void>
  removeLink: (id: string) => Promise<void>
  counts: () => GraphCounts
  destroy: () => void
}>

type ConnectionViewState = {
  root: VirtualRoot
  start: { x: number; y: number } | null
  end: { x: number; y: number } | null
  stopSource: () => void
  stopTarget: () => void
}

/** The standalone Rete graph view; its graph data never enters an Editor document. */
export function ReteGraphPoc(handle: Handle) {
  let graph: StoryGraph | null = null
  const graphHostRef = ref((host, signal) => {
    const mountedGraph = createStoryGraph(host as HTMLElement, () => {
      if (!signal.aborted) void handle.update()
    })
    graph = mountedGraph
    signal.addEventListener('abort', () => {
      mountedGraph.destroy()
      if (graph === mountedGraph) graph = null
    }, { once: true })
  })

  return () => {
    const counts = graph?.counts() ?? { stories: 0, links: 0 }
    return <main id="rete-poc-page" className="rete-poc-page">
      <header id="rete-poc-header" className="rete-poc-header">
        <div id="rete-poc-heading" className="rete-poc-heading">
          <p id="rete-poc-eyebrow" className="rete-poc-eyebrow">EDITOR · PROTOTYPE D’INTERFACE</p>
          <h1 id="rete-poc-title">Graphe de stories</h1>
          <p id="rete-poc-description">Un terrain d’essai Rete.js rendu avec les composants Remix.</p>
        </div>
        <div id="rete-poc-toolbar" className="rete-poc-toolbar">
          <div id="rete-poc-counts" className="rete-poc-counts" aria-live="polite">
            <span id="rete-poc-story-count" className="rete-poc-count">{counts.stories} stories</span>
            <span id="rete-poc-link-count" className="rete-poc-count">{counts.links} liens</span>
          </div>
          <button
            id="rete-poc-add-story"
            className="rete-poc-add-button"
            type="button"
            mix={on('click', () => void graph?.addStory())}
          >Ajouter une story</button>
        </div>
      </header>
      <section id="rete-poc-workspace" className="rete-poc-workspace" aria-label="Graphe de démonstration">
        <div id="rete-poc-canvas" className="rete-poc-canvas" mix={graphHostRef}>
          <aside id="rete-poc-hint" className="rete-poc-hint">
            <p id="rete-poc-hint-connect">Relier : glisser d’un port sortant vers un port entrant.</p>
            <p id="rete-poc-hint-delete">Retirer : cliquer sur un lien ou sur le bouton d’une story.</p>
          </aside>
        </div>
      </section>
      <footer id="rete-poc-footer" className="rete-poc-footer">
        <span id="rete-poc-scope-note">Données fictives en mémoire · aucune story Editor ou CodPlay n’est chargée.</span>
        <span id="rete-poc-navigation-note">Cette page est séparée de l’éditeur : <code id="rete-poc-path">/rete-poc.html</code></span>
      </footer>
    </main>
  }
}

/** Connects Rete's area signals to Remix roots and provides the in-memory graph actions. */
function createStoryGraph(host: HTMLElement, onChange: () => void): StoryGraph {
  const editor = new NodeEditor<GraphSchemes>()
  const area = new AreaPlugin<GraphSchemes, SocketRenderSignal>(host)
  const connectionPlugin = new ConnectionPlugin<GraphSchemes, GraphAreaSignals>()
  connectionPlugin.addPreset(Presets.classic.setup())
  const socketPositions = getDOMSocketPosition<GraphSchemes, GraphAreaSignals>()
  const positionScope = new Scope<never, [GraphAreaSignals]>('rete-poc-socket-positions')
  const nodeRoots = new Map<HTMLElement, VirtualRoot>()
  const connectionViews = new Map<HTMLElement, ConnectionViewState>()
  let nextStoryNumber = 4
  let disposed = false

  editor.use(area)
  area.use(connectionPlugin)
  area.use(positionScope)
  socketPositions.attach(positionScope)

  editor.addPipe((context) => {
    if (context.type === 'nodecreated'
      || context.type === 'noderemoved'
      || context.type === 'connectioncreated'
      || context.type === 'connectionremoved') onChange()
    return context
  })

  area.addPipe(async (context) => {
    if (context.type === 'render' && context.data.type === 'node') {
      const { element, payload: node } = context.data
      const root = nodeRoots.get(element) ?? createRoot(element)
      nodeRoots.set(element, root)
      root.render(<StoryNodeView node={node} area={area} onRemove={(id) => void removeStory(id)} />)
      root.flush()
      await area.emit({ type: 'rendered', data: { element, type: 'node', payload: node } })
    }

    if (context.type === 'render' && context.data.type === 'connection') {
      const { element, payload: connection } = context.data
      let view = connectionViews.get(element)
      if (view === undefined) {
        view = { root: createRoot(element), start: null, end: null, stopSource: () => {}, stopTarget: () => {} }
        connectionViews.set(element, view)
        if (connection.source !== '') {
          view.stopSource = socketPositions.listen(connection.source, 'output', String(connection.sourceOutput), (position) => {
            if (view === undefined) return
            view.start = position
            renderConnection(view, connection, removeLink)
          })
        }
        if (connection.target !== '') {
          view.stopTarget = socketPositions.listen(connection.target, 'input', String(connection.targetInput), (position) => {
            if (view === undefined) return
            view.end = position
            renderConnection(view, connection, removeLink)
          })
        }
      }
      if (context.data.start !== undefined) view.start = context.data.start
      if (context.data.end !== undefined) view.end = context.data.end
      renderConnection(view, connection, removeLink)
      await area.emit({ type: 'rendered', data: { element, type: 'connection', payload: connection } })
    }

    if (context.type === 'unmount') {
      const nodeRoot = nodeRoots.get(context.data.element)
      if (nodeRoot !== undefined) {
        nodeRoot.dispose()
        nodeRoots.delete(context.data.element)
      }
      const connectionView = connectionViews.get(context.data.element)
      if (connectionView !== undefined) {
        connectionView.stopSource()
        connectionView.stopTarget()
        connectionView.root.dispose()
        connectionViews.delete(context.data.element)
      }
    }
    return context
  })

  const initialStories = [
    { node: createStoryNode(1), position: { x: 110, y: 205 } },
    { node: createStoryNode(2), position: { x: 525, y: 90 } },
    { node: createStoryNode(3), position: { x: 525, y: 345 } },
  ] as const

  void Promise.all(initialStories.map(async ({ node, position }) => {
    await editor.addNode(node)
    if (!disposed) await area.translate(node.id, position)
  })).then(async () => {
    if (disposed) return
    const [first, second, third] = initialStories.map(({ node }) => node)
    await editor.addConnection(new ClassicPreset.Connection(first, 'outgoing', second, 'incoming'))
    await editor.addConnection(new ClassicPreset.Connection(first, 'outgoing', third, 'incoming'))
  })

  /** Adds a mock Story node to the graph at the next open row. */
  async function addStory(): Promise<void> {
    if (disposed) return
    const number = nextStoryNumber++
    const node = createStoryNode(number)
    await editor.addNode(node)
    if (disposed) return
    await area.translate(node.id, { x: 175 + (number % 3) * 270, y: 575 + Math.floor(number / 3) * 170 })
  }

  /** Removes one mock Story node and all links attached to it. */
  async function removeStory(id: string): Promise<void> {
    if (disposed || editor.getNode(id) === undefined) return
    const attachedLinks = editor.getConnections().filter((connection) => connection.source === id || connection.target === id)
    await Promise.all(attachedLinks.map((connection) => editor.removeConnection(connection.id)))
    await editor.removeNode(id)
  }

  /** Removes one mock graph link. */
  async function removeLink(id: string): Promise<void> {
    if (disposed || editor.getConnection(id) === undefined) return
    await editor.removeConnection(id)
  }

  /** Releases every Rete view and plugin owned by the standalone page. */
  function destroy(): void {
    if (disposed) return
    disposed = true
    connectionPlugin.drop()
    area.destroy()
  }

  return {
    addStory,
    removeStory,
    removeLink,
    counts: () => ({ stories: editor.getNodes().length, links: editor.getConnections().length }),
    destroy,
  }
}

/** Creates a mock story node with one receiving socket and one emitting socket. */
function createStoryNode(number: number): StoryNode {
  const node = new ClassicPreset.Node<{ incoming: ClassicPreset.Socket }, { outgoing: ClassicPreset.Socket }>(`Story ${number}`)
  node.id = `story-${number}`
  node.addInput('incoming', new ClassicPreset.Input(new ClassicPreset.Socket('story-event'), 'Reçoit', true))
  node.addOutput('outgoing', new ClassicPreset.Output(new ClassicPreset.Socket('story-event'), 'Émet', true))
  return node
}

/** Renders a Story node and the two sockets Rete uses for interactive links. */
function StoryNodeView(handle: Handle<StoryNodeProps>) {
  return () => {
    const { node, area, onRemove } = handle.props
    const input = node.inputs.incoming
    const output = node.outputs.outgoing
    return <article id={`rete-poc-node-${node.id}`} className="rete-poc-story-node">
      <header id={`rete-poc-node-header-${node.id}`} className="rete-poc-story-node__header">
        <span id={`rete-poc-node-mark-${node.id}`} className="rete-poc-story-node__mark" aria-hidden="true">S</span>
        <div id={`rete-poc-node-heading-${node.id}`} className="rete-poc-story-node__heading">
          <span id={`rete-poc-node-kind-${node.id}`} className="rete-poc-story-node__kind">STORY</span>
          <h2 id={`rete-poc-node-title-${node.id}`}>{node.label}</h2>
        </div>
        <button
          id={`rete-poc-node-remove-${node.id}`}
          className="rete-poc-story-node__remove"
          type="button"
          aria-label={`Retirer ${node.label}`}
          title="Retirer cette story"
          mix={[
            on('pointerdown', (event) => event.stopPropagation()),
            on('click', () => onRemove(node.id)),
          ]}
        >×</button>
      </header>
      <div id={`rete-poc-node-ports-${node.id}`} className="rete-poc-story-node__ports">
        {input !== undefined && <StorySocket
          area={area}
          nodeId={node.id}
          side="input"
          socketKey="incoming"
          label="Reçoit"
        />}
        <span id={`rete-poc-node-event-label-${node.id}`} className="rete-poc-story-node__event-label">événement</span>
        {output !== undefined && <StorySocket
          area={area}
          nodeId={node.id}
          side="output"
          socketKey="outgoing"
          label="Émet"
        />}
      </div>
      <p id={`rete-poc-node-note-${node.id}`} className="rete-poc-story-node__note">Nœud de démonstration</p>
    </article>
  }
}

/** Publishes a socket's DOM lifecycle to the Rete connection and position plugins. */
function StorySocket(handle: Handle<StorySocketProps>) {
  const socketRef = ref((element, signal) => {
    const { area, nodeId, side, socketKey } = handle.props
    const data = { element: element as HTMLElement, type: 'socket' as const, nodeId, side, key: socketKey }
    void (async () => {
      await area.emit({ type: 'render', data })
      if (!signal.aborted) await area.emit({ type: 'rendered', data })
    })()
    signal.addEventListener('abort', () => {
      void area.emit({ type: 'unmount', data: { element: element as HTMLElement } })
    }, { once: true })
  })

  return () => {
    const { nodeId, side, label } = handle.props
    return <button
      id={`rete-poc-socket-${nodeId}-${side}`}
      className={`rete-poc-socket rete-poc-socket--${side}`}
      type="button"
      aria-label={`${label} — ${nodeId}`}
      title={`${label} — glisser vers un autre port`}
      mix={[socketRef, on('pointerdown', (event) => event.stopPropagation())]}
    />
  }
}

/** Draws an SVG link and keeps its endpoint coordinates in the Rete area plane. */
function renderConnection(
  view: ConnectionViewState,
  connection: StoryConnection,
  onRemove: (id: string) => Promise<void>,
): void {
  view.root.render(<ConnectionLine
    id={connection.id}
    start={view.start}
    end={view.end}
    isPseudo={connection.isPseudo === true}
    onRemove={() => void onRemove(connection.id)}
  />)
  view.root.flush()
}

type ConnectionLineProps = Readonly<{
  id: string
  start: { x: number; y: number } | null
  end: { x: number; y: number } | null
  isPseudo: boolean
  onRemove: () => void
}>

/** Renders a clickable arrowed SVG connection in its Rete host element. */
function ConnectionLine(handle: Handle<ConnectionLineProps>) {
  return () => {
    const { id, start, end, isPseudo, onRemove } = handle.props
    if (start === null || end === null) return null
    const path = classicConnectionPath([start, end], 0.35)
    return <svg
      id={`rete-poc-link-svg-${id}`}
      className="rete-poc-link-svg"
      width="9999"
      height="9999"
      aria-label={`Lien ${id}`}
    >
      <defs id={`rete-poc-link-defs-${id}`}>
        <marker
          id={`rete-poc-arrow-${id}`}
          markerWidth="10"
          markerHeight="10"
          refX="8"
          refY="5"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <path id={`rete-poc-arrow-head-${id}`} d="M 1 1 L 9 5 L 1 9 z" className="rete-poc-arrow-head" />
        </marker>
      </defs>
      <path
        id={`rete-poc-link-path-${id}`}
        className={isPseudo ? 'rete-poc-link rete-poc-link--preview' : 'rete-poc-link'}
        d={path}
        marker-end={`url(#rete-poc-arrow-${id})`}
        mix={[
          on('pointerdown', (event) => event.stopPropagation()),
          on('click', () => onRemove()),
        ]}
      />
    </svg>
  }
}
