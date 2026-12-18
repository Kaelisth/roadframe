import { foreshore,type WalkSound } from './foreshore'
import { paddock } from './paddock'
import type { Race } from '../game/race'
import type { Driver } from '../game/session'
import {engineNote,type TachReading} from '../vehicle/gearbox'
export {engineNote} from '../vehicle/gearbox'

function makeNoise(ctx: AudioContext, drops: boolean) {
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 2.7), ctx.sampleRate)
  let seed = drops ? 21701 : 5953
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const decay = Math.exp(-1 / (ctx.sampleRate * .0037))
  for (let channel = 0; channel < 2; channel++) {
    const samples = buffer.getChannelData(channel)
    let splash = 0
    for (let i = 0; i < samples.length; i++) {
      if (drops) splash = random() < 170 / ctx.sampleRate ? .1 + .8 * random() : splash * decay
      samples[i] = (2 * random() - 1) * (drops ? .14 + splash : .85)
    }
  }
  return buffer
}

function gain(ctx: AudioContext, value: number, output: AudioNode) {
  const node = ctx.createGain()
  node.gain.value = value
  node.connect(output)
  return node
}

function filtered(ctx: AudioContext, type: BiquadFilterType, hz: number, resonance: number, output: AudioNode) {
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = hz
  filter.Q.value = resonance
  filter.connect(output)
  return filter
}

function makeGraph(ctx: AudioContext) {
  const master = gain(ctx, 0, ctx.destination)
  const exhaust = gain(ctx, .095, master)
  const tone = filtered(ctx, 'lowpass', 360, .65, exhaust)
  const crank = ctx.createOscillator(), sub = ctx.createOscillator()
  crank.type = 'sawtooth'
  sub.type = 'triangle'
  crank.frequency.value = 27
  sub.frequency.value = 13.6
  const body = gain(ctx, .44, tone)
  crank.connect(tone)
  sub.connect(body)

  const wind = gain(ctx, 0, master), rubber = gain(ctx, 0, master), rain = gain(ctx, 0, master)
  const airflow = filtered(ctx, 'bandpass', 650, .48, wind)
  const scrub = filtered(ctx, 'bandpass', 1420, 1.9, rubber)
  const patter = filtered(ctx, 'highpass', 1600, .57, rain)
  const noise = ctx.createBufferSource(), drops = ctx.createBufferSource()
  noise.buffer = makeNoise(ctx, false)
  drops.buffer = makeNoise(ctx, true)
  noise.loop = drops.loop = true
  noise.connect(airflow)
  noise.connect(scrub)
  drops.connect(patter)
  // First reflections from about 10 m to each wall. Two damped,
  // slightly unequal paths spread out the harmonic comb. No audio
  // files, extra oscillators, feedback loop or unbounded delay tail.
  const echo=gain(ctx,0,master)
  const surfaces:AudioNode[]=[]
  if(ctx.createDelay){
    for(const [seconds,frequency] of [[.052,1830],[.091,1085]]){
      const filter=filtered(ctx,'lowpass',frequency,.62,echo)
      const delay=ctx.createDelay(.14)
      delay.delayTime.value=seconds
      exhaust.connect(delay)
      rubber.connect(delay)
      delay.connect(filter)
      surfaces.push(delay,filter)
    }
  }
  const sources = [crank, sub, noise, drops]
  for (const source of sources) source.start()
  return { master, noise, echo, exhaust, tone, crank, sub, wind, airflow, rubber, scrub, rain,
    stop() {
      for (const source of sources) { source.stop(); source.disconnect() }
      for (const node of [body, tone, exhaust, wind, airflow, rubber, scrub, rain, patter, echo, ...surfaces, master]) node.disconnect()
      noise.buffer = drops.buffer = null
    },
  }
}

/** One graph per engine, created only by the player's audio gesture. */
export class EngineAudio {
  private context?: AudioContext
  private waves?:ReturnType<typeof foreshore>
  private competition?:ReturnType<typeof paddock>
  private graph?: ReturnType<typeof makeGraph>
  private active = false
  private disposed = false
  private rev = 0
  private gear = 0
  private lastUpdate = -Infinity
  private paused = false
  private suspendTimer?: ReturnType<typeof setTimeout>
  private closing?: Promise<void>

  race(event?:Race,driver?:Driver) {
    if(!this.active || !event || !driver || event.finished){
      this.competition?.dispose()
      this.competition=undefined
      return
    }
    if(!this.context || !this.graph || this.context.state!=='running' || this.paused)return
    this.competition??=paddock(this.context,this.graph.master)
    this.competition.update(event,driver)
  }

  get enabled() { return this.active }

  private readonly volume = () => {
    if (this.context && this.graph) {
      const audible = this.active && !this.paused && !document.hidden
      this.graph.master.gain.setTargetAtTime(audible ? .72 : 0, this.context.currentTime, .025)
    }
  }

