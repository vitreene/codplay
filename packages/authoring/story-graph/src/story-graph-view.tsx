import { createRoot, on, ref, type Handle, type VirtualRoot } from 'remix/component'
import { ClassicPreset, NodeEditor, Scope, type GetSchemes } from 'rete'
import { AreaExtensions, AreaPlugin, type Area2D, type RenderSignal } from 'rete-area-plugin'
import { ConnectionPlugin, Presets, type ConnectionExtra } from 'rete-connection-plugin'
import { classicConnectionPath, getDOMSocketPosition } from 'rete-render-utils'
import { arrangeGraph } from './arrange'
import { blockIdOfPort, blockPortKey, type GraphLink, type GraphStory, type StoryGraphData } from './graph-data'
import './story-graph.css'

type Side = 'input' | 'output'

/** The node of a story: one input port when blocks can show it, one output port for each of its blocks. */
class StoryNode extends ClassicPreset.Node<{ in: ClassicPreset.Socket }, Record<string, ClassicPreset.Socket>> {
  readonly story: GraphStory

  constructor(story: GraphStory) {
    super(story.label)
    this.story = story
    this.id = story.id
    const socket = new ClassicPreset.Socket('story')
    if (story.kind === 'story') this.addInput('in', new ClassicPreset.Input(socket, 'Montrée par un bloc', true))
    for (const block of story.blocks) this.addOutput(blockPortKey(block.id), new ClassicPreset.Output(socket, block.label, false))
  }
}

type StoryConnection = ClassicPreset.Connection<StoryNode, StoryNode> & ConnectionExtra
type GraphSchemes = GetSchemes<StoryNode, StoryConnection>
type SocketRenderSignal = RenderSignal<'socket', { nodeId: string; side: Side; key: string }>
type GraphAreaSignals = Area2D<GraphSchemes> | SocketRenderSignal
type GraphArea = AreaPlugin<GraphSchemes, SocketRenderSignal>

type ConnectionViewState = {
  root: VirtualRoot
  start: { x: number; y: number } | null
  end: { x: number; y: number } | null
  stopSource: () => void
  stopTarget: () => void
}

/** What the author does in the graph, told to the host application: the graph itself changes only by being given a graph. */
type StoryGraphActions = Readonly<{
  onOpen: (storyId: string) => void
  onAttach: (blockId: string, storyId: string) => void
  onDetach: (blockId: string) => void
}>

/** The graph drawn in a host element: it takes a whole graph at a time. */
type StoryGraph = Readonly<{
  show: (data: StoryGraphData) => Promise<void>
  destroy: () => void
}>

type StoryGraphViewProps = StoryGraphActions & Readonly<{ graph: StoryGraphData }>

/**
 * The view of the graph of a scene: the stories as nodes, each block as an output port, a link from a block to the
 * story it shows. The author draws a link from a block to a story, clicks a link to remove it, clicks a story to open
 * it; the view only reports it. The document decides, and the view draws the graph the host gives it back.
 */
export function StoryGraphView(handle: Handle<StoryGraphViewProps>) {
  let graph: StoryGraph | null = null
  let shownKey = ''
  const hostRef = ref((host, signal) => {
    const mounted = createStoryGraph(host as HTMLElement, {
      onOpen: (storyId) => handle.props.onOpen(storyId),
      onAttach: (blockId, storyId) => handle.props.onAttach(blockId, storyId),
      onDetach: (blockId) => handle.props.onDetach(blockId),
    })
    graph = mounted
    shownKey = JSON.stringify(handle.props.graph)
    void mounted.show(handle.props.graph)
    signal.addEventListener('abort', () => {
      mounted.destroy()
      if (graph === mounted) graph = null
    }, { once: true })
  })

  return () => {
    // A graph that did not change is not drawn again: the view of the author keeps its place.
    const key = JSON.stringify(handle.props.graph)
    if (graph !== null && key !== shownKey) {
      shownKey = key
      void graph.show(handle.props.graph)
    }
    return <div id="story-graph-canvas" className="story-graph-canvas" mix={hostRef} />
  }
}

