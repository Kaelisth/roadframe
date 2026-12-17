import earcut from 'earcut'
import type { BufferGeometry,Group,WebGLProgramParametersWithUniforms } from 'three'
import { pageMesh } from '../pages'
import { coating,mount,random,Sheets,type Point } from './fabric'

type Berth={x:number;z:number;angle:number;length:number;beam:number}
interface Quay { berths:Berth[];piers:number[][];walls:number[][] }
export function waterlines(raw:ArrayBuffer):Quay{
  const q=new DataView(raw)
  if(q.getUint32(0)!==0x51554159)throw Error('Marina layout')
  let offset=4
  function i(){offset+=2;return q.getInt16(offset-2,true)}
  const n=i(),p=i(),w=i()
  function ring(){
    const line:number[]=[]
    for(let k=i();k>0;k--)line.push(i()/32,i()/32)
    return line
  }
  const berths=Array.from({length:n},()=>({x:i()/32,z:i()/32,angle:i()/1e4,length:i()/128,beam:i()/128}))
  const piers=Array.from({length:p},ring)
  const walls=Array.from({length:w},ring)
  if(offset!==raw.byteLength)throw Error('Invalid berths')
  return {berths,piers,walls}
}

const white=0xeeeae2,cream=0xe9dbc8,bow=0xd5d5cf,metal=0x9aa5ac,canvas=0xad7953
const teak=0xb78c63,chrome=0xb5c1c5,steel=0x485d65,glass=0x273848
const antifoul=0x293b42
const paint=[0xfbfbf6,0xf2f4f1,0xe4e3db,0x172c47,0xf1f4ed,0xa9b1b4,0xe7e9e1,0x394a52,0xebe6da]

