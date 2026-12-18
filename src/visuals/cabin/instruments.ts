import { CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import {displayPlanes,showTrip,tripReading,type Onboard} from './tripmaster'
import { analogue } from './analogue'
import { garage,type VehicleModel } from '../../vehicle/garage'
import {engineNote,gearText,type TachReading} from '../../vehicle/gearbox'

/** Just the luminous LCD is a canvas. The sunshade, surround, aluminium
 * insert, paddles, wheel and gloves are physical moving parts. */
export function instruments(model:VehicleModel,side:1|-1=1){
  if(model==='s72')return analogue()
  const screen=document.createElement('canvas')
  screen.width=576
  screen.height=model==='r4'?476:288
  const g=screen.getContext('2d',{alpha:false})!
  const map=new CanvasTexture(screen)
  map.name='Digital tachometer'
  map.colorSpace=SRGBColorSpace
  map.generateMipmaps=false
  map.minFilter=LinearFilter
  const material=new MeshBasicMaterial({map,fog:false})
  material.color.setScalar(1.56)
  const panel=new PlaneGeometry(.369,.1845)
  const mesh=new Mesh(model==='r4'?displayPlanes(panel,side):panel,material)
  mesh.name='Driver · instruments'
  mesh.position.set(0,-.384,-.800)
  const race=model==='apex'||model==='r4',classic=model==='spyder'
  const hyper=model==='vx'
  const accent=hyper?'#ffc37b':model==='r4'?'#71fae5':race?'#d5ff3a':classic?'#ffca8a':'#ff8935'
  const bg=g.createLinearGradient(0,0,0,288)
  bg.addColorStop(0,classic?'#22201c':'#16202d')
  bg.addColorStop(1,'#020406')
  const start=-.844*Math.PI,arc=.688*Math.PI
  const ivory='#e5f1ff',muted='#98b5bc'
  function band(from:number,to:number,r:number,width:number,color:string) {
    g.beginPath()
    g.arc(288,236,r,start+from*arc,start+to*arc)
    g.lineWidth=width;g.strokeStyle=color;g.stroke()
  }
  function label(txt:string,x:number,y:number,size:number,color:string,display=false) {
    g.textAlign='center'
    g.fillStyle=color
    g.font=display?`italic 800 ${size}px Barlow, sans-serif`:`650 ${size}px Inter, sans-serif`
    g.fillText(txt,x,y)
  }
  let last='',gear=0,hold=.06
  function update(dt:number,speed:number,throttle:number,brake:boolean,cruise:boolean,tach?:TachReading,onboard?:Onboard,compact=false,wingAngle=0) {
    const note=tach??engineNote(speed,throttle,gear)
    gear=note.gear
    const speedLabel=String(Math.round(Math.abs(speed)*3.6))
    const letter=gearText(speed,throttle,note)
    hold+=dt
    if(hold<1/30 && dt>0)return
    const nav=model==='r4'&&onboard?tripReading(onboard):undefined
    const degrees=Math.round(wingAngle*180/Math.PI)
    const key=[degrees,speedLabel,Math.floor(note.rpm/32),letter,+brake,+cruise,+!!tach?.light,nav,+compact].join('/')
    if(last===key)return
    last=key;hold=0
    g.fillStyle=bg;g.fillRect(0,0,576,288)
    if(hyper){
      // Two stepped banks share the 8650 rpm red line. The air-brake
      // readout samples the very same hinge as the exterior model.
      const revs=note.rpm*.001
      for(let i=0;i<45;i++){
        const x=64+i*10,y=43-12*Math.sin(i/45*Math.PI)
        g.fillStyle=i*.2>revs?'#3d3b40':i<32?accent:i<40?'#fc964b':'#ff3421'
        g.fillRect(x,y,8,16+i%5*.5)
        if(i%5===0)label(String(i/5),x+5,y+39,17,i<40?ivory:'#ff7143')
      }
      const deployed=degrees>10
      label('AERO',134,226,16,muted,true)
      label(String(degrees)+'°',134,254,24,deployed?'#ff6844':accent,true)
      label('RPM',443,226,16,muted,true)
      label(String(Math.round(note.rpm/10)*10),443,254,24,ivory,true)
    }else if(race){
      for(let j=0;j<28;j++){
        const enabled=j*215<note.rpm
        g.fillStyle=!enabled?'#253444':j<18?accent:j<23?'#ff9e21':'#ff3316'
        g.fillRect(64+j*16,28,13,18)
      }
      for(let j=0;j<=7;j++)label(String(j),70+j*62,69,17,j>5?'#ff6943':ivory)
    }else{
      band(0,1,211,12,'#273445')
      band(.813,1,211,11,'#692424')
      band(0,note.rpm/7000,211,11,note.rpm>5300?'#ff462e':accent)
      for(let j=0;j<=35;j++){
        band(j/35-.002,j/35+.002,213,j%5===0?23:10,j>29?'#ff6442':ivory)
        if(j%5===0){
          const a=start+arc*j/35
          label(String(j/5),288+184*Math.cos(a),244+184*Math.sin(a),22,j<30?ivory:'#ff674e')
        }
      }
    }
    label(speedLabel,288,race||hyper?171:162,hyper?101:race?117:112,ivory,true)
    label('KM/H',288,188,20,muted)
    g.beginPath()
    g.roundRect(389,122,56,59,10)
    g.fillStyle=tach?.light?'#ff793d':accent;g.fill()
    label(letter,417,letter.length>1?164:168,letter.length>1?31:47,'#151515',true)
    if(nav && compact && !tach?.light){
      label(nav[0],152,144,38,brake?'#ff722d':accent,true)
      label(nav[1],152,181,22,ivory)
    }else label(brake?'BRAKE':cruise?'CRUISE':tach?.manual?(tach.light?'SHIFT':'MAN'):'AUTO',161,157,19,brake?'#ff4525':'#89f1d0')
    label(garage[model].name.toUpperCase(),288,236,22,accent,true)
    if(nav)showTrip(g,nav)
    map.needsUpdate=true
  }
  return {mesh,update,dispose(){
    mesh.removeFromParent()
    mesh.geometry.dispose();material.dispose();map.dispose()
    screen.width=screen.height=0
  }}
}
