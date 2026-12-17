import { plan, type Plan } from '../game/itinerary'
self.onmessage = ({data}:{data:Plan}) => {
  try { self.postMessage(plan(data)) }
  catch { self.postMessage(null) }
}
