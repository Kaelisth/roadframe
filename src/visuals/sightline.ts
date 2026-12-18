import { Mesh, MeshStandardMaterial, MeshBasicMaterial, type Object3D, Vector3, Quaternion, Vector4, type Camera, type PerspectiveCamera, type WebGLProgramParametersWithUniforms } from 'three'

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
    const miniature=point.z>54 && point.z<165 && Math.hypot(point.x,point.y)<.098*point.z
    point.w = this.mode = photographing?0:miniature?2:point.z > 2 && point.z < 20 ? 1 : 0
  }

  /** A shopfront lives outside the streamed envelope. Fade the metal,
   * glass, interiors and LED cabinets with the same aperture as the wall
   * instead of exposing the back of the billboard in the miniature view.
   * The stage owns its materials and calls this once before first render. */
  shopfronts(root:Object3D){
    const seen=new Set<MeshStandardMaterial|MeshBasicMaterial>()
    root.traverse(child=>{
      if(!(child instanceof Mesh))return
      const material=child.material
      if(!(material instanceof MeshStandardMaterial || material instanceof MeshBasicMaterial)||seen.has(material))return
      seen.add(material)
      const key=material.customProgramCacheKey()
      const compile=material.onBeforeCompile.bind(material)
      material.customProgramCacheKey=()=>key+'-shop-aperture'
      material.onBeforeCompile=(shader,renderer)=>{
        compile(shader,renderer)
        if(material instanceof MeshBasicMaterial){
          // Basic materials do not normally export a view-space position.
          const varying='varying vec3 vViewPosition;\n'
          shader.vertexShader=varying+shader.vertexShader.replace('#include <project_vertex>',
            '#include <project_vertex>\nvViewPosition = -mvPosition.xyz;')
          shader.fragmentShader=varying+shader.fragmentShader
        }
        // Frame members are instanced with +Z pointing out of the shop.
        // Cutting a hole through a corner must not expose the full blank
        // back panel of a screen on the opposite side of the building.
        if(material instanceof MeshStandardMaterial && material.name==='Painted structural steel and cut stone'){
          shader.vertexShader='uniform vec4 uSight;\n'+shader.vertexShader.replace('#include <project_vertex>',`
            #include <project_vertex>
            #ifdef USE_INSTANCING
              if(uSight.w>.5 && -mvPosition.z<uSight.z+1.){
                vec3 facing=mat3(modelViewMatrix)*instanceMatrix[2].xyz;
                if(dot(facing,mvPosition.xyz)>0.)gl_Position=vec4(2.,0.,2.,1.);
              }
            #endif`)
        }
        this.apply(shader)
      }
    })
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
          // The miniature lens needs a roughly constant screen-space
          // aperture. Widening it near the lens cut out half the roofs
          // of buildings that never obscured the car in the first place.
          bool aerial = uSight.w > 1.5;
          float r = aerial ? mix(1.27,5.74,clamp(t,0.,1.)) : mix(2.8,1.56,t);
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
