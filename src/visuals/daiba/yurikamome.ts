import {
  DynamicDrawUsage, Frustum, type Group, type Camera, InstancedBufferAttribute, InstancedMesh,
  Matrix4, Object3D, Sphere, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three'
import { type Ribbon } from '../../map/daiba'
import { Sheets,coating,type Point } from '../harbour/fabric'
import { signs } from '../structure'
import { gauge,metro,platforms } from './transit'

const length=8.75
const coaches=6
const ivory=0xf5f6f3,porcelain=0xd5dfe0,slate=0x596d77,ebony=0x182833,bronze=0x484649,amber=0xffaf2e
const marine=0x075075,cyan=0x27a9bd,glass=0x296181
const stock=()=>{
  const b=new Sheets(2350)
  function box(x:number,y:number,z:number,w:number,h:number,l:number,tint:number,mode=0,id=0){
    const v=(i:number,j:number,k:number):Point=>[x+w*i*.5,y+h*j*.5,z+l*k*.5]
    for(const k of signs){
      b.quad(v(k,-1,-k),v(k,1,-k),v(k,1,k),v(k,-1,k),tint,mode,id)
      b.quad(v(-k,-1,k),v(-k,1,k),v(k,1,k),v(k,-1,k),tint,mode,id)
      b.quad(v(-1,k,-k),v(-1,k,k),v(1,k,k),v(1,k,-k),tint,mode,id)
    }
  }
  // Faceted weather shell, cant rail, swept cab glazing and separate
  // roof packs. The sill is level with the island platform.
  const contour=[
    [.639,1.01,4.008,slate],[.899,1.183,4.104,porcelain],[1.336,1.209,4.136,marine],
    [1.483,1.219,4.149,cyan],[1.571,1.222,4.155,ivory],[2.994,1.225,4.009,ivory],
    [3.082,1.186,3.998,marine],[3.173,1.121,3.979,porcelain],[3.231,.964,3.968,ivory],
  ]
  const corner=(i:number,j:number,k:number):Point=>[contour[k][1]*i,contour[k][0],contour[k][2]*j]
  for(const j of signs){
    for(let k=1;k<contour.length;k++){
      const c=contour[k-1][3]
      b.quad(corner(j,-1,k-1),corner(j,-1,k),corner(j,1,k),corner(j,1,k-1),c,0,0,1,1,0,0,k<3?.74:.97)
      b.quad(corner(-1,j,k-1),corner(-1,j,k),corner(1,j,k),corner(1,j,k-1),k===5?ebony:c)
    }
    const k=j>0?8:0
    b.quad(corner(-1,-1,k),corner(-1,1,k),corner(1,1,k),corner(1,-1,k),j===1?ivory:ebony)
    box(0,1.081,j*4.124,2.051,.225,.099,marine)
    box(0,1.873,j*4.164,.857,.134,.071,cyan)
    box(0,1.366,j*4.159,1.963,.131,.088,cyan)
    box(0,2.886,j*4.063,1.287,.114,.063,amber,5,j)
    box(0,.666,j*4.077,1.558,.197,.198,ebony)
    for(const k of signs){
      const x=.518*k
      b.quad([x-.49,1.868,4.142*j],[x-.49,2.758,4.077*j],[x+.49,2.758,4.077*j],[x+.49,1.868,4.142*j],glass,1)
      box(.897*k,1.581,4.155*j,.371,.161,.065,ebony)
      box(.897*k,1.587,4.203*j,.293,.074,.038,0xcdf1ff,2,j)
      box(k*1.111,1.16,j*4.125,.123,.279,.039,ivory)
    }
    box(0,.564,j*2.842,2.12,.362,1.27,slate)
    box(0,3.345,j*1.691,1.688,.234,1.976,0xa8b3b7)
    box(0,3.488,j*1.691,1.519,.068,1.808,slate)
    for(let k=-3;k<=3;k++)box(0,3.541,j*1.691+k*.239,1.466,.067,.146,porcelain)
    for(const k of signs){
      const z=j*2.842+k*.337
      const at=(x:number,t:number):Point=>[x,.343+.344*Math.cos(t),z+.344*Math.sin(t)]
      for(let i=0;i<10;i++){
        const a=i*Math.PI/5,e=(i+1)*Math.PI/5
        for(const s of signs)b.quad(at(.667*s,a),at(.667*s,e),at(1.067*s,e),at(1.067*s,a),ebony)
      }
      box(1.091*k,.456,z,.066,.355,.358,bronze)
    }

    const pane=(y:number,z:number,w:number,h:number,l:number,c:number,mode=0,id=0,x=1.244)=>
      box(j*x,y,z,w,h,l,c,mode,id)
    pane(2.311,0,.034,1.297,7.967,ebony)
    pane(.994,0,.052,.077,8.24,slate)
    pane(1.335,0,.053,.172,8.213,cyan)
    for(let k=-2;k<=2;k++){
      const outer=Math.abs(k)===2
      const z=outer?k*1.749:k*.923
      const l=outer?.778:.891
      pane(2.261,z,.031,1.005,l,glass,1,0,1.268)
      pane(2.652,z,.042,.033,l,slate,0,0,1.289)
    }
    for(const k of signs){
      const z=2.256*k
      pane(2.029,z,.041,2.133,1.551,slate,0,0,1.266)
      pane(2.09,z,.052,1.892,1.392,ebony,7,0,1.285)
      pane(2.953,z,.055,.055,1.297,amber,6,0,1.315)
      for(const f of signs){
        const door=z+.354*f
        const tag=f*(j===1?1:2)
        pane(2.026,door,.043,1.867,.675,ivory,3,tag,1.321)
        pane(2.294,door,.028,.978,.527,glass,4,tag,1.352)
        pane(1.356,door,.055,.113,.656,cyan,3,tag,1.344)
        pane(1.486,door,.055,.116,.657,marine,3,tag,1.344)
      }
    }
  }
  box(0,.403,0,2.075,.56,3.184,0x414b55)
  for(let j=-2;j<=2;j++)box(0,.402,j*.65,2.105,.321,.445,slate)
  box(0,.399,0,.368,.353,8.847,ebony)
  return b.geometry()
}

function saloon(s:WebGLProgramParametersWithUniforms){
  const vary='flat varying vec3 vCoach;'
  s.vertexShader=`attribute vec3 train; ${vary}
    ${s.vertexShader}`.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vCoach=train;
      // Open only the platform side. Local +X faces the centre
      // for a train moving along the left-hand running line.
      if((stock.z==3.||stock.z==4.)&&abs(stock.w)>1.5)transformed.z+=sign(stock.w)*train.y*.639;
    `)
  s.fragmentShader=vary+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    float paint=vAlloy.x;
    if(paint==1.||paint==4.){
      float rail=step(.033,abs(fract(vDistrict.z*1.48)-.5));
      float u=vDistrict.z*1.876+vCoach.z;
      float shuffle=fract(floor(u)*17.714);
      vec2 head=vec2((fract(u)-.5)*2.9,(vDistrict.y-2.28-shuffle*.28)*4.79);
      float rider=step(.379,shuffle)*max(1.-smoothstep(.39,.55,length(head)),1.-smoothstep(2.14,2.29,vDistrict.y));
      float shade=rail*(.97-.82*rider);
      float lip=smoothstep(2.61,2.723,vDistrict.y);
      vec3 dark=mix(vec3(.041,.086,.122),vec3(.271,.462,.623),lip);
      vec3 white=vec3(.81,.824,.702)*shade*(.486+.89*lip);
      diffuseColor.rgb=mix(dark,white,.36+.58*marquee);
      totalEmissiveRadiance+=white*(.16+.376*marquee);
    }else if(paint==2.){
      if(vAlloy.y==1.&&vCoach.x==1.)totalEmissiveRadiance+=vec3(3.5,3.67,3.9);
      else if(vAlloy.y==-1.&&vCoach.x==-1.)totalEmissiveRadiance+=vec3(2.5,.032,.014);
      else diffuseColor.rgb=vec3(.063);
    }else if(paint==5.||paint==6.){
      if((paint==5.&&vAlloy.y==vCoach.x)||(paint==6.&&vCoach.y>.01))
        totalEmissiveRadiance+=diffuseColor.rgb*1.765;
      else diffuseColor.rgb=vec3(.039);
    }
  `)
}

