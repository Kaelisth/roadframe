import {
  BufferGeometry,DataTexture,Float32BufferAttribute,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping,
} from 'three'
import { FIELD_SIZE,type Relief } from '../map/terrainDecode'

/** Small periodic, directional wave spectrum. Sum the real Fourier modes
 * once, including the two analytic slopes. The shader advects the resulting
 * fields in three independent wavelength bands at their own phase speeds.
 * No per-frame FFT or additional height/normal render target is needed. */
export function swell(n:128|256=256){
  const mask=n-1, modes=n===128?72:112
  const cos=new Float32Array(n),height=new Float32Array(n*n)
  const dx=new Float32Array(n*n),dz=new Float32Array(n*n)
  let state=189013
  const rnd=()=>((state=Math.imul(state,1664525)+1013904223>>>0)>>>8)/16777216
  for(let i=0;i<n;i++)cos[i]=Math.cos(i*Math.PI*2/n)
  let variance=0,slope=0
  for(let mode=0;mode<modes;mode++){
    const f=2.6*2**(3.83*(mode+rnd())/modes)
    const spread=(rnd()+rnd()-1)*(.862+.94*mode/modes)
    const a=Math.round(f*Math.cos(spread)),b=Math.round(f*Math.sin(spread))
    if(!a&&!b)continue
    const q=Math.sqrt(a*a+b*b)
    const weight=Math.exp(-.65*(5.9/q)**4)*Math.sqrt(-Math.log(.01+.98*rnd()))/q
    const phase=Math.floor(rnd()*n)
    variance+=.5*weight*weight
    slope+=.5*weight*weight*q*q
    for(let y=0,k=0;y<n;y++){
      for(let x=0,index=y*b+phase;x<n;x++,k++,index+=a){
        const h=cos[index&mask]*weight,g=cos[(index+n/4)&mask]*weight
        height[k]+=h
        dx[k]+=g*a
        dz[k]+=g*b
      }
    }
  }
  const bytes=new Uint8Array(n*n*4)
  const h=1/Math.sqrt(variance),m=1/Math.sqrt(slope)
  const encode=(v:number)=>Math.min(255,Math.max(0,Math.round(127.5+39*v)))
  for(let i=0;i<n*n;i++){
    bytes[i*4]=encode(h*height[i])
    bytes[i*4+1]=encode(m*dx[i])
    bytes[i*4+2]=encode(m*dz[i])
    // A crest is easier to track after mip filtering if it is marked
    // before interpolation. Distinct from the fine, airborne spray.
    bytes[i*4+3]=Math.round(255*Math.min(1,Math.max(0,(height[i]*h-1.03)*.87))**1.3)
  }
  const chart=new DataTexture(bytes,n,n)
  chart.name='Pacific swell · elevation, gradient, crest'
  chart.wrapS=chart.wrapT=RepeatWrapping
  chart.magFilter=LinearFilter
  chart.minFilter=LinearMipmapLinearFilter
  chart.generateMipmaps=chart.needsUpdate=true
  return chart
}

/** Rows follow the smoothed waterline. Their ends and the deep sea roll
 * off geometrically, preserving a fine band within the breaking zone
 * without tessellating 500 square kilometres of empty horizon. */
export function waveGrid(survey:Relief,high:boolean){
  const geometry=new BufferGeometry()
  const {floor,ecology}=survey
  const positions:number[]=[],solar:number[]=[],indices:number[]=[]
  const bank=new Int16Array(513)
  for(let j=0;j<513;j++){
    let i=120
    while(i<325 && floor[i+j*513]<2.1)i++
    bank[j]=(i-256)*8
  }
  const ends=[1944,2100,2350,2740,3380,4380,5780,7560,9650,11750]
  const rows=high?448:160,width=high?58:25
  const flanks=high?[296,422,616,882,1270,1780,2340,3300,4740,6540,8980,11750]:ends
  const columns=width+1+2*flanks.length
  const pad=high?191.:249.
  const cell=(q:number)=>Math.max(0,Math.min(FIELD_SIZE-1,Math.floor((Math.asinh(q/480)/6.48+.5)*FIELD_SIZE)))
  for(let j=-ends.length;j<=rows+ends.length;j++){
    const z=j<0?-ends[-j-1]:j>rows?ends[j-rows-1]:(j/rows-.5)*3696
    const f=Math.round(z/8+256)
    let middle=0
    for(let k=-6;k<=6;k++)middle+=bank[Math.max(0,Math.min(512,f+k))]*(7-Math.abs(k))/49
    const iz=cell(z)
    for(let i=-flanks.length;i<=width+flanks.length;i++){
      const x0=i<0?-flanks[-i-1]:i>width?flanks[i-width-1]:pad*(2*i/width-1)
      const x=x0+middle*(1-Math.min(1,Math.abs(x0)/4500))
      const id=(iz*FIELD_SIZE+cell(x))*4
      const n=positions.length/3
      const falloff=Math.max(0,Math.min(1,(pad+114-Math.abs(x0))/202,(1950-Math.abs(z))/376))
      positions.push(x,falloff,z)
      solar.push(ecology[id+2]/255,ecology[id+3]/255)
      if(i>-flanks.length&&j>-ends.length)
        indices.push(n-columns-1,n-1,n-columns,n-columns,n-1,n)
    }
  }
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('insolation',new Float32BufferAttribute(solar,2))
  geometry.setIndex(indices)
  return geometry
}
