import { createRoot, on, ref, type Handle, type VirtualRoot } from 'remix/component'
import { ClassicPreset, NodeEditor, Scope, type GetSchemes } from 'rete'
import { AreaExtensions, AreaPlugin, type Area2D, type RenderSignal } from 'rete-area-plugin'
import { ConnectionPlugin, Presets, type ConnectionExtra } from 'rete-connection-plugin'
import { classicConnectionPath, getDOMSocketPosition } from 'rete-render-utils'
import { arrangeGraph, type GraphPosition } from './arrange'
import { blockIdOfPort, blockPortKey, END_PORT_KEY, START_PORT_KEY, type GraphLink, type GraphStory, type GraphTimeLink, type StoryGraphData } from './graph-data'
import './story-graph.css'

type Side = 'input' | 'output'

/**
 * The node of a story: one input port when blocks can show it, one output port for each of its blocks, and, for a story
 * with a single instance, its time ports: the start of the instance in, its end out. The two kinds of port do not
 * connect to each other (placement is one socket, time another).
 */
class StoryNode extends ClassicPreset.Node<Record<string, ClassicPreset.Socket>, Record<string, ClassicPreset.Socket>> {
  readonly story: GraphStory

  constructor(story: GraphStory) {
    super(story.label)
    this.story = story
    this.id = story.id
    const socket = new ClassicPreset.Socket('story')
    const timeSocket = new ClassicPreset.Socket('time')
    this.addInput('in', new ClassicPreset.Input(socket, 'Montrée par un bloc', true))
    for (const block of story.blocks) this.addOutput(blockPortKey(block.id), new ClassicPreset.Output(socket, block.label, false))
    if (story.timed) {
      this.addInput(START_PORT_KEY, new ClassicPreset.Input(timeSocket, 'Début', false))
      this.addOutput(END_PORT_KEY, new ClassicPreset.Output(timeSocket, 'Fin', true))
    }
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
  /** The author joins the end of a story to the start of another (a story starts when the other ends). */
  onLinkTime: (fromStoryId: string, toStoryId: string) => void
  /** The author removes the time link that gives a story its start. */
  onUnlinkTime: (toStoryId: string) => void
  /** The author moved a node: the host keeps the place, and gives it back with the next graph. */
  onMove: (storyId: string, position: GraphPosition) => void
}>

/** The graph drawn in a host element: it takes a whole graph at a time. */
type StoryGraph = Readonly<{
  show: (data: StoryGraphData, places: ReadonlyMap<string, GraphPosition>) => Promise<void>
  destroy: () => void
}>

type StoryGraphViewProps = StoryGraphActions & Readonly<{
  graph: StoryGraphData
  /** The places the author gave to nodes (by story id); a node without one is put by the arrangement. */
  places: ReadonlyMap<string, GraphPosition>
}>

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
      onLinkTime: (fromStoryId, toStoryId) => handle.props.onLinkTime(fromStoryId, toStoryId),
      onUnlinkTime: (toStoryId) => handle.props.onUnlinkTime(toStoryId),
      onMove: (storyId, position) => handle.props.onMove(storyId, position),
    })
    graph = mounted
    shownKey = JSON.stringify(handle.props.graph)
    void mounted.show(handle.props.graph, handle.props.places)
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
      void graph.show(handle.props.graph, handle.props.places)
    }
    return <div id="story-graph-canvas" className="story-graph-canvas" mix={hostRef} />
  }
}

