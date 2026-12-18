/** The eye and the microphone share a stride phase. Each passing foot
 * excites a set of damped modes in the open steel deck. No samples are
 * streamed, no oscillators are left running between steps. */
export interface WalkSound {
  stride:number
  distance:number
  speed:number
  aim:number
}

const tau=2*Math.PI
function samples(ctx:AudioContext,length:number,synth:(t:number,noise:number)=>number){
  const hz=ctx.sampleRate
  const out=ctx.createBuffer(1,Math.round(length*hz),hz)
  let seed=25698
  const pcm=out.getChannelData(0)
  for(let i=0;i<pcm.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    pcm[i]=synth(i/hz,seed/2147483648-1)
  }
  return out
}
export function foot(ctx:AudioContext){
  let last=0,dust=0
  return samples(ctx,.38,(t,r)=>{
    const f=t*tau
    const grit=dust=(r-last)*.53+dust*.24
    last=r
    const heel=.53*Math.sin(f*107+2.9*Math.min(t*70,1))*Math.exp(-32*t)
    const metal=(Math.sin(f*261)+.6*Math.sin(f*347.8)+.26*Math.sin(f*722.3))*Math.exp(-18*t)
    const scrape=grit*(.26*Math.exp(-48*t)+.092*Math.exp(-((t-.053)**2)*972))
    return Math.min(1,t*669)*(heel+.079*metal+scrape)
  })
}

/** A narrow wavering call, followed by a shorter rising syllable. The
 * integral of pitch supplies phase, even at a low AudioContext rate. */
export function seabird(ctx:AudioContext){
  let angle=0,vibrato=0
  return samples(ctx,1.52,(t,r)=>{
    const syllable=t<.812
    const w=syllable?t/.779:(t-.812)/.677
    if(w>1)return 0
    vibrato=.865*vibrato+.135*r
    const contour=syllable?676+398*Math.sin(3.6*w):615+342*Math.sin(2.74*w)
    angle+=tau*(contour+23*Math.sin(64*t)+59*vibrato)/ctx.sampleRate
    const timbre=.39*Math.sin(angle)+.33*Math.sin(2*angle)+.081*Math.sin(3*angle)+.11*vibrato
    return timbre*Math.sin(Math.PI*w)**2*(syllable?1:.65)
  })
}

export function foreshore(ctx:AudioContext,noise:AudioBufferSourceNode,master:GainNode){
  const hits=new Set<AudioBufferSourceNode>()
  const levels=new Map<AudioBufferSourceNode,AudioNode[]>()
  let previous=-1,next=ctx.currentTime+6.4,last=-Infinity
  const sole=foot(ctx)
  let call:AudioBuffer|undefined
  const band=(frequency:number,Q:number)=>{
    const volume=ctx.createGain()
    const filter=ctx.createBiquadFilter()
    const pan=ctx.createStereoPanner?.()
    volume.gain.value=0
    filter.type='bandpass'
    filter.frequency.value=frequency
    filter.Q.value=Q
    noise.connect(filter)
    filter.connect(volume)
    volume.connect(pan??master)
    pan?.connect(master)
    return {
      level(db:number,hz:number,bearing:number,t:number){
        volume.gain.setTargetAtTime(db,t,.17)
        filter.frequency.setTargetAtTime(hz,t,.28)
        pan?.pan.setTargetAtTime(bearing,t,.28)
      },
      stop(){
        noise.disconnect(filter)
        filter.disconnect()
        volume.disconnect()
        pan?.disconnect()
      },
    }
  }
  const swell=band(194,.76),wash=band(1545,.88)
  function ended(voice:AudioBufferSourceNode){
    voice.onended=null
    for(const node of levels.get(voice)??[])node.disconnect()
    hits.delete(voice)
    levels.delete(voice)
  }
  function play(clip:AudioBuffer,level:number,rate:number,bearing:number){
    if(hits.size>=5)return
    const voice=ctx.createBufferSource(),g=ctx.createGain(),p=ctx.createStereoPanner?.()
    voice.buffer=clip
    voice.playbackRate.value=rate
    g.gain.value=level
    voice.connect(g)
    g.connect(p??master)
    if(p){p.pan.value=bearing;p.connect(master)}
    hits.add(voice)
    levels.set(voice,p?[voice,g,p]:[voice,g])
    voice.onended=()=>ended(voice)
    voice.start()
  }
  return {
    update(listener:WalkSound,rain:boolean){
      const t=ctx.currentTime
      const {stride,distance:d,speed,aim}=listener
      const which=Math.floor(stride+.26)
      const factor=Math.min(1,Math.abs(speed)/4)
      if(previous>=0&&which!==previous&&t-last>.135&&factor>.055){
        const right=which%2?1:-1
        play(sole,.084+.053*factor,1+.043*right+.063*factor+.021*Math.sin(which*20),right*.237)
        last=t
      }
      previous=which
      const openSea=Math.sin(Math.PI*d/696)**2
      const strong=(.53+.47*openSea)*(rain?1.36:1)
      const rollers=.5+.32*Math.sin(1.634*t)+.18*Math.sin(1.007*t+1.02)
      const foam=(.5+.32*Math.sin(1.634*t-1.28)+.18*Math.sin(1.007*t))**2
      const pan=Math.sin(aim)*.52
      swell.level(strong*(.198+.181*rollers),166+87*rollers,pan*.51,t)
      wash.level(strong*(.013+.049*foam),1117+1208*foam,pan,t)
      if(t>next){
        next=t+18.64+8.42*Math.sin(t*.143)
        call??=seabird(ctx)
        play(call,.012*strong,.967+.099*Math.sin(.79*t),Math.cos(aim+.46*t)*.56)
      }
    },
    dispose(){
      swell.stop()
      wash.stop()
      for(const hit of hits){hit.stop();ended(hit)}
    },
  }
}
