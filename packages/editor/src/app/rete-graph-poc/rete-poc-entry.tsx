import { createRoot } from 'remix/component'
import { ReteGraphPoc } from './rete-graph-poc'
import './rete-graph-poc.css'

/** Mounts the standalone Rete graph page with the Remix component runtime. */
const host = document.getElementById('rete-poc-app')

if (!(host instanceof HTMLElement)) throw new Error('The Rete POC host is missing.')

const root = createRoot(host)
root.render(<ReteGraphPoc />)
window.addEventListener('pagehide', () => root.dispose(), { once: true })