/** Connects Rete's area signals to Remix roots, and draws the graph it is given. */
function createStoryGraph(host: HTMLElement, actions: StoryGraphActions): StoryGraph {
  const { onOpen, onAttach, onLinkTime, onMove } = actions
  const editor = new NodeEditor<GraphSchemes>()
  const area: GraphArea = new AreaPlugin<GraphSchemes, SocketRenderSignal>(host)
  const connectionPlugin = new ConnectionPlugin<GraphSchemes, GraphAreaSignals>()
  connectionPlugin.addPreset(Presets.classic.setup())
  // A link ends on the centre of its port, not 12 px away from it (Rete's default): the link connects to the block.
  const socketPositions = getDOMSocketPosition<GraphSchemes, GraphAreaSignals>({ offset: (position) => position })
  const positionScope = new Scope<never, [GraphAreaSignals]>('story-graph-socket-positions')
  const nodeRoots = new Map<HTMLElement, VirtualRoot>()
  const connectionViews = new Map<HTMLElement, ConnectionViewState>()
  // The author moves the nodes, and changes neither the nodes nor the links: only the graph does, while it is shown.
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
    if (context.type === 'nodetranslated' && !placing) onMove(context.data.id, context.data.position)
    return context
  })

  // A link drawn by the author is reported, not kept: it appears when the document holds it.
  editor.addPipe((context) => {
    if (placing) return context
    if (context.type === 'connectioncreate') {
      const { sourceOutput, targetInput, source, target } = context.data
      if (sourceOutput === END_PORT_KEY && targetInput === START_PORT_KEY) onLinkTime(source, target)
      else if (sourceOutput !== END_PORT_KEY && targetInput === 'in') onAttach(blockIdOfPort(String(sourceOutput)), target)
      return undefined
    }
    return context.type === 'connectionremove' ? undefined : context
  })

  area.addPipe(async (context) => {
    if (context.type === 'render' && context.data.type === 'node') {
      const { element, payload: node } = context.data
      // The links run under the blocks: a link never crosses what a block shows.
      element.style.zIndex = '2'
      const root = nodeRoots.get(element) ?? createRoot(element)
      nodeRoots.set(element, root)
      root.render(<StoryNodeView node={node} area={area} onOpen={onOpen} />)
      root.flush()
      await area.emit({ type: 'rendered', data: { element, type: 'node', payload: node } })
    }

    if (context.type === 'render' && context.data.type === 'connection') {
      const { element, payload: connection } = context.data
      element.style.zIndex = '1'
      let view = connectionViews.get(element)
      if (view === undefined) {
        view = { root: createRoot(element), start: null, end: null, stopSource: () => {}, stopTarget: () => {} }
        connectionViews.set(element, view)
        const mounted = view
        // The link being drawn has no node at one end: that end follows the pointer, given with the render signal.
        if (connection.source !== '') {
          mounted.stopSource = socketPositions.listen(connection.source, 'output', String(connection.sourceOutput), (position) => {
            mounted.start = position
            renderConnection(mounted, connection, actions)
          })
        }
        if (connection.target !== '') {
          mounted.stopTarget = socketPositions.listen(connection.target, 'input', String(connection.targetInput), (position) => {
            mounted.end = position
            renderConnection(mounted, connection, actions)
          })
        }
      }
      if (context.data.start !== undefined) view.start = context.data.start
      if (context.data.end !== undefined) view.end = context.data.end
      renderConnection(view, connection, actions)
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
  async function draw(data: StoryGraphData, places: ReadonlyMap<string, GraphPosition>): Promise<void> {
    if (disposed) return
    placing = true
    await Promise.all(editor.getConnections().map((connection) => editor.removeConnection(connection.id)))
    await Promise.all(editor.getNodes().map((node) => editor.removeNode(node.id)))
    const arranged = arrangeGraph(data)
    const nodes = new Map(data.stories.map((story) => [story.id, new StoryNode(story)] as const))
    for (const node of nodes.values()) {
      if (disposed) return
      await editor.addNode(node)
      await area.translate(node.id, places.get(node.id) ?? arranged.get(node.id)!)
    }
    for (const link of data.links) await addLink(link, nodes)
    for (const link of data.timeLinks) await addTimeLink(link, nodes)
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

  /** Draws the time link from the end port of a story to its start port. */
  async function addTimeLink(link: GraphTimeLink, nodes: ReadonlyMap<string, StoryNode>): Promise<void> {
    const source = nodes.get(link.fromStoryId)
    const target = nodes.get(link.toStoryId)
    if (source === undefined || target === undefined || disposed) return
    const connection = new ClassicPreset.Connection(source, END_PORT_KEY, target, START_PORT_KEY)
    connection.id = link.id
    await editor.addConnection(connection)
  }

  return {
    show: (data, places) => {
      queue = queue.then(() => draw(data, places))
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
    return <article id={`story-graph-node-${story.id}`} className={`story-graph-node${story.unused ? ' story-graph-node--unused' : ''}`}>
      <header id={`story-graph-node-header-${story.id}`} className="story-graph-node__header">
        <GraphSocket
          area={area}
          nodeId={story.id}
          side="input"
          socketKey="in"
          title="Les blocs qui montrent cette story s'y relient"
        />
        <span id={`story-graph-node-kind-${story.id}`} className="story-graph-node__kind">STORY</span>
        <button
          id={`story-graph-node-open-${story.id}`}
          className="story-graph-node__open"
          type="button"
          title="Ouvrir cette story dans la scène"
          mix={[on('pointerdown', (event) => event.stopPropagation()), on('click', () => onOpen(story.id))]}
        >{story.label}</button>
      </header>
      {story.timed && <div id={`story-graph-node-times-${story.id}`} className="story-graph-node__times">
        <GraphSocket area={area} nodeId={story.id} side="input" socketKey={START_PORT_KEY} title="Début de la story : relier la fin d'une autre story pour que celle-ci démarre à ce moment" />
        <GraphSocket area={area} nodeId={story.id} side="output" socketKey={END_PORT_KEY} title="Fin de la story : tirer vers le début d'une autre story pour qu'elle démarre à ce moment" />
      </div>}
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
      className={`story-graph-socket story-graph-socket--${side}${socketKey === START_PORT_KEY ? ' story-graph-socket--start' : ''}${socketKey === END_PORT_KEY ? ' story-graph-socket--end' : ''}`}
      title={title}
      mix={[socketRef, on('pointerdown', (event) => event.stopPropagation())]}
    />
  }
}

/** Draws the arrowed SVG link of a connection in its Rete host element; clicking it removes it. */
function renderConnection(view: ConnectionViewState, connection: StoryConnection, { onDetach, onUnlinkTime }: StoryGraphActions): void {
  const timed = connection.sourceOutput === END_PORT_KEY
  view.root.render(<ConnectionLine
    id={connection.id}
    start={view.start}
    end={view.end}
    isPseudo={connection.isPseudo === true}
    timed={timed}
    onRemove={() => timed ? onUnlinkTime(connection.target) : onDetach(blockIdOfPort(String(connection.sourceOutput)))}
  />)
  view.root.flush()
}

type ConnectionLineProps = Readonly<{
  id: string
  start: { x: number; y: number } | null
  end: { x: number; y: number } | null
  /** True for the link the author is drawing, which follows the pointer and is not yet in the graph. */
  isPseudo: boolean
  /** True for a time link (the end of a story starts another), drawn apart from the placement links. */
  timed: boolean
  onRemove: () => void
}>

/** Renders one arrowed link between two ports, once both are known. */
function ConnectionLine(handle: Handle<ConnectionLineProps>) {
  return () => {
    const { id, start, end, isPseudo, timed, onRemove } = handle.props
    if (start === null || end === null) return null
    return <svg id={`story-graph-link-svg-${id}`} className="story-graph-link-svg" width="9999" height="9999" aria-label="Lien">
      <defs id={`story-graph-link-defs-${id}`}>
        <marker id={`story-graph-arrow-${id}`} markerWidth="9" markerHeight="9" refX="9" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
          <path id={`story-graph-arrow-head-${id}`} d="M 0 0 L 9 4.5 L 0 9 z" className={`story-graph-arrow-head${timed ? ' story-graph-arrow-head--time' : ''}`} />
        </marker>
      </defs>
      <path
        id={`story-graph-link-path-${id}`}
        className={`story-graph-link${timed ? ' story-graph-link--time' : ''}${isPseudo ? ' story-graph-link--preview' : ''}`}
        d={classicConnectionPath([start, end], 0.35)}
        marker-end={timed ? undefined : `url(#story-graph-arrow-${id})`}
        mix={[on('pointerdown', (event) => event.stopPropagation()), on('click', () => onRemove())]}
      />
    </svg>
  }
}
