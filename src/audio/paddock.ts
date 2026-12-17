import type { Race, RacePose } from '../game/race'
import type { Driver } from '../game/session'
import { engineNote } from '../vehicle/gearbox'

/** Resolve both cars in the listener's frame. Deriving Doppler from physical
 * velocities avoids a spurious chirp when the world origin moves. */
export function relativeSound(car:RacePose,me:Driver){
  const x=car.x-me.x,z=car.z-me.z
  const r=Math.hypot(x,z)
  const s=Math.sin(me.heading),c=Math.cos(me.heading)
  const dx=car.speed*Math.sin(car.heading)-(me.vx??s*me.speed)
  const dz=-car.speed*Math.cos(car.heading)-(me.vz??-c*me.speed)
  const radial=(dx*x+dz*z)/Math.max(.9,r)
  const pitch=343/(343+Math.max(-58,Math.min(58,radial)))
  const pan=(x*c+z*s)/Math.max(3,r)
  const fade=Math.max(0,1-r/88)/(1+(r/11)**1.68)
  return {pitch,pan,fade}
}

function channel(ctx:AudioContext,out:AudioNode,index:number){
  const tone=ctx.createOscillator()
  const filter=ctx.createBiquadFilter(),gain=ctx.createGain()
  const pan=ctx.createStereoPanner?.()
  tone.type=index===0?'triangle':'sawtooth'
  filter.type='lowpass'
  filter.frequency.value=235
  filter.Q.value=.79
  gain.gain.value=0
  tone.connect(filter)
  filter.connect(gain)
  gain.connect(pan??out)
  pan?.connect(out)
  tone.start()
  let gear=0
  const note=[.757,.933,1.162][index]
  return {
    update(now:number,c:RacePose,listener:Driver,count:number){
      const {pitch,pan:side,fade}=relativeSound(c,listener)
      const load=count?1-.16*count:c.braking?.06:.81
      const engine=engineNote(c.speed,load,gear)
      const rpm=engine.rpm*note*pitch
      gear=engine.gear
      pan?.pan.setTargetAtTime(side,now,.051)
      tone.frequency.setTargetAtTime(rpm/30,now,.054)
      filter.frequency.setTargetAtTime(200+rpm*.107+load*191,now,.061)
      gain.gain.setTargetAtTime(c.finish?0:(.051+load*.041)*fade,now,.055)
    },
    dispose(){
      tone.stop()
      tone.disconnect()
      filter.disconnect()
      gain.disconnect()
      pan?.disconnect()
    },
  }
}

/** All tones stay behind the same opt-in master gain as the player's car. */
export function paddock(ctx:AudioContext,master:AudioNode){
  const channels=[0,1,2].map(i=>channel(ctx,master,i))
  const bulb=ctx.createOscillator(),bell=ctx.createGain()
  bulb.type='sine'
  bell.gain.value=0
  bulb.connect(bell)
  bell.connect(master)
  bulb.start()
  let lamp=-1,last:Race|undefined
  return {
    update(race:Race,driver:Driver){
      const now=ctx.currentTime
      if(last!==race){lamp=-1;last=race}
      if(lamp!==race.countdown){
        lamp=race.countdown
        if(lamp||race.clock<.42){
          bulb.frequency.setValueAtTime(lamp?523.25:1046.5,now)
          bell.gain.cancelScheduledValues(now)
          bell.gain.setValueAtTime(0,now)
          bell.gain.linearRampToValueAtTime(.102,now+.008)
          bell.gain.setTargetAtTime(0,now+(lamp?.052:.24),.025)
        }
      }
      for(const c of race.cars)channels[c.id].update(now,c,driver,lamp)
    },
    dispose(){
      for(const c of channels)c.dispose()
      bulb.stop()
      bulb.disconnect()
      bell.disconnect()
    },
  }
}
