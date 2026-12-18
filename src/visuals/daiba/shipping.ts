import {
  Frustum, type Group, type Camera, Matrix4, Sphere, Vector3, Vector4,
  type WebGLProgramParametersWithUniforms,
} from 'three'
import { coating,mount,random,Sheets,type Point } from '../harbour/fabric'
import { signs } from '../structure'

/** Working traffic in the main channel below the Rainbow span and in
 * the quieter Harumi basin. Each pair of straight runs is joined by a
 * semicircle with continuous tangent. Stay inside the OSM water rings. */
export const fairways=[
  {x:9,near:-1300,far:1350,r:102,speed:5.3},
  {x:-9,near:-1367,far:1600,r:175,speed:8.62},
  {x:553,near:-930,far:-266,r:235,speed:6.83},
]
export const ships=[
  {lane:0,lead:1051,length:89,width:15.4},
  {lane:0,lead:3506,length:89,width:15.4},
  {lane:1,lead:1662,length:40,width:8.7},
  {lane:1,lead:3841,length:40,width:8.7},
  {lane:1,lead:5745,length:40,width:8.7},
  {lane:2,lead:643,length:40,width:8.7},
  {lane:2,lead:2052,length:40,width:8.7},
]
export function sailing(index:number,seconds:number,out=new Vector4()){
  const {lane,lead}=ships[index]
  const {x,near,far,r,speed}=fairways[lane]
  const run=far-near,leg=run+Math.PI*r
  let s=((seconds*speed+lead)%(2*leg)+2*leg)%(2*leg)
  const sign=s<leg?1:-1
  if(sign<0)s-=leg
  if(s<=run)return out.set(x-r*sign,sign>0?near+s:far-s,0,sign)
  const angle=(s-run)/r,c=Math.cos(angle)*sign,v=Math.sin(angle)*sign
  return out.set(x-c*r,(sign===1?far:near)+v*r,v,c)
}

const rail=0xb6b9b9,wash=0xc3e3eb,bridge=0xe3dfd5,white=0xf7f7ef,iron=0x27323c,navy=0x182e42
const blue=0x1189ae,glass=0x245878,teak=0x98694a,rust=0xba4525,orange=0xf97e23
const boxes=[0xb0321c,0x215b84,0xd79148,0x30776e,0x9f412c,0xcecbc2,0x19465a,0x914a35]

