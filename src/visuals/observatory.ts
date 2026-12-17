import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Matrix3, Points, ShaderMaterial, Vector3,
  type IUniform,
} from 'three'
import source from '../data/sky/icrf.bin?url&inline'
import { cloudsGLSL } from './clouds'

const rad=Math.PI/180
/** ICRF equatorial unit vectors to east, up, south. This is a late
 * summer night art direction, not a real-time ephemeris. A fixed local
 * sidereal hour avoids a different composition on every page load. */
export function toHorizon(lat:number,siderealHours:number,out=new Matrix3()){
  const a=siderealHours*15*rad,b=lat*rad
  const c=Math.cos(a),s=Math.sin(a),u=Math.cos(b),v=Math.sin(b)
  return out.set(-s,c,0,u*c,u*s,v,v*c,v*s,-u)
}

export function skyVector(azimuth:number,altitude:number,target=new Vector3()){
  const a=azimuth*rad,b=altitude*rad
  return target.set(Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b))
}

/** Peaks isolated in the rendered NASA sky map. Use the measured
 * directions and relative brightness, independent of the dome's pixels. */
export function resolveStars(){
  const bytes=Uint8Array.from(atob(source.slice(source.indexOf(',')+1)),c=>c.charCodeAt(0))
  const centers=new Float32Array(bytes.length/5*3),photometry=new Float32Array(bytes.length/5*2)
  for(let i=0,j=0;i<bytes.length;i+=5,j++){
    const key=bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16
    const ra=(.5-((key&4095)+.5)/4096)*Math.PI*2
    const dec=(((key>>12)+.5)/2048-.5)*Math.PI
    centers[3*j]=Math.cos(dec)*Math.cos(ra)
    centers[3*j+1]=Math.cos(dec)*Math.sin(ra)
    centers[3*j+2]=Math.sin(dec)
    photometry[2*j]=bytes[i+3]/255
    photometry[2*j+1]=bytes[i+4]/127.5-1
  }
  return {centers,photometry}
}

/** One batched point field. Only the High night sky calls it. Use
 * camera rotation only, just like the sky dome. Per-vertex attenuation
 * uses the same animated cloud field as the main sky shader. */
export function stellarField(uniforms:Record<string,IUniform>){
  const geometry=new BufferGeometry()
  const {centers,photometry}=resolveStars()
  geometry.setAttribute('position',new Float32BufferAttribute(centers,3))
  geometry.setAttribute('photometry',new Float32BufferAttribute(photometry,2))
  const material=new ShaderMaterial({
    uniforms,transparent:true,blending:AdditiveBlending,depthWrite:false,
    vertexShader:/*glsl*/`
      attribute vec2 photometry;
      uniform mat3 uHorizon;
      uniform float uDark,overcast,night,dusk,uPixelScale;
      uniform vec3 sunVector,cloudLight;
      varying vec3 tone;
      ${cloudsGLSL}
      void main(){
        vec3 p=uHorizon*position;
        vec3 ray=mat3(viewMatrix)*p;
        gl_Position=projectionMatrix*vec4(ray,1.);
        gl_Position.z=gl_Position.w;
        gl_PointSize=1.;
        tone=vec3(0.);
        if(p.y<=.006||ray.z>0.||abs(gl_Position.x)>gl_Position.w||abs(gl_Position.y)>gl_Position.w)return;
        float angle=max(0.,dot(p,sunVector));
        float cover=0.;
        cloudscape(p,vec3(0.),vec3(.6),angle,cover);
        float u=photometry.x;
        float horizon=smoothstep(.009,.103,p.y);
        float twinkle=.937+.063*sin(dot(p,vec3(11212.,32515.,43255.))+clock*(2.+3.1*u));
        float sky=horizon*twinkle*(1.-cover)*(1.-.972*pow(angle,120.));
        float light=mix(.019,.245,uDark);
        float shimmer=light*(.14+u*1.34+u*u*5.3);
        float warm=photometry.y;
        tone=vec3(.89+.42*warm,.942+.047*warm,1.-.47*warm)*sky*shimmer;
        gl_PointSize=clamp((1.78+2.42*u)*uPixelScale,1.67,9.);
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 tone;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r2=dot(p,p);
        gl_FragColor=vec4(tone*(exp(-16.*r2)+.134*exp(-6.*r2)),1.);
      }`,
  })
  const stars=new Points(geometry,material)
  stars.name='Celestial sphere · J2000'
  stars.frustumCulled=false
  stars.visible=false
  stars.renderOrder=-10
  return stars
}
