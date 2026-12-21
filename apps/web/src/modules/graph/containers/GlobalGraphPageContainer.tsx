import { GraphCanvasContainer } from './GraphCanvasContainer'
import '../graph.css'

/** Full-page global knowledge graph with no document topbar chrome. */
export function GlobalGraphPageContainer() {
  return (
    <section className="global-graph-page" aria-label="全部图谱">
      <GraphCanvasContainer scope="global" />
    </section>
  )
}
