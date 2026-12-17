import { Group,type Scene,type WebGLProgramParametersWithUniforms } from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { bayCity, bayST, baySide } from '../map/bayBridge'
import { gantries,signFaces } from './baySigns'
import { bayModel } from './bayModel'
import { BayBasin } from './bayBasin'
import type { WaterFinish } from './water'
import { island } from './bayIsland'
import { lining,luminaires } from './bayTunnel'
import { Structure } from './structure'
import { bridgeBed, eastSpan, suspension } from './baySteel'

export const breaks=[-553,-129,340,838,1275,1745,2180,2572,2912,3086,3250,3658,4148,4500,4890,5360,5770,6214]
const scale=WORLD_SIZE*Math.cos(bayCity.lat*Math.PI/180)
type Panel={island?:ReturnType<typeof island>;release?:()=>void;root:Group;start:number;end:number;parts:ReturnType<Structure['join']>}

/** Use the same depth compression as the surveyed skyline, but retain the
 * full lighting, sky reflection and travel shadows across the near span. */
function detail(shader:WebGLProgramParametersWithUniforms,clock:{value:number}){
  shader.uniforms.tideClock=clock
  shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
    #include <project_vertex>
    float d=length(mvPosition.xyz),r=max(0.,d-560.);
    gl_Position=projectionMatrix*vec4(mvPosition.xyz*min(1.,(560.+1000.*r/(r+1200.))/max(.01,d)),1.);
  `)
  shader.fragmentShader='uniform float tideClock;\n'+shader.fragmentShader
    .replace('totalEmissiveRadiance+=vFinish.x*diffuseColor.rgb*uFloodlights;',`
      totalEmissiveRadiance+=(vFinish.x>10.?vFinish.x-10.:max(0.,vFinish.x)*uFloodlights)*diffuseColor.rgb;
      if(vFinish.x<-.5){
        // White LED drops are fixed to individual north-facing hangers.
        float u=dot(vFramePos.xz,vec2(.6458,-.7635)), h=vFramePos.y;
        float wave=sin(.045*u-tideClock+sin(.28*h+tideClock*.28))*.37+.62;
        wave*=.76+.24*sin(.78*h-.4*tideClock+.09*u);
        float d=fract(h*1.28);
        float diode=mix(smoothstep(.22,.4,d)*(1.-smoothstep(.64,.82,d)),.36,smoothstep(.04,1.,fwidth(h)));
        totalEmissiveRadiance+=uFloodlights*vec3(2.04,2.34,2.76)*wave*diode;
      }`)
    .replace(/float haze=1\.-exp\(-\.19.*;/,`
      float moisture=max(0.,fogDensity-.00483);
      float haze=1.-exp(-max(0.,vFogDepth)*(.127*fogDensity+moisture*.79));
    `)
}

export class BaySpan {
  readonly root=new Group()
  private panels:Panel[]=[]
  private readonly signs=signFaces(this.root)
  private readonly remote=bayModel(this.root,breaks)
  private timer={value:0}
  readonly basin?:BayBasin
  constructor(scene:Scene,frame:LocalFrame,water?:WaterFinish){
    if(water)this.basin=new BayBasin(this.root,water)
    this.root.name='San Francisco–Oakland Bay Bridge'
    this.rebase(frame)
    scene.add(this.root)
  }
  rebase(frame:LocalFrame){
    const pos=frame.toLocal(bayCity.lon,bayCity.lat)
    const k=frame.tileSize(0)/scale
    this.root.position.set(pos.x,0,pos.z)
    this.root.scale.set(k,1,k)
  }
  private build(start:number,end:number) {
    const root=new Group()
    root.name=`Interstate 80 · ${start}–${end}`
    const b=new Structure()
    b.mirrorCutoff=8
    b.mirrorArea=8.5
    bridgeBed(b,start,end)
    gantries(b,start,end)
    if(start<2912)suspension(b,start,end)
    if(start===3658)eastSpan(b)
    if(start===2912)luminaires(b)
    const parts=b.join(root,false,s=>detail(s,this.timer),'bay-steel')
    this.root.add(root)
    const panel:Panel={root,start,end,parts}
    if(start===2912){panel.release=lining(root);panel.island=island(root)}
    this.panels.push(panel)
    return panel
  }
  /** Keep the near spans in full detail. One new distant section per
   * displayed frame avoids a burst of uploads on arrival or teleport. */
  update(dt:number,x:number,z:number,night:number,high:boolean) {
    const k=this.root.scale.x
    const {u,t}=bayST((x-this.root.position.x)/k,(z-this.root.position.z)/k)
    this.timer.value=(this.timer.value+dt*.39)%60000
    let mask=0,missing=Infinity,index=-1,closest=Infinity
    const lod=high?1250:780
    for(let i=0;i<breaks.length-1;i++){
      const start=breaks[i],end=breaks[i+1]
      const v=Math.max(start,Math.min(end,u))
      const d=Math.hypot(u-v,Math.min(Math.abs(t-baySide(v,'east')),Math.abs(t-baySide(v,'west'))))
      closest=Math.min(closest,d)
      let panel=this.panels.find(p=>p.start===start)
      if(!panel&&d<400)panel=this.build(start,end)
      if(panel) {
        panel.parts.light(night)
        panel.island?.update(this.timer.value,d,high)
        panel.parts.reduced(d>(high?604:310),d>(high?298:125))
        panel.root.visible=d<lod
        if(panel.root.visible)mask|=1<<i
        if(d>lod+380){
          panel.parts.dispose()
          panel.island?.dispose()
          panel.release?.()
          this.root.remove(panel.root)
          this.panels.splice(this.panels.indexOf(panel),1)
        }
      }else if(d<missing){missing=d;index=i}
    }
    if(missing<lod){
      const added=this.build(breaks[index],breaks[index+1])
      added.parts.reduced(true)
      added.parts.light(night)
      mask|=1<<index
    }
    this.remote.update(mask,night)
    this.signs.light(night)
    return 1-Math.min(1,Math.max(0,closest-95)/350)
  }
  dispose(){
    for(const p of this.panels){p.parts.dispose();p.island?.dispose();p.release?.()}
    this.basin?.dispose()
    this.remote.dispose()
    this.signs.dispose()
    this.panels.length=0
    this.root.clear()
    this.root.removeFromParent()
  }
}