function boat(b:Sheets,mooring:Berth,id:number) {
  const {x,z,angle,length:L,beam:W}=mooring
  const cos=Math.cos(angle),sin=Math.sin(angle)
  const a=(s:number,w:number,h:number):Point=>
    [x+cos*L*s-sin*W*w,h,z+sin*L*s+cos*W*w]
  const color=paint[Math.floor(random(id*871)*paint.length)]
  const big=L>=23,tall=L>43
  const shape=random(id*283+2)
  const classic=shape<.323,express=shape>.75
  const canvasShade=[0x223e59,0xebe0ce,0x768988,0x634030,0x0d5374][Math.floor(random(id*339+3)*5)]
  const sail=L<27&&W/L<.289&&random(id*77+4)<.36
  const height=big?Math.min(4.76,W*.253+.84):Math.min(1.98,W*.29+.21)
  const first=height+.127
  const seed=id+1
  function edge(p:Point,q:Point,r:Point,t:Point,col:number,mode=1,k=1,length=1){
    b.quad(p,q,r,t,col,mode,seed,length,k)
  }
  function plate(u:number,v:number,w:number,y:number,q:number,color:number,mode=1) {
    const pts=[a(u,-w,y),a(u,w,y),a(v,w,y),a(v,-w,y)]
    const head=[a(u,-w,q),a(u,w,q),a(v,w,q),a(v,-w,q)]
    for(let k=0;k<4;k++){
      const next=(k+1)%4
      edge(pts[k],head[k],head[next],pts[next],color,mode)
    }
    edge(head[0],head[1],head[2],head[3],color,mode)
  }
  function spar(d:number,w:number,y:number,t:number,y2:number,r:number,color:number){
    const p=r/W*.5,q=r/L*.5
    edge(a(d,w-p,y),a(t,w-p,y2),a(t,w+p,y2),a(d,w+p,y),color)
    edge(a(d-q,w,y),a(t-q,w,y2),a(t+q,w,y2),a(d+q,w,y),color)
  }
  // Section stations permit a plumb stern, a flared bow and a small
  // freeboard rise over the forward third rather than a squashed box.
  const stations=big?[[-.491,.332],[-.44,.437],[-.321,.463],[.089,.48],[.287,.384],[.423,.228],[.496,.004]]:
    [[-.49,.39],[.094,.46],[.338,.337],[.494,.01]]
  function side(i:number,sign:number,t:number){
    const [s,w]=stations[i]
    const end=Math.max(0,s-.14)/.36
    const flare=.77+Math.min(1,t)*.23
    return a(s-.046*end*(1-t),sign*w*(flare+(t>=.15&&t<.27?.01:0)),t*height+end*.278*height+.124)
  }
  for(let j=1;j<stations.length;j++){
    const k=j-1,distance=L*(stations[j][0]-stations[k][0])
    for(const r of [-1,1]){
      edge(side(k,r,-.95),side(k,r,.14),side(j,r,.14),side(j,r,-.95),antifoul)
      edge(side(k,r,.14),side(k,r,1),side(j,r,1),side(j,r,.14),color,big?2:1,1,distance)
      if(big){
        edge(side(k,r,1),side(k,r,1.078),side(j,r,1.078),side(j,r,1),white)
        if(j>=4||tall){
          const y=1+.844/height
          edge(side(k,r,y),side(k,r,y+.085/height),side(j,r,y+.085/height),side(j,r,y),chrome)
          edge(side(k,r,1.073),side(k,r,y),side(j,r,y),side(j,r,1.073),metal,8,1,distance)
        }
        edge(side(k,r,.169),side(k,r,.2),side(j,r,.2),side(j,r,.169),steel)
      }
    }
    edge(side(k,-1,1),side(k,1,1),side(j,1,1),side(j,-1,1),j>stations.length-3&&!big?white:teak,big?7:1,1,L*.23)
  }
  edge(side(0,-1,-.39),side(0,-1,1),side(0,1,1),side(0,1,-.39),bow)
  if(big)plate(-.503,-.424,.31,.42,.77,teak)
  // Stepped pilothouse with swept windshield and wraparound saloon glass.
  const levels=tall?(L>76||classic&&L>59?4:express&&L<52?2:3):big?(express?1:2):1
  const story=big?Math.min(2.89,W*.125+1.34):Math.min(1.77,W*.298+.205)
  const house=seed%4===0?cream:white
  for(let j=0;j<levels;j++){
    const bottom=first+j*story
    const bottomWidth=big?.392:.34
    const back=(big?-.31+(classic?.027:0):-.206)+(big?(express?.078:.042):0)*j
    const front=(big?.243+shape*.054:.22)-j*(classic?.022:.047)
    const w=bottomWidth-j*.041
    const sill=bottom+story*(classic?.401:.199),visor=bottom+story*(classic?.833:.871)
    const rake=classic?.013:express?.09:.052
    // Rounded transom, outward flare at the waist, swept glass and
    // rounded sun deck. Each mould fits its own length/beam ratio.
    const profile=big?[[-1,.761],[-.94,1],[.66,1],[.91,.826],[1,.337],
      [1,-.337],[.91,-.826],[.66,-1],[-.94,-1],[-1,-.761]]:
      [[-1,1],[.67,1],[1,.472],[1,-.472],[.67,-1],[-1,-1]]
    function skin(i:number,row:number){
      const [u,v]=profile[i]
      const top=row>1,deck=row>=3
      const aft=back+(top?.029:0)-(deck?(classic?.106:.086):0)
      const bow=front-(top?rake:0)+(deck?.033:row===0?.022:0)
      const d=w+(deck?.045:top?-.018:0)
      return a(aft+(bow-aft)*(.5+.5*u),v*d,row===0?bottom:row===1?sill:row<=3?visor:bottom+story)
    }
    const around=profile.map((_,i)=>Array.from({length:5},(_,r)=>skin(i,r)))
    for(let i=0;i<around.length;i++){
      const u=around[i],v=around[(i+1)%around.length]
      edge(u[0],u[1],v[1],v[0],house)
      const length=Math.hypot(v[1][0]-u[1][0],v[1][2]-u[1][2])
      edge(u[1],u[2],v[2],v[1],glass,3,1,length)
      edge(u[2],u[3],v[3],v[2],0x86796b)
      edge(u[3],u[4],v[4],v[3],classic?cream:house)
    }
    for(let i=1;i<=around.length-3;i+=2)
      edge(around[0][4],around[i][4],around[i+1][4],around[i+2][4],j===levels-1?house:teak,7,1,W)
    if(!big)continue
    for(const sign of [-1,1]){
      spar(back-.049,sign*(w-.071),bottom,back-.024,visor,.15,white)
      if(j===levels-1){
        // Red on port, green on starboard. Separate wing stations.
        const pad=sign*(w+.02)
        const p=front-.085
        edge(a(p-.005,pad,sill),a(p-.005,pad,sill+.16),a(p+.006,pad,sill+.16),a(p+.006,pad,sill),sign<0?0xff1807:0x00dc7a,9)
      }
    }
    if(tall&&j<levels-1){
      const s=back-.051,w0=w+.01,y=bottom+story
      edge(a(s,-w0,y),a(s,-w0,y+.829),a(s,w0,y+.829),a(s,w0,y),chrome,8,1,W*w0*2)
      edge(a(s,-w0,y+.823),a(s,-w0,y+.91),a(s,w0,y+.91),a(s,w0,y+.823),teak)
    }
  }
  const roof=first+story*levels
  // A turned radar radome with a recessed metal base and a curved cap.
  function aerial(d:number,r:number,y:number,radius:number){
    function vertex(i:number,k:number,h:number){
      const t=i*Math.PI/4
      return a(d+Math.cos(t)*radius*k/L,r+Math.sin(t)*radius*k/W,y+radius*h)
    }
    for(let j=0;j<8;j++){
      for(const [l,u,v,w,col] of [[0,.45,.37,.94,metal],[.37,.94,1.74,.94,white],
        [1.74,.94,2.26,.706,white],[2.26,.706,2.54,.009,white]]){
        edge(vertex(j,u,l),vertex(j,w,v),vertex(j+1,w,v),vertex(j+1,u,l),col)
      }
    }
  }
  if(sail){
    const mast=roof+L*1.235
    spar(.05,0,roof,.05,mast,.114,metal)
    edge(a(.057,-.206,mast*.68),a(.057,-.206,mast*.68+.09),a(.057,.206,mast*.68+.09),a(.057,.206,mast*.68),chrome)
    spar(-.386,0,first,.05,mast,.042,steel)
    spar(.468,0,first,.05,mast,.044,steel)
    edge(a(-.36,0,roof+.24),a(-.36,0,roof+.49),a(.05,0,roof+.58),a(.05,0,roof+.24),0x275487)
  }else if(big){
    const crane=roof+(tall?3.97:2.56)
    plate(-.037,.086,.206,roof,roof+.408,glass)
    spar(.023,0,roof,-.049,crane,.49,white)
    plate(-.071,.014,.232,crane-.46,crane-.24,chrome)
    for(const r of [-.152,.152]){
      if(tall)aerial(-.041,r,crane-.24,.532)
      else spar(-.052,r,crane-.371,-.054,crane+.339,.67,white)
      spar(-.036,r,crane,-.054,crane+1.238,.066,metal)
    }
    spar(-.033,0,crane,-.061,crane+1.83,.105,white)
    if(tall){
      plate(-.238,-.051,.207,roof,roof+.382,canvas)
      if(!express)plate(-.246,-.052,.222,roof+1.9,roof+2.01,canvasShade)
      if(!express)for(const w of [-.202,.202]){
        spar(-.228,w,roof,-.206,roof+2,.121,white)
        spar(-.053,w,roof,-.073,roof+2,.127,white)
      }
      spar(-.017,0,roof,.014,crane+1.8,.26,white)
      spar(-.034,0,crane,-.011,crane+3.26,.084,chrome)
      edge(a(-.008,-.204,crane+1.34),a(-.008,-.204,crane+1.51),
        a(-.008,.204,crane+1.51),a(-.008,.204,crane+1.34),cream)
      // Aft ensign, warm nav lamp and a small deck tender.
      spar(-.481,0,first,-.507,first+2.67,.063,chrome)
      edge(a(-.51,0,first+1.49),a(-.51,0,first+2.66),
        a(-.545,-.039,first+2.37),a(-.545,-.039,first+1.13),0xc33339)
      plate(-.058,-.041,.037,crane+1.61,crane+1.878,0xffefa3,4)
      plate(.314,.387,.139,first+.69,first+1.24,canvasShade)
      plate(.331,.374,.12,first+1.237,first+1.391,cream)
    }
  }
  if(!sail&&!big&&L>9)plate(-.339,-.226,.316,first,first+.36,seed%3===1?0x315980:cream)
}