  async setEnabled(enabled: boolean): Promise<boolean> {
    if (this.disposed) return false
    const rev = ++this.rev
    clearTimeout(this.suspendTimer)
    this.active = enabled
    if (!enabled) {
      this.waves?.dispose()
      this.waves=undefined
      this.volume()
      this.suspendTimer = setTimeout(() => {
        if (!this.active && this.context?.state === 'running') void this.context.suspend().catch(() => {})
      }, 120)
      return false
    }

    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' })
        this.graph = makeGraph(this.context)
        document.addEventListener('visibilitychange', this.volume)
      }
      // Called in the click/keydown stack, before any asynchronous work.
      if (this.context.state !== 'running') await this.context.resume()
      if (this.rev === rev) { this.lastUpdate = -Infinity; this.volume() }
    } catch {
      if (this.rev === rev) {
        this.active = false
        if (!this.graph && this.context) {
          void this.context.close().catch(() => {})
          this.context = undefined
        }
      }
    }
    return this.active
  }

  update(speed: number, throttle: number, handbrake: boolean, raining: boolean, paused: boolean, voice=1, reading?:TachReading, exposure?:{shelter:number;tunnel:number},walk?:WalkSound) {
    if (this.paused !== paused) { this.paused = paused; this.volume() }
    if(!walk&&this.waves){this.waves.dispose();this.waves=undefined}
    const ctx = this.context, g = this.graph
    if (!ctx || !g || !this.active || paused || ctx.state !== 'running') return
    const now = ctx.currentTime
    if (now - this.lastUpdate < 1 / 30) return
    this.lastUpdate = now
    if(walk){
      if(!this.waves){
        for(const node of [g.exhaust,g.wind,g.rubber,g.echo])node.gain.setTargetAtTime(0,now,.126)
        this.waves=foreshore(ctx,g.noise,g.master)
      }
      this.waves.update(walk,raining)
      g.rain.gain.setTargetAtTime(raining?.09:0,now,.3)
      return
    }
    const load = Math.min(1, Math.abs(throttle))*(reading?.coupling??1)
    const air=Math.abs(speed)*3.6
    const v=.81*Math.min(1,air/120)+.33*Math.min(1,air/332)
    const note = reading??engineNote(speed, load, this.gear)
    this.gear = note.gear
    // A four-stroke V12 fires six times per turn. Split the exhaust
    // between that high order and the lower second order from the banks.
    const f6=reading?.model==='f6',v12=reading?.model==='vx',sport=f6||v12
    const shaft=note.rpm/60
    g.crank.frequency.setTargetAtTime(shaft*(v12?6:f6?3:2*voice),now,sport?.029:.085)
    g.sub.frequency.setTargetAtTime(shaft*1.003*(v12?2:f6?1:voice),now,sport?.045:.11)
    const intake=v12?235+shaft*(6.14+6.8*load)+290*load:
      f6?242+shaft*(4.72+6.4*load)+415*load:185+.14*note.rpm*voice+350*load
    g.tone.frequency.setTargetAtTime(intake,now,sport?.034:.11)
    const level=sport?.056+.049*load+.009*v:.088+.055*load+.018*v
    const gain=v12?.9*level:level
    g.exhaust.gain.setTargetAtTime(sport?gain*(.54+.46*(reading?.coupling??1)):gain,now,sport?.023:.08)
    g.airflow.frequency.setTargetAtTime(380 + 1230 * v, now, .22)
    const shelter=exposure?.shelter??0,tunnel=exposure?.tunnel??0
    g.echo.gain.setTargetAtTime(.108*shelter+.194*tunnel,now,.136)
    g.wind.gain.setTargetAtTime((voice<1?.274:.19) * v * v * (1-.27*shelter), now, .22)
    g.scrub.frequency.setTargetAtTime(1450 + 710 * v, now, .10)
    g.rubber.gain.setTargetAtTime(handbrake ? Math.min(.12, v * .42) : 0, now, .055)
    g.rain.gain.setTargetAtTime(raining ? .105*(1-.96*shelter) : 0, now, .3)
  }

  dispose(): Promise<void> {
    if (this.disposed) return this.closing ?? Promise.resolve()
    this.disposed = true
    this.active = false
    this.rev++
    clearTimeout(this.suspendTimer)
    document.removeEventListener('visibilitychange', this.volume)
    this.competition?.dispose()
    this.competition=undefined
    this.waves?.dispose()
    this.waves=undefined
    this.graph?.stop()
    this.graph = undefined
    const ctx = this.context
    this.context = undefined
    if (ctx && ctx.state !== 'closed') this.closing = ctx.close().catch(() => {})
    return this.closing ?? Promise.resolve()
  }
}
