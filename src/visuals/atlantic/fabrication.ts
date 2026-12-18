import type { Camera,Group } from 'three'
import type { Assembly } from '../assembly'
import { coating,mount } from '../harbour/fabric'
import { shadowFor } from '../caster'
import { pageMesh,longFittings } from '../pages'
import { Structure } from '../structure'
import { plateTexture } from './signage'
import type { Lighting } from './skerries'

export function fittings(root:Group,light:Lighting,kit:Assembly){
  const letters=plateTexture()
  const mat=coating('FV64 · shot-blasted concrete, zinc and enamel',light.uniforms.night,s=>{
    s.uniforms.uSigns={value:letters}
    s.uniforms.uDusk=light.uniforms.dusk
    s.uniforms.uSun=light.uniforms.sun
    s.fragmentShader=`uniform sampler2D uSigns;
      uniform float uDusk;
      uniform vec3 uSun;
      float salts(vec2 p){
        vec3 v=fract(p.xyx*vec3(.12561,.11938,.0851));
        v+=dot(v,v.zxy+23.31);
        return fract((v.x+v.y)*v.z);
      }
    `+s.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float kind=vAlloy.x;
      float id=vAlloy.y;
      vec2 p=vLocal;
      vec2 aa=clamp(fwidth(p)*.53,.001,1.);
      float fade=1.-smoothstep(.098,.51,aa.x+aa.y);
      if(kind==1.){
        vec2 joint=abs(fract(p/vec2(2.74,1.24)+.5)-.5)*vec2(2.74,1.24);
        vec2 pock=abs(mod(p+.138,vec2(1.37,.62))-.054);
        float bore=1.-smoothstep(.013,.024+aa.x,length(pock));
        float seam=1.-smoothstep(.001,.015+aa.x,min(joint.x,joint.y));
        float aggregate=salts(floor(p*vec2(70.,35.)));
        float drip=salts(floor(p*vec2(8.0,.011)));
        float bleed=drip*drip*drip*smoothstep(.74,1.17,fract(p.y/1.24));
        float staining=.59+.395*smoothstep(.22,2.4,vDistrict.y);
        float wash=.953+.086*salts(floor(p/vec2(2.74,1.24)));
        diffuseColor.rgb*=staining*wash*(.911+fade*(.184*aggregate-.17*seam-.16*bleed-.25*bore));
      }else if(kind==2.){
        float wear=salts(floor(vec2(p.x+id,p.y)*vec2(34.,110.)));
        float seam=min(abs(p.x),abs(p.x-id));
        float bolt=length(vec2(abs(seam-.073),p.y-.556));
        float screw=1.-smoothstep(.013-aa.x,.019+aa.x,bolt);
        vec3 I=normalize(vViewPosition);
        float glint=pow(clamp(dot(normal,normalize(I+mat3(viewMatrix)*uSun)),0.,1.),54.);
        float grazing=pow(1.-abs(dot(I,normal)),4.);
        vec3 tint=mix(vec3(.69,.84,.986),vec3(1.,.52,.213),uDusk);
        diffuseColor.rgb*=.84+.104*fade*wear-.584*screw*fade-.17*(1.-smoothstep(.0,.009+aa.x,seam))*fade;
        totalEmissiveRadiance+=tint*(.056+.107*grazing+glint*.372)*(1.-.718*marquee);
      }else if(kind==18.){
        float ballast=salts(floor(vDistrict.xz*27.));
        float dust=salts(floor(vDistrict.xz*11.15));
        float grit=salts(floor(vDistrict.xz*78.));
        float wear=.81+.27*salts(floor(p.x*.65)*vec2(1.,6.4));
        float rough=(.832+.29*dust)*(.615+.691*ballast)*(.795+.269*grit);
        float gap=smoothstep(.331,.588,p.y);
        diffuseColor.rgb*=wear*(.497+.503*gap)*mix(.919,rough,fade);
      }else if(kind==5.){
        diffuseColor.rgb*=.828+.162*salts(floor(p*19.))*fade;
      }else if(kind==7.){
        float gap=1.-smoothstep(.015,.042+aa.x,abs(mod(p.x,.217)-.105));
        diffuseColor.rgb*=.936-.616*gap*fade;
      }else if(kind==11.){
        float timber=abs(fract(p.x*6.21)-.5)*.161;
        float seam=1.-smoothstep(.0,.007+aa.x,timber);
        float knot=salts(vec2(floor(p.x*6.21)+id,floor(p.y*.43)));
        float base=1.-.48*(1.-smoothstep(-.27,.69,p.y));
        diffuseColor.rgb*=base*(.937+fade*(.147*knot-.383*seam));
        float d=length(vViewPosition);
        // Windows in the distant village merge to a few pools of
        // warm light. Near houses have individual glass and mullions.
        if(d>145.){
          vec2 c=p/vec2(2.98,2.77);
          vec2 opening=1.-smoothstep(vec2(.159,.254),vec2(.224,.27),abs(fract(c)-.5));
          float amount=opening.x*opening.y*smoothstep(.097,.67,p.x)*smoothstep(.0,.32,p.y);
          amount*=smoothstep(145.,239.,d)*(.23+.77*step(.53,salts(floor(c)+id)));
          diffuseColor.rgb*=1.-.76*amount;
          totalEmissiveRadiance+=vec3(1.63,.732,.211)*amount*(marquee+.471*uDusk);
        }
      }else if(kind==13.){
        float zinc=abs(fract(p.x*3.16)-.5);
        diffuseColor.rgb*=.946+fade*(.182*salts(floor(p*3.16))-.383*step(.42,zinc));
      }else if(kind==14.){
        float view=1.-abs(dot(normal,normalize(vViewPosition)));
        vec3 reflection=mix(vec3(.169,.345,.562),vec3(.617,.312,.196),uDusk);
        float occupied=.133+.867*step(.49,salts(vec2(id)));
        totalEmissiveRadiance+=vec3(1.91,.832,.219)*occupied*(marquee+.417*uDusk);
        totalEmissiveRadiance+=reflection*(.12+view*.47)*(1.-.782*marquee);
      }else if(kind==16.){
        vec2 grid=abs(fract(p*vec2(26.,14.)+.5)-.5);
        float fin=1.-smoothstep(.036,.094+aa.x*7.,grid.x);
        float tie=1.-smoothstep(.021,.071+aa.y*5.,grid.y);
        float plate=1.-smoothstep(.008,.015+aa.x,abs(mod(p.x+.75,1.5)-.75));
        float contrast=1.-smoothstep(.001,.015,aa.x+aa.y);
        diffuseColor.rgb*=mix(.63,.263+.67*max(tie,fin)+.41*plate,contrast);
        totalEmissiveRadiance+=vec3(.068,.085,.123)*(.23+.65*fin*contrast)*(1.-.881*marquee);
      }else if(kind==17.){
        vec2 gap=abs(fract(p*vec2(2.,4.)+.5)-.5);
        float grout=1.-smoothstep(.0,.027+aa.x,min(gap.x,gap.y));
        diffuseColor.rgb*=.89+.173*salts(floor(p*vec2(2.,4.)))-.417*grout*fade;
      }else if(kind==15.){
        float scale=id==2.?6.:16.;
        float grit=salts(floor(p*scale));
        float repairing=salts(floor(p*.55+grit*.34));
        diffuseColor.rgb*=.88+.23*grit+.126*repairing;
      }else if(kind==10.){
        vec2 u=(vec2(mod(id,8.),floor(id/8.))+mix(vec2(.009,.013),vec2(.991,.987),p))/vec2(8.,10.);
        vec3 pigment=texture2D(uSigns,u).rgb;
        float beam=pow(abs(dot(normalize(vViewPosition),normal)),4.);
        diffuseColor.rgb=pigment;
        totalEmissiveRadiance+=pigment*(.151+marquee*.222+(.105+.516*marquee)*beam);
      }
    `)
  },true)
  // The continuous distant carriageway sits only 5 cm below the detailed
  // road. Its back faces can shadow the real asphalt at grazing incidence,
  // resolving the 11–17 cm PCF texels as metre-wide stripes. Cast only
  // that layer from the soffit. Keep signs, bridge beams and rails exact.
  const depth=shadowFor(mat)
  depth.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 stock;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      if(stock.z==5.||stock.z==18.)transformed.y-=.41;
    `)
  }
  const [a,b]=kit.meshes
  const bridge=mount(root,a,mat,'Atlantic Road · concrete spans and fishing galleries')
  const rail=mount(root,b,mat,'Atlantic Road · roadside profiles and 64 shields')
  pageMesh(bridge,84,7900,2500,true)
  pageMesh(rail,42,574,202,true)
  const parts=Structure.components(kit.components!).join(root,true)
  const batches=parts.batches.map(longFittings)
  const attached:ReturnType<typeof mount>[]=[]
  let fine=true
  return {
    pavement(data:Assembly){
      const paving=mount(root,data.meshes[0],mat,'FV64 · access lanes and lay-bys',false)
      attached.push(paving)
      pageMesh(paving,93,1380,345,true)
    },
    village(data:Assembly){
      const base=mount(root,data.meshes[0],mat,'Hustadvika · gables and boathouses')
      const trim=mount(root,data.meshes[1],mat,'Hustadvika · joinery, piles and window lights')
      attached.push(base,trim)
      pageMesh(base,111,5100,2350,true)
      pageMesh(trim,36,307,137)
    },
    prepareView(camera:Camera){for(const fit of batches)fit(camera,fine)},
    update(high:boolean){
      fine=high
      parts.light(light.uniforms.night.value+.618*light.uniforms.dusk.value)
    },
    dispose(){
      for(const m of attached){root.remove(m);m.geometry.dispose()}
      root.remove(bridge,rail)
      a.dispose();b.dispose()
      parts.dispose()
      letters.dispose()
      mat.dispose()
    },
  }
}