/** Connects Rete's area signals to Remix roots, and draws the graph it is given. */
function createStoryGraph(host: HTMLElement, { onOpen, onAttach, onDetach }: StoryGraphActions): StoryGraph {
  const editor = new NodeEditor<GraphSchemes>()
  const area: GraphArea = new AreaPlugin<GraphSchemes, SocketRenderSignal>(host)
  const connectionPlugin = new ConnectionPlugin<GraphSchemes, GraphAreaSignals>()
  connectionPlugin.addPreset(Presets.classic.setup())
  const socketPositions = getDOMSocketPosition<GraphSchemes, GraphAreaSignals>()
  const positionScope = new Scope<never, [GraphAreaSignals]>('story-graph-socket-positions')
  const nodeRoots = new Map<HTMLElement, VirtualRoot>()
  const connectionViews = new Map<HTMLElement, ConnectionViewState>()
  // The author changes neither the nodes nor the links of the graph: only the graph does, while it is shown.
  let placing = false
  // The first drawing frames the whole graph; the later ones keep the view the author has.
  let framed = false
  let queue: Promise<void> = Promise.resolve()
  let disposed = false

  editor.use(area)
  area.use(connectionPlugin)
  area.use(positionScope)
  socketPositions.attach(positionScope)

  area.addPipe((context) => {
    if (context.type === 'nodetranslate' && !placing) return undefined
    return context
  })

  // A link drawn by the author is reported, not kept: it appears when the document holds it.
  editor.addPipe((context) => {
    if (placing) return context
    if (context.type === 'connectioncreate') {
      onAttach(blockIdOfPort(String(context.data.sourceOutput)), context.data.target)
      return undefined
    }
    return context.type === 'connectionremove' ? undefined : context
  })

  area.addPipe(async (context) => {
    if (context.type === 'render' && context.data.type === 'node') {
      const { element, payload: node } = context.data
      const root = nodeRoots.get(element) ?? createRoot(element)
      nodeRoots.set(element, root)
      root.render(<StoryNodeView node={node} area={area} onOpen={onOpen} />)
      root.flush()
      await area.emit({ type: 'rendered', data: { element, type: 'node', payload: node } })
    }

    if (context.type === 'render' && context.data.type === 'connection') {
      const { element, payload: connection } = context.data
      let view = connectionViews.get(element)
      if (view === undefined) {
        view = { root: createRoot(element), start: null, end: null, stopSource: () => {}, stopTarget: () => {} }
        connectionViews.set(element, view)
        const mounted = view
        // The link being drawn has no node at one end: that end follows the pointer, given with the render signal.
        if (connection.source !== '') {
          mounted.stopSource = socketPositions.listen(connection.source, 'output', String(connection.sourceOutput), (position) => {
            mounted.start = position
            renderConnection(mounted, connection, onDetach)
          })
        }
        if (connection.target !== '') {
          mounted.stopTarget = socketPositions.listen(connection.target, 'input', String(connection.targetInput), (position) => {
            mounted.end = position
            renderConnection(mounted, connection, onDetach)
          })
        }
      }
      if (context.data.start !== undefined) view.start = context.data.start
      if (context.data.end !== undefined) view.end = context.data.end
      renderConnection(view, connection, onDetach)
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

  /** Replaces what is drawn by a graph: its nodes in their columns, its links, the whole framed in the view. */
  async function draw(data: StoryGraphData): Promise<void> {
    if (disposed) return
    placing = true
    await Promise.all(editor.getConnections().map((connection) => editor.removeConnection(connection.id)))
    await Promise.all(editor.getNodes().map((node) => editor.removeNode(node.id)))
    const positions = arrangeGraph(data)
    const nodes = new Map(data.stories.map((story) => [story.id, new StoryNode(story)] as const))
    for (const node of nodes.values()) {
      if (disposed) return
      await editor.addNode(node)
      await area.translate(node.id, positions.get(node.id)!)
    }
    for (const link of data.links) await addLink(link, nodes)
    if (!disposed && !framed) await AreaExtensions.zoomAt(area, editor.getNodes())
    framed = true
    placing = false
  }

  /** Draws the link from the output port of a block to the node of the story it shows. */
  async function addLink(link: GraphLink, nodes: ReadonlyMap<string, StoryNode>): Promise<void> {
    const source = nodes.get(link.fromStoryId)
    const target = nodes.get(link.toStoryId)
    if (source === undefined || target === undefined || disposed) return
    const connection = new ClassicPreset.Connection(source, blockPortKey(link.blockId), target, 'in')
    connection.id = link.id
    await editor.addConnection(connection)
  }

  return {
    show: (data) => {
      queue = queue.then(() => draw(data))
      return queue
    },
    destroy: () => {
      if (disposed) return
      disposed = true
      connectionPlugin.drop()
      area.destroy()
    },
  }
}

type StoryNodeViewProps = Readonly<{ node: StoryNode; area: GraphArea; onOpen: (storyId: string) => void }>

/** Renders the node of a story: its name, which opens it, and one port for each block of the story. */
function StoryNodeView(handle: Handle<StoryNodeViewProps>) {
  return () => {
    const { node, area, onOpen } = handle.props
    const { story } = node
    return <article id={`story-graph-node-${story.id}`} className={`story-graph-node story-graph-node--${story.kind}${story.unused ? ' story-graph-node--unused' : ''}`}>
      <header id={`story-graph-node-header-${story.id}`} className="story-graph-node__header">
        {story.kind === 'story' && <GraphSocket
          area={area}
          nodeId={story.id}
          side="input"
          socketKey="in"
          title="Les blocs qui montrent cette story s'y relient"
        />}
        <span id={`story-graph-node-kind-${story.id}`} className="story-graph-node__kind">{story.kind === 'layout' ? 'LAYOUT' : 'STORY'}</span>
        <button
          id={`story-graph-node-open-${story.id}`}
          className="story-graph-node__open"
          type="button"
          title="Ouvrir cette story dans la scène"
          mix={[on('pointerdown', (event) => event.stopPropagation()), on('click', () => onOpen(story.id))]}
        >{story.label}</button>
      </header>
      {story.unused && <p id={`story-graph-node-note-${story.id}`} className="story-graph-node__note">Aucun bloc ne la montre.</p>}
      <ul id={`story-graph-node-blocks-${story.id}`} className="story-graph-node__blocks" aria-label={`Blocs de ${story.label}`}>
        {story.blocks.map((block) => <li key={block.id} id={`story-graph-block-${block.id}`} className="story-graph-node__block">
          <span id={`story-graph-block-label-${block.id}`} className="story-graph-node__block-label">{block.label}</span>
          <GraphSocket
            area={area}
            nodeId={story.id}
            side="output"
            socketKey={blockPortKey(block.id)}
            title={`${block.label} : tirer vers une story pour que ce bloc la montre`}
          />
        </li>)}
      </ul>
    </article>
  }
}

type GraphSocketProps = Readonly<{ area: GraphArea; nodeId: string; side: Side; socketKey: string; title: string }>

/** Publishes a port's DOM lifecycle to Rete, which follows its position to draw the links. */
function GraphSocket(handle: Handle<GraphSocketProps>) {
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
    const { nodeId, side, socketKey, title } = handle.props
    return <span
      id={`story-graph-socket-${nodeId}-${socketKey}`}
      className={`story-graph-socket story-graph-socket--${side}`}
      title={title}
      mix={[socketRef, on('pointerdown', (event) => event.stopPropagation())]}
    />
  }
}

/** Draws the arrowed SVG link of a connection in its Rete host element; clicking it removes it. */
function renderConnection(view: ConnectionViewState, connection: StoryConnection, onDetach: (blockId: string) => void): void {
  view.root.render(<ConnectionLine
    id={connection.id}
    start={view.start}
    end={view.end}
    isPseudo={connection.isPseudo === true}
    onRemove={() => onDetach(blockIdOfPort(String(connection.sourceOutput)))}
  />)
  view.root.flush()
}

type ConnectionLineProps = Readonly<{
  id: string
  start: { x: number; y: number } | null
  end: { x: number; y: number } | null
  /** True for the link the author is drawing, which follows the pointer and is not yet in the graph. */
  isPseudo: boolean
  onRemove: () => void
}>

/** Renders one arrowed link between two ports, once both are known. */
function ConnectionLine(handle: Handle<ConnectionLineProps>) {
  return () => {
    const { id, start, end, isPseudo, onRemove } = handle.props
    if (start === null || end === null) return null
    return <svg id={`story-graph-link-svg-${id}`} className="story-graph-link-svg" width="9999" height="9999" aria-label="Lien">
      <defs id={`story-graph-link-defs-${id}`}>
        <marker id={`story-graph-arrow-${id}`} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="strokeWidth">
          <path id={`story-graph-arrow-head-${id}`} d="M 1 1 L 9 5 L 1 9 z" className="story-graph-arrow-head" />
        </marker>
      </defs>
      <path
        id={`story-graph-link-path-${id}`}
        className={isPseudo ? 'story-graph-link story-graph-link--preview' : 'story-graph-link'}
        d={classicConnectionPath([start, end], 0.35)}
        marker-end={`url(#story-graph-arrow-${id})`}
        mix={[on('pointerdown', (event) => event.stopPropagation()), on('click', () => onRemove())]}
      />
    </svg>
  }
}
