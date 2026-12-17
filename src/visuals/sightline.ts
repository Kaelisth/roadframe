import { Vector3, Quaternion, Vector4, type Camera, type PerspectiveCamera, type WebGLProgramParametersWithUniforms } from 'three'

/** The main camera's subject, in the sign convention of Three's vViewPosition.
 * Shadows, road reflections and the other side of the car must remain intact. */
export class Sightline {
  readonly target = { value: new Vector4(0,0,0,0) }
  private readonly position=new Vector3()
  private readonly orientation=new Quaternion()
  private mode=0

  /** The street and both small mirrors render the same materials. Never
   * project the chase camera's cutout into another point of view. */
  prepareView(camera:Camera){
    this.target.value.w=camera.layers.isEnabled(0)&&camera.position.equals(this.position)&&
      camera.quaternion.equals(this.orientation)?this.mode:0
  }

  update(camera: PerspectiveCamera, x: number, y: number, z: number, photographing=false) {
    camera.updateMatrixWorld()
    const point = this.target.value.set(x, y + .76, z, 1).applyMatrix4(camera.matrixWorldInverse).multiplyScalar(-1)
    // In-car view and inspection cameras beyond the follow rig do not cut.
    this.position.copy(camera.position)
    this.orientation.copy(camera.quaternion)
    point.w = this.mode = photographing?0:point.z > 54 && point.z < 165 ? 2 : point.z > 2 && point.z < 20 ? 1 : 0
  }

  apply(shader: WebGLProgramParametersWithUniforms, facade = false) {
    shader.uniforms.uSight = this.target
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uSight;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (uSight.w > .5 && vViewPosition.z < uSight.z + .75) {
          float depth = max(.001, vViewPosition.z);
          float t = depth / uSight.z;
          vec2 offset = vViewPosition.xy - uSight.xy * t;
          // Iris around the sightline. In the miniature view open a much
          // wider cut for tall towers between the orbit and the street.
          bool aerial = uSight.w > 1.5;
          float r = aerial ? mix(52.,5.2,clamp(t,0.,1.)) : mix(2.8,1.56,t);
          float edge = length(offset * vec2(1.,aerial ? 1.10 : 1.18));
          float keep = smoothstep(r*.81,r,edge) * smoothstep(1.7,3.2,depth);
          float noise = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
          ${facade ? `
          // A parallel side wall in a narrow lane may be centimetres from
          // the lens without ever crossing the line between camera and car.
          vec3 planeNormal = normalize(vNormal);
          float beyond = dot(planeNormal, uSight.xyz-vViewPosition);
          keep = max(keep, (1.-smoothstep(-.15,.04,beyond)) * (aerial ? 0. : 1.));` : ''}
          if (keep <= noise) discard;
        }`)
  }
}