export function fleet(plan:Quay){
  const b=new Sheets(102400)
  for(const [i,v] of plan.berths.entries())boat(b,v,i)
  function quay(r:number[],height:number,width:number){
    let length=0
    for(let i=2;i<r.length;i+=2){
      const x=r[i-2],z=r[i-1],u=r[i],v=r[i+1]
      const d=Math.hypot(u-x,v-z)
      if(d<.04)continue
      const dx=-(v-z)/d*width,dz=(u-x)/d*width
      b.quad([x,-1,z],[x,height,z],[u,height,v],[u,-1,v],0x959181,5,0,length+d,height,length,-1)
      b.quad([x-dx,height,z-dz],[x+dx,height,z+dz],[u+dx,height,v+dz],[u-dx,height,v-dz],0xbdb4a3)
      b.quad([x,.236,z],[x-dx*2,.228,z-dz*2],[u-dx*2,.228,v-dz*2],[u,.236,v],0xaecac2,6,0,length+d,1,length)
      length+=d
    }
  }
  for(const r of plan.piers){
    const top=.981
    quay(r,top,.22)
    const start=b.vertices
    for(let i=0;i<r.length;i+=2)b.point([r[i],top,r[i+1]],[0,1,0],0xc0ae96,r[i],r[i+1],5)
    const tri=earcut(r)
    for(const i of tri)b.index(start+i)
  }
  for(const r of plan.walls)quay(r,1.613,.535)
  return b.geometry()
}

