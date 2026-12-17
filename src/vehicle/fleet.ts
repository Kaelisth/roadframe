import {
  OneFactor, OneMinusSrcAlphaFactor, CustomBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// The shared shell has five roof profiles. Its anchors remain at the front
// and rear axles, so a taxi sign, a roof rail and the articulated wheels
// can share the same indexed batch across all vehicle classes.
export const fleetModel=[0,1,3,2,0,4,3,0,1,2,3,0,1,4,0,2,3,1,0,0] as const
export function cabPaint(district:string) {
  switch (district) {
    case 'brooklyn':case 'new-york':return '#ffb412'
    case 'gate':case 'san-francisco':return '#ef9023'
    case 'eiffel':case 'paris':return '#243853'
    default:return '#151c24'
  }
}

const wheelBase=1.325
const wheelY=.335
const Part={paint:0,trim:1,glass:2,metal:3,rubber:4,alloy:5,cab:6,rack:7,sign:8,plate:9,halo:10,blade:11}
type Point = [number, number, number]

function painted(source: BufferGeometry, hex: string, part = Part.trim) {
  const geometry=source
  if (!geometry.index) geometry.setIndex(Array.from({length:geometry.getAttribute('position').count},(_,i)=>i))
  geometry.deleteAttribute('uv')
  const color = new Color(hex)
  const colors = new Float32Array(geometry.getAttribute('position').count * 3)
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('carPart',new Float32BufferAttribute(new Float32Array(colors.length/3).fill(part),1))
  return geometry
}

function ring(w: number, y: number, front: number, rear: number, b: number): Point[] {
  const section: Point[] = []
  for (const [sx,sz] of [[-1,1],[1,1],[1,-1],[-1,-1]]) {
    const end = sz<0 ? front : rear
    for (let i=0;i<=3;i++) {
      const angle = Math.PI/6*(sx*sz < 0 ? i : 3-i)
      section.push([sx*(w-b+b*Math.cos(angle)), y, end+sz*b*(Math.sin(angle)-1)])
    }
    if(sx*sz<0) for(let j=-2;j<=2;j++) {
      const f=j/3
      section.push([-sx*(w-b)*f,y,end+sz*(1-f*f)*.022])
    }
    else for (let j=1;j<=5;j++) {
      const f=j/6
      section.push([sx*(w+.008*Math.sin(f*Math.PI)),y,(front+rear)*.5+sz*(.5-f)*(rear-front-b*2)])
    }
  }
  return section
}

function shell(bottom: Point[], top: Point[], color: string, cap=false, part=Part.paint) {
  const n=top.length, indices:number[]=[]
  const p=bottom.flat().concat(top.flat())
  if (cap) {
    const min=Math.min(...top.map(q=>q[2])),max=Math.max(...top.map(q=>q[2]))
    p.push(0,top[0][1]+.02,(min+max)*.5)
  }
  for(let i=0;i<n;i++) {
    const j=(i+1)%n
    indices.push(i,j,n+j,i,n+j,n+i)
    if (cap) indices.push(2*n,n+i,n+j)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(p,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return painted(geometry, color,part)
}

function merged(parts: BufferGeometry[]) {
  const unified = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  return unified
}

export function bodyGeometry() {
  const sill = ring(.819,.185,-2.065,2.06,.16)
  const belt = ring(.885,.62,-2.18,2.122,.242)
  const shoulder = ring(.866,.812,-2.12,2.095,.296)
  const hood = ring(.806,.913,-1.51,1.86,.22)
  const canopy = ring(.802,.921,-1.16,1.632,.138)
  const roof = ring(.65,1.425,-.464,1.042,.124)
  const parts = [
    shell(sill,ring(.866,.285,-2.135,2.107,.183),'#191d25',false,Part.trim),
    shell(ring(.866,.283,-2.135,2.107,.183),belt,'#d2d5db'),
    shell(belt,shoulder,'#ffffff'),
    shell(shoulder,ring(.848,.886,-1.873,2.023,.286),'#ffffff'),
    shell(ring(.848,.886,-1.873,2.023,.286),hood,'#ffffff'),
    shell(hood,canopy,'#ffffff'),
    shell(canopy,roof,'#213347',false,Part.glass),
    shell(roof,ring(.603,1.461,-.407,1.026,.141),'#fdfdfd',true),
  ]
  function trim(w: number,h: number,d: number,x: number,y: number,z: number,hex: string, roll=0, part=Part.trim) {
    // Only the wide bumper pieces bend around the corners. A straight
    // bracket or badge does not need intermediate rib stations.
    const divisions=Math.abs(z)>2 ? (w>.64?4:w>.3?2:1) : 1
    parts.push(painted(new BoxGeometry(w,h,d,divisions).rotateZ(roll).translate(x,y,z),hex,part))
  }
  function bar(a:Point,b:Point,w:number,d:number,color:string,part=Part.trim) {
    const start=new Vector3(...a), delta=new Vector3(...b).sub(start)
    const mid=start.addScaledVector(delta,.5)
    const geo=new BoxGeometry(delta.length(),w,d)
    geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(1,0,0),delta.normalize()))
    parts.push(painted(geo.translate(mid.x,mid.y,mid.z),color,part))
  }
  trim(.562,.057,.237,0,1.483,.02,'#151a20',0,Part.cab)
  trim(.497,.127,.192,0,1.555,.02,'#fff3bf',0,Part.sign)
  trim(1.138,.237,.081,0,.465,-2.164,'#0b101b',0,Part.blade)
  trim(1.133,.021,.061,0,.587,-2.206,'#48545e',0,Part.metal)
  trim(.665,.044,.058,0,.638,-2.161,'#10141a',0,Part.blade)
  trim(1.349,.04,.083,0,.206,-2.094,'#222830')
  trim(1.49,.027,.072,0,.221,-2.086,'#697687',0,Part.metal)
  trim(1.35,.074,.042,0,.671,-2.192,'#171f26',0,Part.halo)
  trim(.082,.061,.042,0,.677,-2.208,'#b2bec7',0,Part.metal)
  trim(.412,.12,.028,0,.476,-2.22,'#d9dcdf',0,Part.plate)
  for (const h of [.397,.443,.488,.535]) trim(1.069,.012,.015,0,h,-2.205,'#434952',0,Part.blade)
  trim(1.51,.039,.115,0,.253,-2.102,'#0b1118')
  trim(1.42,.145,.034,0,.713,2.134,'#240f19',0,Part.halo)
  trim(1.26,.014,.061,0,.796,2.112,'#aab3ba')
  trim(.495,.165,.046,0,.486,2.157,'#161926')
  trim(.419,.121,.026,0,.489,2.147,'#dbddd9',0,Part.plate)
  trim(1.59,.092,.12,0,.248,2.058,'#101721')
  for (const side of [-1,1]) {
    bar([side*.808,.915,.118],[side*.661,1.424,.118],.078,.079,'#101920')
    trim(.48,.137,.093,side*.492,.732,-2.148,'#0c1723',side*.077,Part.halo)
    trim(.149,.151,.07,side*.684,.433,-2.139,'#1c2227')
    trim(.123,.028,.067,side*.681,.382,-2.147,'#a4abbd')
    trim(.037,.041,1.686,side*.87,.342,.006,'#272c30')
    for (const z of [.008,1.086]) trim(.041,.034,.171,side*.883,.758,z,'#929eaa')
    trim(.055,.103,.196,side*.858,.874,-.837,'#111418')
    trim(.042,.029,2.38,side*.797,.939,.234,'#858f97')
    parts.push(painted(new SphereGeometry(1,9,5).scale(.113,.062,.124).translate(side*.926,.94,-.83),'#d2d6dd',Part.paint))
    trim(.154,.068,.031,side*.929,.94,-.737,'#4a6176',0,Part.metal)
    trim(.18,.066,.061,side*.55,.241,2.10,'#797f83')
    trim(.196,.039,.08,side*.614,.365,2.086,'#5d1f26')
    // Metal sills, door seams, screen pillars, sloping quarter glass.
    bar([side*.792,.92,-1.074],[side*.627,1.415,-.411],.057,.076,'#f9fafa',Part.paint)
    bar([side*.8,.92,1.522],[side*.634,1.418,.963],.097,.076,'#f4f7fb',Part.paint)
    bar([side*.805,.919,1.072],[side*.653,1.418,.808],.046,.04,'#15222d')
    bar([side*.861,.831,.113],[side*.883,.387,.131],.014,.014,'#353940')
    bar([side*.857,.852,-.968],[side*.876,.397,-.912],.013,.012,'#36373a')
    bar([side*.855,.861,1.167],[side*.881,.68,1.116],.016,.012,'#36373a')
    bar([side*.916,.944,-.805],[side*.916,.898,-.788],.102,.161,'#354452',Part.metal)
    trim(.025,.019,2.432,side*.815,.916,.218,'#c5d1d7',0,Part.metal)
    trim(.024,.027,1.348,side*.66,1.413,.283,'#93a2af',0,Part.metal)
    trim(.055,.042,1.33,side*.514,1.535,.288,'#5a6471',0,Part.rack)
    for (const z of [-.283,.917]) trim(.052,.11,.091,side*.514,1.486,z,'#25303a',0,Part.rack)
    bar([side*.772,.696,-2.033],[side*.68,.704,-2.155],.046,.034,'#c1c8cf',Part.metal)
    trim(.019,.021,1.861,side*.884,.347,.018,'#b7c1cb',0,Part.metal)
    bar([side*.661,.735,-2.192],[side*.773,.786,-2.099],.031,.029,'#a7b1be',Part.metal)
    bar([side*.603,.369,-2.149],[side*.636,.539,-2.171],.031,.019,'#666b76',Part.metal)
    bar([side*.697,.538,-2.166],[side*.789,.586,-2.123],.016,.017,'#121820')
    // Ridge from headlamp to scuttle, and a fine strip at the base of the glass.
    bar([side*.578,.814,-2.122],[side*.499,.886,-1.87],.017,.023,'#e5e9eb',Part.paint)
    bar([side*.496,.886,-1.87],[side*.549,.927,-1.134],.016,.025,'#e5e9eb',Part.paint)
    bar([side*.571,.931,-1.144],[side*.199,.944,-1.16],.022,.026,'#182431')
    trim(.035,.025,.133,side*.852,.845,-1.19,'#363942')
    for (const z of [-wheelBase,wheelBase]) {
      const circle=(r:number,d:number,x:number,c:string,part:number,sides=22) => {
        const wheel=new CylinderGeometry(r,r,d,sides).rotateZ(Math.PI/2)
        // The rotor and hub backplates sit entirely inside the next
        // cylinder. Keep both tire faces but skip those hidden discs.
        if(r<.33) {
          const [edge,left,right]=wheel.groups
          const face=side>0?right:left
          const original=wheel.index!.array
          wheel.setIndex([...original.slice(edge.start,edge.start+edge.count),
            ...original.slice(face.start,face.start+face.count)])
        }
        parts.push(painted(wheel.translate(side*x,wheelY,z),c,part))
      }
      circle(.335,.199,.813,'#111317',Part.rubber)
      circle(.247,.022,.91,'#b8bdc2',Part.alloy)
      circle(.224,.012,.92,'#181d22',Part.rubber)
      circle(.147,.01,.923,'#5b6269',Part.alloy,14)
      circle(.057,.018,.931,'#868d92',Part.alloy,10)
      const blades:number[]=[]
      for(let i=0;i<10;i++) {
        const angle=i*Math.PI*.2
        for(const [r,d] of [[.035,.25],[.223,-.08],[.223,.078],[.035,.25],[.223,.078],[.041,.742]]) {
          blades.push(side*.936,wheelY+Math.cos(angle+d)*r,z+side*Math.sin(angle+d)*r)
        }
      }
      const wheel=new BufferGeometry()
      wheel.setAttribute('position',new Float32BufferAttribute(blades,3))
      wheel.computeVertexNormals()
      parts.push(painted(wheel,'#b0bbc0',Part.alloy))
      // A physical folded wheel arch with an inset charcoal lip.
      const arch:number[]=[]
      const rim=(a:number,r:number):Point=>[side*(.88+.011*Math.sin(a)),wheelY+r*Math.sin(a),z+side*r*Math.cos(a)]
      for(let i=0;i<15;i++) {
        const a=i*Math.PI/15,b=(i+1)*Math.PI/15
        arch.push(...rim(a,.352),...rim(b,.352),...rim(a,.39),...rim(b,.352),...rim(b,.39),...rim(a,.39))
      }
      const ring=new BufferGeometry()
      ring.setAttribute('position',new Float32BufferAttribute(arch,3))
      ring.computeVertexNormals()
      parts.push(painted(ring,'#202529'))
    }
  }
  return merged(parts)
}

export function lamps(front: boolean) {
  const parts: BufferGeometry[] = [-1,1].flatMap(s => [
    new BoxGeometry(.444,.028,.034).rotateZ(s*.08).translate(s*.494,.758,front?-2.209:2.161),
    new BoxGeometry(.056,.041,.218).rotateY(s*(front ? .58 : -.58)).translate(s*.76,.775,front?-2.094:2.039),
    ...[0,1,2].map(i=>new BoxGeometry(.054,.041,.025).translate(s*(.464+i*.074),.698+i*.009,front?-2.209:2.157)),
  ])
  if (!front) parts.push(new BoxGeometry(.33,.035,.034).translate(0,1.354,1.141))
  if(front) parts.push(new PlaneGeometry(3.28,5.79).rotateX(-Math.PI/2).translate(0,.015,0))
  // Light footprints share the front and rear lamp draws. No city-wide
  // spotlights, shadow cameras or extra per-vehicle render targets.
  parts.push(new PlaneGeometry(front ? 8.2 : 3.5,front ? 13 : 3.8)
    .rotateX(-Math.PI/2).translate(0,.028,front ? -8.66 : 4.06))
  return merged(parts)
}

// Normalised section deformations are shared with the independent LED
// batches so lamp lenses always follow their respective bumper and spoiler.
const profile=`
  vec3 coach(vec3 p,float model) {
    float upper=clamp((p.y-.92)/.50,0.,1.);
    float tail=smoothstep(.03,.99,p.z);
    float screen=smoothstep(.06,.47,-p.z);
    float face=smoothstep(1.71,2.102,-p.z);
    float back=smoothstep(1.62,2.05,p.z);
    float crown=max(0.,.49-p.x*p.x);
    float hood=smoothstep(1.02,1.91,-p.z);
    float upperBody=smoothstep(.21,.83,p.y);
    bool van=model==4.;
    bool wagon=model==1.;
    bool city=model==2.;
    if(wagon || city || van) {
      p.y+=upper*(van?.354:wagon?.147:.07);
      p.x+=upper*(van?.114:.043)*sign(p.x);
      p.z+=upper*(tail*(van?.607:wagon?.499:.44)-screen*(van?.246:.074));
      if(van && p.y>.92 && p.z>.95) p.z+=.082*smoothstep(1.,1.52,p.z);
      float tip=city?(.194-.12*crown):van?.169:.032;
      p.z+=face*tip-back*(city?.152:.019);
      p.y+=upperBody*hood*(city?-.069:van?.097:.054);
      p.y+=upperBody*back*(city?.014:van?.063:.029);
      p.y+=face*max(p.y-.572,0.)*(city?.22:wagon?.126:-.078);
    } else if (model==0.) {
      p.z+=upper*(screen*.074+tail*.022);
      p.y-=upper*.069;
      p.y-=upperBody*(.113*hood+.051*back);
      p.z-=face*.105*crown+back*.03;
    } else {
      p.z-=upper*(.154*screen-.236*tail);
      p.y+=upper*.092;
      p.y+=upperBody*(.049*hood+.071*back);
    }
    // Flared wheel surrounds, a rolled bonnet and a crowned roof.
    p.y+=upperBody*(face+back)*.061*p.x*p.x;
    p.y+=upper*crown*.033;
    p.z+=p.x*p.x*(face*.13-back*.105);
    return p;
  }
`

export function fleetLights() {
  const lens = new MeshBasicMaterial({transparent:true,depthWrite:false,blending:CustomBlending,
    blendSrc:OneFactor,blendDst:OneMinusSrcAlphaFactor})
  lens.onBeforeCompile = shader => {
    const field = 'varying vec3 vLampFootprint;'
    shader.vertexShader = shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 aDrive;\n'+field+profile)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if(position.y>.1) transformed=coach(position,aDrive.x);
        vLampFootprint=vec3(position.xz,0.);
        if (position.y<.1) {
          vLampFootprint.z = cameraPosition.y > instanceMatrix[3].y+.06 ? (position.y<.021?2.:1.) : -1.;
        }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>','#include <common>\n'+field)
      .replace('#include <opaque_fragment>', `
        if (vLampFootprint.z<0.) discard;
        if (vLampFootprint.z>1.5) {
          vec2 p=abs(vLampFootprint.xy);
          float belly=length(max(p-vec2(.645,1.692),0.));
          vec2 wheels=(p-vec2(.817,1.324))/vec2(.192,.356);
          float shadow=.774*exp2(-belly*belly*5.)+.44*exp2(-dot(wheels,wheels));
          gl_FragColor=vec4(0.,0.,0.,min(.95,shadow)*(1.-smoothstep(.77,1.014,belly)));
          return;
        }
        if (vLampFootprint.z>.5) {
          bool front=vLampFootprint.y<0.;
          float along=abs(vLampFootprint.y)-2.16;
          float width=front ? .42+.178*along : .51+.163*along;
          float side=(abs(vLampFootprint.x)-.608)/width;
          float spread=exp2(-side*side*2.17);
          float fade=front ? smoothstep(.85,3.4,along)*(1.-smoothstep(4.3,12.7,along)) :
                             smoothstep(.0,.81,along)*(1.-smoothstep(.84,3.65,along));
          diffuseColor.a *= fade*spread*(front ? .038 : .015)*smoothstep(1.,2.4,max3(outgoingLight));
        }
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>',`#include <fog_fragment>
        gl_FragColor.rgb*=gl_FragColor.a;
        gl_FragColor.a=0.;`)
  }
  return lens
}

const vertexInputs=`
  attribute float carPart;
  attribute vec3 aDrive;
  varying vec3 vBody;
  varying vec2 vTrim;
  varying vec3 vEnamel;

  mat2 yawTurn(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
  vec3 articulate(vec3 q) {
    q.yz=yawTurn(aDrive.y)*q.yz;
    if (position.z<0.) q.xz=yawTurn(aDrive.z)*q.xz;
    return q;
  }
`
const controls=`
  varying vec3 vBody;
  varying vec2 vTrim;
  varying vec3 vEnamel;
  uniform float uEvening;
  // Three by five raised, backlit TAXI lettering (single instanced roof box).
  float roofType(vec2 q) {
    if (q.x<0. || q.x>=4. || q.y<0. || q.y>=1.) return 0.;
    int c=int(q.x);
    int col=int(fract(q.x)*4.);
    if(col==3) return 0.;
    int k=int(q.y*5.)*3+col;
    int bits=c==0?9367:c==1?23530:c==2?23213:29847;
    return float((bits>>k)&1);
  }
`
/** Per-vertex classes separate painted panels from trim. Profile, steering
 * and wheel angle are compacted with the visible poses on each render. */
export function fleetPaint(evening:{value:number}) {
  const paint=new MeshStandardMaterial({vertexColors:true,roughness:.31,metalness:.44})
  paint.name='Traffic · enamel and detailing'
  paint.onBeforeCompile=shader=>{
    shader.uniforms.uEvening=evening
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\n'+vertexInputs+profile)
      .replace('#include <color_vertex>',`#include <color_vertex>
        vEnamel=instanceColor;
        vTrim=vec2(carPart,aDrive.x);
        vBody=position;
        if (carPart>.5) vColor.rgb=color.rgb;`)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        if (carPart>3.5 && carPart<5.5) objectNormal=articulate(objectNormal);`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        if (carPart>3.5 && carPart<5.5) {
          vec3 axle=vec3(sign(position.x)*.813,.335,sign(position.z)*1.325);
          transformed=articulate(position-axle)+axle;
        } else {
          bool cab=aDrive.x==3.;
          bool wagon=aDrive.x==1.;
          bool equipped=(carPart==6. || carPart==8.) ? cab : carPart==7. ? wagon : true;
          vec3 p=position;
          if (carPart==9.) p.z+=sign(p.z)*.044;
          if (carPart==11.) {
            p.z-=.041;
            if (cab) p.x*=.858;
            if (wagon) p.y+=(p.y-.475)*.23;
            if (aDrive.x==2.) p.x*=.87;
          }
          if(carPart==10. && aDrive.x==2.) p.y+=.008;
          transformed=equipped?coach(p,aDrive.x):vec3(0.,.54,0.);
        }`)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\n'+controls)
      .replace('#include <color_fragment>',`#include <color_fragment>
        float part=vTrim.x;
        bool enamel=part<.5;
        bool windowPane=abs(part-2.)<.4;
        bool cab=vTrim.y>2.5 && vTrim.y<3.5;
        bool courier=vTrim.y>3.5;
        bool roofBox=abs(part-8.)<.4;
        if(enamel) {
          float arch=length(vec2(abs(vBody.z)-1.325,vBody.y-.335));
          if(arch<.357 && abs(vBody.x)>.683) discard;
          if (abs(vBody.x)>.83) {
            float stripe=smoothstep(.036,.041,abs(vBody.y-.681));
            if(cab) {
              float dark=step(.44,vEnamel.r);
              float grid=mod(floor(vBody.z*17.)+floor(vBody.y*25.),2.);
              vec3 motif=mix(vec3(.82,.84,.83),vec3(.017,.024,.026),mix(grid,1.-grid,dark));
              diffuseColor.rgb=mix(motif,diffuseColor.rgb,stripe);
              if (distance(vec2(.52,.293),vec2(vBody.y,vBody.z))<.105)
                diffuseColor.rgb=mix(vec3(.93,.67,.13),vec3(.019),dark);
            } else if(courier) {
              diffuseColor.rgb=mix(vec3(.025,.184,.344),diffuseColor.rgb,stripe);
            }
          }
        }
        if(windowPane && courier && abs(vBody.x)>.47 && vBody.z>.15) {
          windowPane=false;
          diffuseColor.rgb=vEnamel;
          float bars=abs(fract((vBody.z+vBody.y*.71)*6.)-.34);
          if(vBody.y>1.06 && vBody.y<1.29 && vBody.z>.481 && vBody.z<1.10 && bars<.227)
            diffuseColor.rgb=vec3(.032,.231,.422);
        }
        if (windowPane) diffuseColor.rgb*=.44+.62*smoothstep(.90,1.39,vBody.y);
        if (abs(part-9.)<.4) {
          vec2 q=vec2(vBody.x*20.+3.43,(vBody.y-.446)*14.);
          float ink=step(.21,fract(q.x))*step(fract(q.x),.82);
          ink*=step(0.,q.x)*step(q.x,7.)*step(.06,q.y)*step(q.y,.94);
          ink*=step(.38,abs(fract(q.x)-.5)*3.+abs(q.y-.5)*1.72);
          diffuseColor.rgb=mix(vec3(.765,.787,.798),vec3(.041,.053,.058),ink);
        }
        if (abs(part-11.)<.4 && vTrim.y==1.)
          diffuseColor.rgb*=mix(.13,1.,step(.2,fract(vBody.x*31.)));`)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=windowPane?.078:abs(part-4.)<.4?.871:
          (part>2.5 && part<5.5)?.262:enamel?.28:.51;`)
      .replace('#include <metalnessmap_fragment>',`
        float metalnessFactor=(abs(part-3.)<.4 || abs(part-5.)<.4)?.72:
          windowPane?.26:enamel?.44:.06;`)
      .replace('#include <opaque_fragment>',`
        if (windowPane || enamel) {
          vec3 reflected=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          float skyline=reflected.y-.269+.051*sin(reflected.x*17.)+.111*vBody.x*vBody.x+
            vBody.y*.27-.28;
          if (windowPane) {
            float sill=smoothstep(.937,1.13,vBody.y);
            float sky=1.-smoothstep(.01,.286,abs(skyline));
            float panes=smoothstep(.09,.131,fract(reflected.x*5.+vBody.x*1.72+vBody.z*.84));
            outgoingLight*=.71+.39*sill;
            outgoingLight+=vec3(.134,.242,.353)*sky*(.217+.32*panes);
            float cityGlass=sin(vBody.x*11.+reflected.y*27.)*.52+.47;
            outgoingLight+=vec3(.168,.197,.229)*sill*cityGlass*.129;
          }
          float band=exp2(-skyline*skyline*70.);
          float rim=1.-clamp(dot(normalize(vViewPosition),normal),0.,1.);
          outgoingLight+=mix(vec3(.43,.67,.97),vec3(1.,.548,.245),smoothstep(.39,.62,reflected.z))
            *band*(.6+uEvening)*(.071+.311*rim)*(windowPane?1.:.5);
          outgoingLight+=diffuseColor.rgb*vec3(.19,.20,.245)*uEvening;
        }
        if(roofBox){
          float x=gl_FrontFacing&&vBody.z<.02?-vBody.x:vBody.x;
          vec2 q=vec2(x*12.+1.93,(1.602-vBody.y)*10.5);
          float ink=roofType(q);
          outgoingLight=mix(vec3(1.,.85,.56)*(.995+uEvening*2.89),vec3(.013),ink);
        }
        #include <opaque_fragment>`)
  }
  return paint
}
