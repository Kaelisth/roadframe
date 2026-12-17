import { CanvasTexture, RepeatWrapping, type Texture } from 'three'

/** Cylindrical mould marks in wheel coordinates. The red channel describes
 * the stamped shoulder and the green channel is the compound inspection ink.
 * Never allocate a canvas in map-only mode or in the simulation tests. */
export function sidewall():Texture|null{
  if(typeof document==='undefined')return null
  const c=document.createElement('canvas')
  c.width=2048;c.height=96
  const g=c.getContext('2d')!
  g.fillStyle='#000'
  g.fillRect(0,0,2048,96)
  const letters=(text:string,x:number,y:number,step:number,size:number,ink=false)=>{
    g.fillStyle=ink?'#0f0':'#f00'
    g.textAlign='center'
    g.font=`italic 900 ${size}px Arial,sans-serif`
    const start=x-step*(text.length-1)*.5
    for(let i=0;i<text.length;i++)g.fillText(text[i],start+step*i,y,step*.955)
  }
  g.save()
  g.translate(0,35)
  g.scale(1,1.34)
  letters('ROADFRAME',506,20,24,31,true)
  letters('275 / 40  ZR 20',1536,18,16,21)
  letters('OUTSIDE',1010,16,14,20)
  letters('RF · SPORT',1893,17,16,22,true)
  letters('TW 280',173,17,14,20)
  for(const x of [327,656,1178,1716]){
    for(let i=0;i<3;i++){
      g.fillStyle=i===2?'#0f0':'#f00'
      g.beginPath();g.moveTo(x+i*14,18);g.lineTo(x+i*14+9,18)
      g.lineTo(x+i*14+21,-2);g.lineTo(x+i*14+12,-2)
      g.closePath();g.fill()
    }
  }
  g.restore()
  g.fillStyle='#f00'
  for(let x=0;x<2048;x+=16){
    g.fillRect(x,75,x%64===0?8:2,x%64===0?8:4)
  }
  const map=new CanvasTexture(c)
  map.name='Tyres · mould plate'
  map.wrapS=RepeatWrapping
  map.anisotropy=4
  return map
}

export const lettering=`
  // Avoid a seam at -pi and avoid aliasing the slanted centre grooves.
  vec2 uv=vec2(.25-sign(vTire.x)*theta*.15915494,.5+(radius-.30)*11.62);
  float small=1.-smoothstep(.008,.036,fwidth(radius));
  vec2 stamp=texture2D(uRubber,uv).rg*small;
  if (radius>.249) {
    float phase=abs(vTire.x);
    float stripe=theta*9.5493-phase*5.;
    float fade=1.-smoothstep(.19,.74,fwidth(stripe));
    float cut=1.-smoothstep(.05,.13,abs(fract(stripe)-.5));
    diffuseColor.rgb*=1.-.69*cut*fade*smoothstep(.31,.337,radius);
    float scallop=abs(fract(theta*35.+.09*cos(233.*radius))-.5);
    float rib=1.-smoothstep(.1,.21,scallop);
    float height=smoothstep(.273,.291,radius)*(1.-smoothstep(.326,.342,radius));
    diffuseColor.rgb*=1.+rib*.22*height*(1.-smoothstep(.03,.52,fwidth(theta)*35.));
    diffuseColor.rgb+=vec3(.032,.034,.037)*stamp.r + vec3(.238,.235,.214)*stamp.g;
  }
`
