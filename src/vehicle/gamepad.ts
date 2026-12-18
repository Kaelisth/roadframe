/** Standard Web Gamepad mapping. No device IDs are saved and no mapping
 * is guessed for unrecognised hardware. */
export interface AnalogDrive {
  pedal: number
  steering: number
  boost: boolean
  handbrake: boolean
  pan?:number
  tilt?:number
}
export type PadCommand = 'camera' | 'recenter' | 'pause' | 'shiftUp' | 'shiftDown' | 'walk'

function deadzone(value: number, threshold: number) {
  if (!Number.isFinite(value) || Math.abs(value) < threshold) return 0
  return Math.sign(value) * Math.min(1, (Math.abs(value)-threshold)/(1-threshold))
}

export class GamepadInput {
  private index = -1
  private buttons = 0
  private blocked = false
  private locked = false
  private readonly drive: AnalogDrive = {pedal:0,steering:0,boost:false,handbrake:false}

  /** Require neutral after changing between on-foot and wheel controls. */
  releasePedals() { this.locked=true }

  read(enabled: boolean, command: (input: PadCommand) => void) {
    if (this.blocked || typeof navigator.getGamepads !== 'function') return
    let pads: readonly (Gamepad | null)[]
    try {
      pads = navigator.getGamepads()
    } catch (error) {
      // Some embedded previews disallow this API through Permissions Policy.
      if (!(error instanceof DOMException)) throw error
      this.blocked = true
      return
    }
    return this.sample(pads,enabled,command)
  }

  sample(pads: readonly (Gamepad | null)[], enabled: boolean, command: (input: PadCommand) => void) {
    let pad = pads[this.index]
    if (!pad?.connected || pad.mapping!=='standard') {
      pad = pads.find(p=>p?.connected && p.mapping==='standard') ?? null
      this.index = pad?.index ?? -1
      this.buttons = 0
    }
    if (!pad) { this.locked = false; return }
    const b = pad.buttons
    const steer = deadzone(pad.axes[0],.135)
    const pedal = deadzone(b[7]?.value ?? 0,.045) - deadzone(b[6]?.value ?? 0,.045)
    const buttons = (b[3]?.pressed ? 1 : 0) | (b[1]?.pressed ? 2 : 0) | (b[9]?.pressed ? 4 : 0)
      | (b[4]?.pressed ? 8 : 0) | (b[5]?.pressed ? 16 : 0) | (b[10]?.pressed ? 32 : 0)
    const pressed = buttons & ~this.buttons
    this.buttons = buttons
    if (!enabled) {
      // Releasing the pedals before play resumes avoids a launch when an
      // input, the city map or another browser tab had the user's focus.
      this.locked = !!pedal
      return
    }
    if (pressed & 4) command('pause')
    else if (pressed & 32) command('walk')
    else if (pressed & 1) command('camera')
    else if (pressed & 2) command('recenter')
    else if ((pressed&24)===8) command('shiftDown')
    else if ((pressed&24)===16) command('shiftUp')
    if (!pedal) this.locked = false
    this.drive.pedal = this.locked ? 0 : pedal
    this.drive.steering = steer*(.48+.52*Math.abs(steer))
    this.drive.pan=deadzone(pad.axes[2],.137)
    this.drive.tilt=-deadzone(pad.axes[3],.137)
    this.drive.boost = !!b[0]?.pressed
    this.drive.handbrake = !!b[2]?.pressed
    return this.drive
  }
}
