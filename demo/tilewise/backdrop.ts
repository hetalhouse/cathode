/**
 * The Tilewise backdrop: a starfield streaming toward the camera and a pair of scrolling grid planes (floor + ceiling) with a
 * bright centre axis — all BEHIND the game wall, so the panels hang still on one vertical plane while the world moves past.
 * It only touches the stage's THREE.Scene; the panels are not involved. Gameplay drives it: pulse() on a play, warp() on a win.
 */
import * as THREE from 'three'

const N = 1600
const X = 24, Y = 14, Z_NEAR = 3, Z_FAR = -60
const FLOOR_Y = -1.7, CEIL_Y = 2.6

export interface Backdrop {
  /** advance by dt seconds (call every frame) */
  update(dt: number): void
  /** a short speed kick — a play was made */
  pulse(strength?: number): void
  /** hold the stars at warp speed (streaks) — a win */
  warp(on: boolean): void
  dispose(): void
}

export function createBackdrop(scene: THREE.Scene, opts: { reduceMotion?: boolean } = {}): Backdrop {
  const calm = !!opts.reduceMotion
  const group = new THREE.Group(); group.name = 'tilewise-backdrop'; scene.add(group)
  scene.fog = new THREE.Fog(0x05080a, 8, 55)

  // stars: dots always; streak segments fade in with warp
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), seg = new Float32Array(N * 6)
  const palette = [new THREE.Color('#ffffff'), new THREE.Color('#9fffc4'), new THREE.Color('#ffe2a0'), new THREE.Color('#8fd0ff')]
  const place = (i: number, anywhereZ: boolean) => {
    pos[i * 3] = (Math.random() * 2 - 1) * X; pos[i * 3 + 1] = (Math.random() * 2 - 1) * Y
    pos[i * 3 + 2] = anywhereZ ? Z_FAR + Math.random() * (Z_NEAR - Z_FAR) : Z_FAR
  }
  for (let i = 0; i < N; i++) {
    place(i, true)
    const c = palette[Math.floor(Math.random() * palette.length)], b = 0.45 + Math.random() * 0.55
    col[i * 3] = c.r * b; col[i * 3 + 1] = c.g * b; col[i * 3 + 2] = c.b * b
  }
  const dotGeo = new THREE.BufferGeometry()
  dotGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); dotGeo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({ size: 0.07, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false }))
  dots.frustumCulled = false; group.add(dots)

  const segGeo = new THREE.BufferGeometry(); segGeo.setAttribute('position', new THREE.BufferAttribute(seg, 3))
  const streaks = new THREE.LineSegments(segGeo, new THREE.LineBasicMaterial({ color: 0xb8ffd8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
  streaks.frustumCulled = false; streaks.visible = false; group.add(streaks)

  // grid planes: cell = 1 world unit, so scrolling by (z mod 1) loops without a seam
  const mkGrid = (y: number, opacity: number) => {
    const g = new THREE.GridHelper(120, 120, 0x39d98a, 0x1f6b4a)
    const m = g.material as THREE.LineBasicMaterial; m.transparent = true; m.opacity = opacity; m.depthWrite = false
    g.position.set(0, y, -40); group.add(g); return g
  }
  const floor = mkGrid(FLOOR_Y, 0.42), ceil = mkGrid(CEIL_Y, 0.16)

  let scroll = 0, kick = 0, warpLevel = 0, warpTarget = 0
  const BASE = calm ? 0.12 : 1.1

  return {
    update(dt) {
      warpLevel += (warpTarget - warpLevel) * (1 - Math.exp(-dt * 3))
      kick *= Math.exp(-dt * 2.5)
      const speed = BASE + kick * 7 + warpLevel * 38
      const dz = speed * dt
      for (let i = 0; i < N; i++) { pos[i * 3 + 2] += dz; if (pos[i * 3 + 2] > Z_NEAR) place(i, false) }
      ;(dotGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true
      const showStreaks = warpLevel > 0.03
      streaks.visible = showStreaks
      if (showStreaks) {
        const trail = 0.1 + warpLevel * 3.2
        for (let i = 0; i < N; i++) {
          const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
          seg[i * 6] = x; seg[i * 6 + 1] = y; seg[i * 6 + 2] = z
          seg[i * 6 + 3] = x; seg[i * 6 + 4] = y; seg[i * 6 + 5] = z - trail
        }
        ;(segGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true
        ;(streaks.material as THREE.LineBasicMaterial).opacity = Math.min(0.9, warpLevel)
      }
      scroll = (scroll + dz) % 1
      floor.position.z = -40 + scroll; ceil.position.z = -40 + scroll
    },
    pulse(strength = 1) { if (!calm) kick = Math.min(3, kick + strength) },
    warp(on) { warpTarget = on && !calm ? 1 : 0 },
    dispose() { scene.remove(group); dotGeo.dispose(); segGeo.dispose(); scene.fog = null },
  }
}
