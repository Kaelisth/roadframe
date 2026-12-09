import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { CameraRig } = await server.ssrLoadModule('/src/core/cameraRig.ts')
const { wiperAngle } = await server.ssrLoadModule('/src/ui/cockpit.ts')

test('each camera keeps its complete relative pose during a moving origin shift', () => {
  for (const mode of ['chase','cockpit','tiltshift']) {
    const camera = new PerspectiveCamera(), rig = new CameraRig(camera)
    rig.setMode(mode)
    const car = new Vector3(2060,.4,-51)
    rig.follow(car,1.1,.016,true,13)
    car.x += .3
    rig.follow(car,1.14,.016,false,14)
    const relative = camera.position.clone().sub(car)
    const orientation = camera.quaternion.clone()
    const fov = camera.fov
    const dx = -car.x, dz = -car.z
    rig.shift(dx,dz)
    car.x += dx
    car.z += dz
    rig.follow(car,1.14,0,false,14)
    assert.ok(camera.position.clone().sub(car).distanceTo(relative) < 1e-9, mode)
    assert.ok(camera.quaternion.angleTo(orientation) < 1e-6, mode)
    assert.equal(camera.fov,fov)
  }
})

test('cockpit stays attached to its seat and tiltshift returns directly to a 29 degree overview', () => {
  const camera = new PerspectiveCamera(), rig = new CameraRig(camera)
  const car = new Vector3(6,.37,-11)
  rig.follow(car,0,1/60,true,0)
  assert.equal(camera.fov,56)
  const chase = camera.position.clone()
  rig.setMode('cockpit')
  rig.follow(car,0,0,false,0,-1)
  assert.ok(camera.position.distanceTo(new Vector3(5.64,1.48,-11)) < 1e-6)
  assert.equal(camera.fov,70)
  rig.follow(car,Math.PI/2,1/120,false,0,1)
  assert.ok(camera.position.distanceTo(new Vector3(6,1.48,-10.64)) < 1e-6)
  assert.ok(camera.getWorldDirection(new Vector3()).x > .99)
  rig.setMode('tiltshift')
  rig.follow(car,0,0)
  assert.equal(camera.fov,29)
  assert.ok(camera.position.y-car.y>70)
  rig.setMode('chase')
  rig.follow(car,0,0)
  assert.ok(camera.position.distanceTo(chase) < 1e-9)
  rig.follow(car,0,0,true,120/3.6)
  assert.equal(camera.fov,65)
})

test('wipers sweep out, return, and remain parked between strokes', () => {
  assert.ok(wiperAngle(.92) - wiperAngle(0) > 1.8)
  assert.ok(Math.abs(wiperAngle(1.84) - wiperAngle(0)) < 1e-8)
  assert.equal(wiperAngle(2.5),wiperAngle(0))
  assert.ok(Math.abs(wiperAngle(.5) - wiperAngle(3.1)) < 1e-8)
})

test('switching to the driver seat hides the full exterior while preserving its working light', async () => {
  const { Group, Mesh, BoxGeometry, MeshBasicMaterial, SpotLight } = await import('three')
  const { TestCar } = await server.ssrLoadModule('/src/vehicle/testCar.ts')
  const root = new Group(), sprung = new Group()
  const shape = new BoxGeometry(), paint = new MeshBasicMaterial()
  const body = new Mesh(shape,paint), wheel = new Mesh(shape,paint), headlight = new SpotLight()
  sprung.add(body,headlight,headlight.target)
  root.add(sprung,wheel)
  const car = { mesh: root }
  try {
    for (const visible of [false,true,false]) {
      TestCar.prototype.setExteriorVisible.call(car,visible)
      assert.equal(body.visible,visible)
      assert.equal(wheel.visible,visible)
      const active = []
      root.traverseVisible(node => active.push(node))
      assert.ok(active.includes(headlight) && active.includes(headlight.target))
    }
  } finally { shape.dispose(); paint.dispose(); headlight.dispose() }
})