export function marina(root:Group,night:{value:number},clock:{value:number},g:BufferGeometry){
  const sheen=(s:WebGLProgramParametersWithUniforms)=>{
    s.uniforms.clockwork=clock
    s.vertexShader='uniform float clockwork;\n'+s.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        if(stock.w>.5)transformed.y+=.071*sin(clockwork*.912+stock.w*7.14);
      `)
    s.fragmentShader='uniform float clockwork;\n'+s.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        float mode=vAlloy.x;
        vec3 emission=vec3(0.);
        if(mode==2.||mode==3.){
          vec2 uv=vLocal;
          vec2 aa=clamp(fwidth(uv),.001,.29);
          float cell=abs(fract(uv.x*.596)-.5);
          float frame=1.-smoothstep(.37-aa.x,.404+aa.x,cell);
          if(mode==2.){
            float port=(1.-smoothstep(.128-aa.y,.146+aa.y,abs(uv.y-.55)))*frame;
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.048,.121,.146),port*.95);
          }else{
            float sky=pow(1.-abs(dot(normalize(mat3(viewMatrix)*vFace),normalize(vViewPosition))),2.);
            vec3 cool=mix(vec3(.033,.088,.127),vec3(.349,.455,.522),sky);
            float frameAA=smoothstep(.72,.983,abs(uv.y-.5)*2.);
            diffuseColor.rgb=mix(cool,vec3(.347,.327,.251),frameAA*.29+.42*(1.-frame));
            diffuseColor.rgb*=.29+.88*uv.y;
            emission=vec3(.003,.009,.014)*sky;
            float glow=sin(floor(uv.x*.596)*2.1+vAlloy.y*2.7+floor(vDistrict.y*.37)*3.052);
            float curtain=smoothstep(.04,.31,uv.y)*(1.-frameAA);
            emission+=frame*curtain*(.065+.921*smoothstep(-.043,.891,glow))*marquee*vec3(1.76,.904,.377);
            emission+=marquee*vec3(.52,.28,.081)*smoothstep(.868,.996,uv.y);
          }
        }else if(mode==4.)emission=marquee*vec3(3.1,2.49,1.67);
        else if(mode==5.){
          vec2 p=vec2(vLocal.x*.808,vLocal.y*2.93);
          p.x+=.5*mod(floor(p.y),2.);
          float joint=min(abs(fract(p.x)-.5),abs(fract(p.y)-.5));
          diffuseColor.rgb*=(.44+.56*smoothstep(.19,1.36,vDistrict.y))*(.61+.39*smoothstep(.001,.058,joint));
        }else if(mode==6.){
          float f=.42+.32*sin(vLocal.x+clockwork)+.23*sin(11.6*vLocal.x+2.41*clockwork);
          if(vLocal.y>f*.79)discard;
          diffuseColor.rgb*=f*.73;
        }else if(mode==7.){
          float u=vLocal.x*8.31;
          float roof=abs(fract(u)-.5);
          diffuseColor.rgb*=.92+.073*smoothstep(.03,.11,roof);
        }else if(mode==8.){
          float post=abs(fract(vLocal.x*.77)-.5);
          if(post>.043&&abs(vLocal.y-.42)>.041)discard;
        }else if(mode==9.){
          emission=diffuseColor.rgb*marquee*4.17;
        }
      `)
      .replace('#include <opaque_fragment>',`outgoingLight+=emission;
        #include <opaque_fragment>`)
  }
  const mat=coating('Marine enamel, sea glass and teak',night,sheen,true)
  const mesh=mount(root,g,mat,'Port Hercule · yachts and pontoons',false,true)
  pageMesh(mesh,61,1300,850)
  return ()=>{
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mat.dispose()
  }
}