const cruise=16.667,accel=1.103,dwell=16
const ramp=(a:number)=>Math.min(1,Math.max(0,a))

/** A train centre follows a trapezoidal velocity diagram. On short
 * approaches there is no cruise phase. A complete stop is mandatory
 * before the platform doors can release. */
export function schedule(line:Ribbon,sign:number){
  const visits=[34,...platforms.map(p=>line.station(p.u)),line.length-34]
  if(sign<0)visits.reverse()
  const legs=visits.slice(1).map((to,i)=>{
    const from=visits[i],d=Math.abs(to-from)
    const v=Math.min(cruise,Math.sqrt(d*accel))
    const run=d/v+v/accel
    return {from,to,v,run}
  })
  let time=0,centre=0
  for(const leg of legs){
    const s=line.station(0)
    if((s-leg.from)*(s-leg.to)<0)centre=time+Math.abs(s-leg.from)/leg.v+leg.v*.5/accel
    time+=leg.run+dwell
  }
  function at(seconds:number){
    let t=((seconds%time)+time)%time
    for(const {from,to,v,run} of legs){
      if(t>=run+dwell){t-=run+dwell;continue}
      if(t>=run){
        const k=ramp((Math.min(t-run,dwell-t+run)-1.55)*.77)
        return {s:to,speed:0,doors:k*k*(3-2*k)}
      }
      const speed=Math.min(v,accel*t,accel*(run-t))
      const s=t<v/accel?from+sign*accel*.5*t*t:
        run-t<v/accel?to-sign*accel*.5*(run-t)**2:from+sign*v*(t-.5*v/accel)
      return {s,speed,doors:0}
    }
    return {s:visits[0],speed:0,doors:0}
  }
  return {at,time,centre,legs}
}
const frequency=7
const capacity=frequency*2*coaches
const position=(line:Ribbon,s:number,sign:number)=>{
  const p=line.at(s)
  const dist=-sign*gauge(p.u)
  return {x:p.x-p.tz*dist,y:p.y,z:p.z+p.tx*dist}
}