function hull(g:Sheets,id:number){
  const {length:L,width:W,lane}=ships[id]
  const feeder=lane===0
  const height=feeder?5.26:1.87
  const keel=feeder?navy:white
  const stripe=feeder?(id===0?rust:0x359483):id%2?blue:0xde5523
  function q(a:Point,b:Point,c:Point,d:Point,col:number,mode=0,u=1,v=1){
    g.quad(a,b,c,d,col,mode,id,u,v,0,0,mode===4?1:.791)
  }
  function box(x:number,y:number,z:number,w:number,h:number,l:number,color:number,mode=0){
    const at=(a:number,b:number,c:number):Point=>[x+w*a*.5,y+h*b*.5,z+l*c*.5]
    for(const j of signs){
      q(at(j,-1,-j),at(j,1,-j),at(j,1,j),at(j,-1,j),color,mode,l,h)
      q(at(-j,-1,j),at(-j,1,j),at(j,1,j),at(j,-1,j),color,mode,w,h)
    }
    q(at(-1,1,-1),at(-1,1,1),at(1,1,1),at(1,1,-1),color,mode===3?0:mode,w,l)
  }
  // Section lines rise over the bow and narrow to a squared stern.
  const stations=[[-.5,.379],[-.466,.466],[-.384,.499],[.188,.5],[.311,.459],[.408,.308],[.47,.15],[.5,.006]]
  function edge(k:number,j:number,y:number):Point{
    const [f,b]=stations[k],flare=Math.max(0,f-.189)
    return [j*b*W*(1+.083*(y-1)),height*(y+flare*.572),L*(f+flare*(y-1)*.127)]
  }
  for(let k=1;k<stations.length;k++){
    const length=L*(stations[k][0]-stations[k-1][0])
    for(const j of signs){
      const band=(y:number,h:number,c:number,mode=0)=>
        q(edge(k-1,j,y),edge(k-1,j,h),edge(k,j,h),edge(k,j,y),c,mode,length,(h-y)*height)
      band(-.7,.22,feeder?rust:navy)
      band(.22,.328,stripe)
      band(.328,.91,keel)
      band(.91,1,feeder?bridge:stripe)
      band(1,1+1.03/height,rail,5)
      band(1+1.03/height,1+1.128/height,white)
    }
    q(edge(k-1,-1,1),edge(k-1,1,1),edge(k,1,1),edge(k,-1,1),feeder?0x606367:teak)
  }
  q(edge(0,-1,-.45),edge(0,-1,1),edge(0,1,1),edge(0,1,-.45),keel)
  if(feeder){
    for(let row=0;row<4;row++)for(let col=0;col<5;col++){
      const seed=id*47+row*199+col*107
      const n=1+Math.floor(3*random(seed+781))
      for(let i=0;i<n;i++){
        const c=boxes[Math.floor(random(seed+i*449)*boxes.length)]
        box((col-2)*2.536,height+i*2.67+1.326,-16.11+row*12.34,2.442,2.585,12.16,c,3)
      }
    }
    box(0,8.93,-31.6,12.7,7.44,11.66,bridge)
    for(let i=0;i<3;i++){
      box(0,6.83+2.33*i,-31.46,12.78,.91,11.52,glass,1)
      box(0,7.62+2.33*i,-31.6,13.31,.396,12.28,white)
    }
    box(0,13.64,-29.61,14.96,2.51,6.22,white)
    box(0,14.02,-29.61,15.19,1.51,6.44,glass,1)
    box(0,15.11,-29.6,15.76,.419,7.13,white)
    box(0,12.86,-36.92,4.54,7.16,3.84,navy)
    box(0,15.04,-36.92,4.68,1.14,4,orange)
    box(0,16.81,-36.92,4.41,.854,3.85,iron)
    for(const j of signs){
      box(j*5.374,7.96,-39.8,2.045,2.11,5.1,orange)
      box(j*4.872,6.53,30.37,1.56,1.98,3.16,white)
    }
    box(0,8.87,37.1,.37,6.6,.38,white)
    box(0,12.24,37.1,.706,.597,.683,white,2)
  }else{
    // Two-deck water bus. Sloping wraparound glass, external catwalks,
    // open observation deck, emergency canisters and a raised wheelhouse.
    for(let k=0;k<2;k++){
      const y=height+k*2.64,a=-14+k*4,b=12-k*3
      const corner=(j:number,t:number,l:number):Point=>
        [j*(3.76-k*.434-l*.287),y+l*2.64,t>0?b-2*l:a+.72*l]
      for(const j of signs){
        for(const [lo,hi,c,kind] of [[0,.228,white,0],[.228,.853,glass,1],[.853,1,stripe,0]]){
          q(corner(j,-1,lo),corner(j,-1,hi),corner(j,1,hi),corner(j,1,lo),c,kind,b-a,1)
          q(corner(-1,j,lo),corner(-1,j,hi),corner(1,j,hi),corner(1,j,lo),c,kind,6.8,1)
        }
      }
      box(0,y+2.694,(a+b)*.5,8-k*.6,.146,b-a+.35,white)
    }
    box(0,7.72,4.15,4.15,1.07,3.29,white)
    box(0,8.18,4.41,4.47,1.14,3.25,glass,1)
    box(0,8.91,4.26,4.939,.232,3.793,white)
    for(const j of signs){
      for(let i=0;i<3;i++)box(j*2.849,7.508,-7.21+i*1.895,.736,.62,1.28,bridge)
      box(j*2.179,7.86,-4.26,.71,1.455,.91,navy)
      box(j*3.768,2.35,-15.23,.614,.55,1.93,orange)
    }
  }
  // Port, starboard, masthead, steaming and stern lights.
  const m=feeder?15.28:7.24,z=feeder?-29.04:-.34
  box(0,m+2.62,z,.387,5.32,.387,white)
  box(0,m+4.24,z,4.25,.273,.53,rail)
  box(0,m+5.37,z,.72,.643,.69,white,2)
  box(0,height+1.22,-L*.484,.593,.635,.48,white,2)
  for(const j of signs){
    box(j*W*.438,m-.14,feeder?-27.88:6.243,.693,.59,1.68,j===1?0xff2d13:0x28ff97,2)
    // Wake strips are cut out by the foam shader. The vertex shader
    // follows the previous course on a turning stern.
    const wake=(t:number,w:number):Point=>[j*(W*(.25+w*.28)+t*(.189+w*.147)*L),.072,L*(-.219-1.146*t)]
    for(let i=0;i<10;i++){
      const a=i/10,b=(i+1)/10
      g.quad(wake(a,0),wake(a,1),wake(b,1),wake(b,0),wash,4,id,b,1,a)
    }
  }
}

export function shipping(root:Group,night:{value:number}){
  const g=new Sheets(9480),clock={value:0}
  const positions=Array.from({length:ships.length*12},()=>new Vector4())
  for(let i=0;i<ships.length;i++)hull(g,i)
  const models=g.geometry()
  function cover(s:WebGLProgramParametersWithUniforms){
    s.uniforms.course={value:positions}
    s.uniforms.fairTime=clock
    s.vertexShader=`uniform vec4 course[${positions.length}];uniform float fairTime;\n`+s.vertexShader
      .replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        int ship=int(stock.w+.5);
        bool wake=stock.z==4.;
        vec4 ca=course[12*ship+(wake?1+int(stock.x*10.+.5):0)];
        mat2 basis=mat2(ca.w,-ca.z,ca.z,ca.w);
        objectNormal.xz=basis*objectNormal.xz;
      `)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 beam=vec2(position.x,wake?0.:position.z);
        transformed.xz=ca.xy+basis*beam;
        transformed.y+=-4.37+(wake?0.:.063*sin(fairTime*1.704+stock.w)+.009*position.x*sin(fairTime));
      `)
    s.fragmentShader='uniform float fairTime;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float job=vAlloy.x;
      float u=vLocal.x,v=vLocal.y;
      if(job==1.){
        float pane=smoothstep(.023,.137,abs(fract(u*.674)-.5));
        float seats=.58+.42*cos(floor(u*.674+.5)*23.2+vAlloy.y);
        diffuseColor.rgb=mix(vec3(.59),diffuseColor.rgb,pane);
        totalEmissiveRadiance+=vec3(.926,.637,.283)*marquee*pane*(.51+seats);
      }
      if(job==2.)totalEmissiveRadiance+=diffuseColor.rgb*(.82+3.718*marquee);
      if(job==3.){
        vec2 seam=min(vLocal,vec2(12.16,2.58)-vLocal);
        float ribs=smoothstep(.24,.3,fract(u*3.74));
        float fade=1.-smoothstep(.043,.173,fwidth(u));
        diffuseColor.rgb*=.867+.218*ribs*fade-.26*(1.-smoothstep(.041,.117,min(seam.x,seam.y)));
      }
      if(job==4.){
        float t=fairTime+vAlloy.y*61.;
        float wave=.5+.5*sin(124.*u-3.31*t+sin(v*23.+u*17.-t));
        float pattern=cos(118.*v+u*143.-sin(u*111.-t))+cos(813.*u+v*53.);
        float froth=1.-smoothstep(.03,.49,abs(v-.49+.071*cos(u*92.-t)));
        if(froth*(1.-u)*smoothstep(.008,.134,u)+.293*wave+.109*pattern<.53)discard;
        diffuseColor.rgb*=.68+wave*.249;
        totalEmissiveRadiance+=vec3(.11,.273,.34)*(.374+.383*wave);
      }
      if(job==5.&&fract(u*.43)>.083)discard;
    `)
  }
  const coatingSet=coating('Tokyo · fairway glass, navigation lights and wakes',night,cover,true)
  const fleet=mount(root,models,coatingSet,'Port of Tokyo · feeders and water buses',false,true)
  fleet.frustumCulled=false
  const test=new Frustum(),sphere=new Sphere(),basis=new Matrix4(),eye=new Vector3()
  let seconds=0,high=true
  return {
    update(dt:number,fine:boolean){
      high=fine
      seconds+=dt
      clock.value=seconds%(Math.PI*2048)
      for(let i=0;i<ships.length;i++){
        const {length,lane}=ships[i]
        sailing(i,seconds,positions[i*12])
        for(let j=0;j<=10;j++){
          const before=(.219+.1146*j)*length/fairways[lane].speed
          sailing(i,seconds-before,positions[i*12+j+1])
        }
      }
    },
    prepareView(camera:Camera){
      basis.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(root.matrixWorld)
      test.setFromProjectionMatrix(basis)
      test.planes[4].constant=1e7
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(basis.copy(root.matrixWorld).invert())
      const range=camera.layers.isEnabled(0)?high?2360:1540:542
      fleet.visible=ships.some(({length},i)=>{
        const p=positions[i*12]
        sphere.center.set(p.x,2,p.y)
        sphere.radius=length*1.52
        return sphere.center.distanceToSquared(eye)<range*range&&test.intersectsSphere(sphere)
      })
    },
    dispose(){
      fleet.removeFromParent()
      models.dispose()
      coatingSet.dispose()
    },
  }
}