export class Yurikamome{
  private line=metro()
  private diagrams=signs.map(sign=>({sign,...schedule(this.line,sign)}))
  private poses=Array.from({length:capacity},()=>({pose:new Object3D(),end:0,doors:0,id:0}))
  private visible=new Frustum()
  private segment=new Sphere(new Vector3(),5.69)
  private vp=new Matrix4()
  private eye=new Vector3()
  private data=new InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(DynamicDrawUsage)
  private train:InstancedMesh
  private elapsed=0
  private count=0
  private range=930
  constructor(private readonly root:Group,night:{value:number}){
    const geometry=stock()
    const body=coating('Yurikamome · automated guideway transit',night,saloon,true)
    geometry.setAttribute('train',this.data)
    this.train=new InstancedMesh(geometry,body,capacity)
    this.train.name='Yurikamome · 6-car sets'
    this.train.layers.enable(1)
    this.train.instanceMatrix.setUsage(DynamicDrawUsage)
    this.train.frustumCulled=false
    this.train.count=0
    this.train.receiveShadow=true
    root.add(this.train)
  }
  update(dt:number,fine:boolean){
    this.elapsed+=dt
    this.range=fine?860:474
    this.count=0
    for(const {sign,time,centre,at} of this.diagrams){
      for(let i=0;i<frequency;i++){
        const t=((this.elapsed+centre+i*time/frequency-(sign>0?23:11))%time+time)%time
        // A terminal recovery happens only beyond the six stations.
        if(t>=time-dwell)continue
        const train=at(t)
        const scale=ramp(Math.min(t,time-dwell-t)*.219)
        for(let j=0;j<coaches;j++){
          const s=train.s+sign*(2.5-j)*length
          // Fit each body to two separate bogie positions instead of
          // rotating the whole consist at the tangent of its locomotive.
          const a=position(this.line,s-sign*2.83,sign),b=position(this.line,s+sign*2.83,sign)
          const dx=b.x-a.x,dz=b.z-a.z
          const row=this.poses[this.count++],o=row.pose
          row.id=i*6+j
          row.end=j===0?1:j===coaches-1?-1:0
          row.doors=train.doors
          o.position.set((a.x+b.x)*.5,(a.y+b.y)*.5,(a.z+b.z)*.5)
          o.rotation.set(-Math.atan2(b.y-a.y,Math.hypot(dx,dz)),Math.atan2(dx,dz),0,'YXZ')
          o.scale.setScalar(Math.max(.001,scale))
          o.updateMatrix()
        }
      }
    }
  }
  prepareView(camera:Camera){
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(this.root.matrixWorld)
    this.visible.setFromProjectionMatrix(this.vp)
    this.vp.copy(this.root.matrixWorld).invert()
    this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.vp)
    const cap=camera.layers.isEnabled(0)?this.range:291
    let n=0
    for(let i=0;i<this.count;i++){
      const {pose,end,doors,id}=this.poses[i]
      if(this.eye.distanceToSquared(pose.position)>cap*cap)continue
      this.segment.center.copy(pose.position)
      if(!this.visible.intersectsSphere(this.segment))continue
      this.train.setMatrixAt(n,pose.matrix)
      this.data.setXYZ(n++,end,doors,id)
    }
    this.train.count=n
    if(n)this.train.instanceMatrix.needsUpdate=this.data.needsUpdate=true
  }
  dispose(){
    this.train.removeFromParent()
    this.train.geometry.dispose()
    if(!Array.isArray(this.train.material))this.train.material.dispose()
    this.train.dispose()
  }
}
