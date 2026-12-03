<script setup>
/**
 * Vitrina 3D del local (three.js): nevera con puerta de vidrio (bebidas y
 * helados), vitrina de repostería iluminada (postres y panadería) y un estante
 * de madera (lo demás). Cada foto (PNG recortado) se vuelve una figura con
 * grosor de verdad, parada en un platito con su precio. Tocar un producto lo
 * elige (evento `pick`). Los agotados se ven en gris y no se pueden elegir.
 *
 * items: [{ id, name, price, img, group, isAvailable, raw }]
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const props = defineProps({
  items: { type: Array, required: true },
  formatPrice: { type: Function, default: (n) => `RD$${n}` },
})
const emit = defineEmits(['pick', 'unsupported'])

const host = ref(null)
const tip = ref(null) // { x, y, name, price, available }
const hint = ref(true)

const FRIDGE = /jugo|malteada|batido|smoothie|refresco|agua|helado|frapp|limonada|bebida|soda|cerveza|té frío|te frio/i
const PASTRY = /postre|pastel|tres leches|cupcake|panader|croissant|dulce|galleta|cheesecake|waffle|brownie|bizcocho|torta|reposter|donas?|dona/i
const unitOf = (it) => {
  const s = `${it.name} ${it.group || ''}`
  if (FRIDGE.test(s)) return 'nevera'
  if (PASTRY.test(s)) return 'reposteria'
  return 'estante'
}

let renderer, scene, camera, controls, raf, resizeObs
let itemsGroup = null
const pickables = [] // meshes frontales → item
const disposables = []
const clock = new THREE.Clock()

// ------------------------------------------------------------ utilidades
const track = (o) => {
  disposables.push(o)
  return o
}
function mat(opts) {
  return track(new THREE.MeshStandardMaterial(opts))
}
function box(w, h, d, m, x, y, z, { r = 0, shadow = true } = {}) {
  const g = track(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d))
  const mesh = new THREE.Mesh(g, m)
  mesh.position.set(x, y, z)
  mesh.castShadow = shadow
  mesh.receiveShadow = true
  return mesh
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = track(new THREE.CanvasTexture(c))
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
function sign(text, color, w = 1.1) {
  const tex = canvasTex(512, 128, (ctx, cw, ch) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(4, 4, cw - 8, ch - 8, 56)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 60px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, cw / 2, ch / 2 + 3)
  })
  const m = new THREE.Mesh(track(new THREE.PlaneGeometry(w, w / 4)), track(new THREE.MeshBasicMaterial({ map: tex, transparent: true })))
  return m
}
function brand() {
  return getComputedStyle(document.documentElement).getPropertyValue('--color-brand').trim() || '#e8467c'
}

// ------------------------------------------------------------ escenario
const wood = () =>
  canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#9c6b42'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(60,35,18,${0.05 + Math.random() * 0.1})`
      ctx.lineWidth = 1 + Math.random() * 2
      const y = Math.random() * h
      ctx.beginPath()
      ctx.moveTo(0, y)
      for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x / 50 + i) * 3)
      ctx.stroke()
    }
  })

/** Unidades: dónde van los productos (filas de "repisas"). */
const UNITS = {
  nevera: { x: -2.75, w: 1.5, shelves: [0.32, 0.78, 1.24, 1.7], depth: 0.5, label: 'Nevera', color: '#0ea5e9' },
  reposteria: { x: 0, w: 2.3, shelves: [0.97, 1.3], depth: 0.5, label: 'Repostería', color: null },
  estante: { x: 2.85, w: 1.7, shelves: [0.36, 0.86, 1.36, 1.86], depth: 0.38, label: 'Estante', color: '#7a4b26' },
}

function buildRoom() {
  // piso
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(30, 16)),
    mat({
      map: canvasTex(512, 512, (ctx, w, h) => {
        const s = w / 8
        for (let i = 0; i < 8; i++)
          for (let j = 0; j < 8; j++) {
            ctx.fillStyle = (i + j) % 2 ? '#ece3d6' : '#d9cbb8'
            ctx.fillRect(i * s, j * s, s, s)
          }
      }),
      roughness: 0.8,
    }),
  )
  floor.material.map.wrapS = floor.material.map.wrapT = THREE.RepeatWrapping
  floor.material.map.repeat.set(6, 3)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  // pared del fondo con azulejos
  const wall = new THREE.Mesh(
    track(new THREE.PlaneGeometry(30, 7)),
    mat({
      map: canvasTex(512, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f6efe4'
        ctx.fillRect(0, 0, w, h)
        ctx.strokeStyle = 'rgba(150,120,90,.18)'
        for (let y = 0; y < h; y += 24) {
          for (let x = (y / 24) % 2 ? 0 : -24; x < w; x += 48) ctx.strokeRect(x, y, 48, 24)
        }
      }),
      roughness: 0.9,
    }),
  )
  wall.material.map.wrapS = wall.material.map.wrapT = THREE.RepeatWrapping
  wall.material.map.repeat.set(8, 3)
  wall.position.set(0, 3.5, -0.8)
  wall.receiveShadow = true
  scene.add(wall)

  const woodMat = mat({ map: wood(), roughness: 0.55 })
  const white = mat({ color: '#f7f5f2', roughness: 0.4 })
  const steel = mat({ color: '#cfd3d6', metalness: 0.8, roughness: 0.25 })
  const dark = mat({ color: '#2a2320', roughness: 0.5 })
  const glass = mat({ color: '#e6f4fa', transparent: true, opacity: 0.16, roughness: 0.02, depthWrite: false })
  const brandMat = mat({ color: brand(), roughness: 0.55 })

  // ---- nevera (puerta de vidrio, luz fría)
  const F = UNITS.nevera
  const fx = F.x
  // Ninguna cara coincide con la de otra pieza (si coinciden, parpadean):
  // fondo y zócalo quedan un poco hundidos y el techo sobresale un poco.
  scene.add(box(F.w + 0.1, 2.1, 0.08, white, fx, 1.07, -0.55))
  scene.add(box(0.06, 2.15, 0.7, white, fx - F.w / 2 - 0.03, 1.075, -0.2))
  scene.add(box(0.06, 2.15, 0.7, white, fx + F.w / 2 + 0.03, 1.075, -0.2))
  scene.add(box(F.w + 0.14, 0.15, 0.72, white, fx, 2.085, -0.2))
  scene.add(box(F.w + 0.08, 0.2, 0.64, dark, fx, 0.1, -0.23)) // zócalo hundido
  const glow = new THREE.Mesh(track(new THREE.PlaneGeometry(F.w, 1.9)), mat({ color: '#eaf6ff', emissive: '#d6efff', emissiveIntensity: 0.9 }))
  glow.position.set(fx, 1.1, -0.5)
  scene.add(glow)
  for (const y of F.shelves) scene.add(box(F.w - 0.01, 0.02, 0.55, mat({ color: '#dfe9ef', transparent: true, opacity: 0.7, roughness: 0.1 }), fx, y - 0.01, -0.22, { shadow: false }))
  const door = box(F.w, 1.88, 0.02, glass, fx, 1.1, 0.13, { shadow: false })
  scene.add(door)
  scene.add(box(0.04, 0.6, 0.04, steel, fx + F.w / 2 - 0.1, 1.1, 0.17)) // manija
  const fs = sign('NEVERA', '#0ea5e9', 0.9)
  fs.position.set(fx, 1.97, 0.18) // delante del techo (0.16), nunca en su misma cara
  scene.add(fs)

  // ---- vitrina de repostería (base de madera + vidrio curvo + luz cálida)
  const R = UNITS.reposteria
  scene.add(box(R.w + 0.1, 0.86, 0.72, woodMat, R.x, 0.43, -0.2, { r: 0.03 }))
  scene.add(box(R.w + 0.12, 0.2, 0.74, brandMat, R.x, 0.5, -0.2))
  scene.add(box(R.w + 0.14, 0.04, 0.78, white, R.x, 0.88, -0.2))
  scene.add(box(R.w, 0.02, 0.55, white, R.x, R.shelves[1] - 0.02, -0.28, { shadow: false }))
  const curved = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.62, 0.62, R.w, 32, 1, true, -Math.PI / 2, Math.PI / 2)),
    glass,
  )
  curved.rotation.z = Math.PI / 2
  curved.position.set(R.x, 0.9, -0.5)
  scene.add(curved)
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(track(new THREE.CircleGeometry(0.62, 24, 0, Math.PI / 2)), glass)
    side.rotation.y = sx * Math.PI / 2
    side.position.set(R.x + (sx * R.w) / 2, 0.9, -0.5)
    scene.add(side)
  }
  const warm = new THREE.Mesh(track(new THREE.PlaneGeometry(R.w, 0.03)), mat({ color: '#fff2cc', emissive: '#ffd27a', emissiveIntensity: 1.5 }))
  warm.rotation.x = Math.PI / 2
  warm.position.set(R.x, 1.5, -0.35)
  scene.add(warm)
  const rs = sign('REPOSTERÍA', brand(), 1.1)
  rs.position.set(R.x, 0.62, 0.21)
  scene.add(rs)

  // ---- estante de madera
  const S = UNITS.estante
  scene.add(box(S.w + 0.08, 2.12, 0.05, woodMat, S.x, 1.06, -0.6))
  for (const sx of [-1, 1]) scene.add(box(0.06, 2.15, 0.45, woodMat, S.x + (sx * (S.w + 0.04)) / 2, 1.075, -0.38))
  for (const y of S.shelves) scene.add(box(S.w, 0.05, 0.42, woodMat, S.x, y - 0.025, -0.39))
  scene.add(box(S.w, 0.05, 0.42, woodMat, S.x, 0.06, -0.39))
  const ss = sign('ESTANTE', '#7a4b26', 0.9)
  ss.position.set(S.x, 2.25, -0.35)
  scene.add(ss)

  // plantitas para dar vida
  const leaf = mat({ color: '#3f7d4e', roughness: 0.8 })
  const pot = mat({ color: '#b5653b', roughness: 0.8 })
  for (const x of [-4.1, 4.2]) {
    const p = box(0.4, 0.5, 0.4, pot, x, 0.25, -0.3, { r: 0.05 })
    scene.add(p)
    for (let i = 0; i < 8; i++) {
      const l = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.2 + Math.random() * 0.08, 0)), leaf)
      l.position.set(x + (Math.random() - 0.5) * 0.35, 0.7 + Math.random() * 0.6, -0.3 + (Math.random() - 0.5) * 0.3)
      l.castShadow = true
      scene.add(l)
    }
  }
}

// ------------------------------------------------------------ productos
const texCache = new Map()
function loadTex(url, gray) {
  const key = `${url}|${gray}`
  if (texCache.has(key)) return texCache.get(key)
  const p = new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const c = document.createElement('canvas')
      const max = 512
      const k = Math.min(1, max / Math.max(img.width, img.height))
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      const ctx = c.getContext('2d')
      if (gray) ctx.filter = 'grayscale(1) brightness(1.05)'
      ctx.drawImage(img, 0, 0, c.width, c.height)
      const t = track(new THREE.CanvasTexture(c))
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 4
      resolve({ tex: t, aspect: c.width / c.height })
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
  texCache.set(key, p)
  return p
}

function priceTag(text, sold) {
  const tex = canvasTex(256, 96, (ctx, w, h) => {
    ctx.fillStyle = sold ? '#9ca3af' : '#ffffff'
    ctx.beginPath()
    ctx.roundRect(6, 10, w - 12, h - 20, 24)
    ctx.fill()
    ctx.strokeStyle = sold ? '#6b7280' : brand()
    ctx.lineWidth = 6
    ctx.stroke()
    ctx.fillStyle = sold ? '#fff' : '#241a17'
    ctx.font = 'bold 40px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, w / 2, h / 2 + 2)
  })
  return new THREE.Mesh(track(new THREE.PlaneGeometry(0.3, 0.11)), track(new THREE.MeshBasicMaterial({ map: tex, transparent: true })))
}

async function buildItems() {
  if (itemsGroup) {
    scene.remove(itemsGroup)
    pickables.length = 0
  }
  const group = new THREE.Group()
  itemsGroup = group
  scene.add(group)
  const plateMat = mat({ color: '#fbfaf7', roughness: 0.25 })
  const boardMat = mat({ color: '#b98557', roughness: 0.6 })
  const shadowTex = canvasTex(64, 64, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2)
    g.addColorStop(0, 'rgba(0,0,0,.35)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, w)
  })
  const shadowMat = track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }))

  const byUnit = { nevera: [], reposteria: [], estante: [] }
  for (const it of props.items) byUnit[unitOf(it)].push(it)

  for (const [u, list] of Object.entries(byUnit)) {
    const U = UNITS[u]
    if (!list.length) continue
    // se llenan primero las repisas a la altura de los ojos
    const shelvesByEye = [...U.shelves].sort((a, b) => Math.abs(a - 1.15) - Math.abs(b - 1.15))
    const rows = U.shelves.length
    const perRow = Math.max(2, Math.ceil(list.length / rows))
    const slotW = (U.w - 0.1) / perRow
    for (let i = 0; i < list.length; i++) {
      const it = list[i]
      const row = Math.floor(i / perRow)
      if (row >= rows) break
      const col = i % perRow
      const x = U.x - U.w / 2 + 0.05 + slotW * (col + 0.5)
      const y = shelvesByEye[row]
      const z = u === 'estante' ? -0.3 : -0.2
      const g = new THREE.Group()
      g.position.set(x, y, z)
      group.add(g)

      // base: plato (repostería/estante) o nada (nevera)
      if (u !== 'nevera') {
        const plate = new THREE.Mesh(track(new THREE.CylinderGeometry(slotW * 0.36, slotW * 0.3, 0.02, 24)), u === 'estante' ? boardMat : plateMat)
        plate.position.y = 0.012
        plate.receiveShadow = true
        g.add(plate)
      }
      const sh = new THREE.Mesh(track(new THREE.PlaneGeometry(slotW * 0.8, slotW * 0.4)), shadowMat)
      sh.rotation.x = -Math.PI / 2
      sh.position.y = 0.025
      g.add(sh)

      // la foto como figura con grosor (capas apiladas)
      const sold = !it.isAvailable
      const res = it.img ? await loadTex(it.img, sold) : null
      if (itemsGroup !== group) return // se reconstruyó mientras cargaba
      const maxH = u === 'nevera' ? 0.42 : u === 'reposteria' ? 0.3 : 0.44
      const aspect = res?.aspect ?? 1
      let h = maxH
      let w = h * aspect
      if (w > slotW * 0.95) {
        w = slotW * 0.95
        h = w / aspect
      }
      const fig = new THREE.Group()
      fig.position.y = 0.03 + h / 2
      g.add(fig)
      g.userData.fig = fig
      const plane = track(new THREE.PlaneGeometry(w, h))
      if (res) {
        const layers = 9
        const depth = Math.min(0.05, w * 0.14)
        for (let k = layers; k >= 0; k--) {
          const tint = k === 0 ? 1 : 0.55 + 0.2 * (1 - k / layers)
          const m = track(
            new THREE.MeshStandardMaterial({
              map: res.tex,
              alphaTest: 0.45,
              transparent: false,
              side: THREE.DoubleSide,
              color: new THREE.Color(tint, tint, tint),
              roughness: 0.55,
            }),
          )
          const layer = new THREE.Mesh(plane, m)
          layer.position.z = -(k / layers) * depth
          fig.add(layer)
          if (k === 0) {
            layer.userData.item = it
            pickables.push(layer)
          }
        }
      } else {
        const ph = new THREE.Mesh(plane, mat({ color: '#f1e6d8' }))
        ph.userData.item = it
        pickables.push(ph)
        fig.add(ph)
      }
      // precio (o "Agotado")
      const tag = priceTag(sold ? 'Agotado' : props.formatPrice(it.price), sold)
      // parado ENCIMA de la repisa, en su borde delantero (como etiqueta de góndola)
      const tagS = Math.min(1, slotW / 0.36)
      const front = { nevera: 0.2, reposteria: 0.15, estante: 0.08 }[u]
      tag.scale.setScalar(tagS)
      tag.position.set(0, 0.03 + (0.11 * tagS) / 2, front)
      tag.rotation.x = -0.15
      g.add(tag)
      g.userData.item = it
    }
  }
}

// ------------------------------------------------------------ interacción
const raycaster = new THREE.Raycaster()
const ndc = new THREE.Vector2()
let hovered = null
let down = null
function itemAt(ev) {
  const r = renderer.domElement.getBoundingClientRect()
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
  raycaster.setFromCamera(ndc, camera)
  const hit = raycaster.intersectObjects(pickables, false)[0]
  return hit ? { item: hit.object.userData.item, obj: hit.object } : null
}
function onMove(ev) {
  const h = itemAt(ev)
  const fig = h?.obj.parent
  if (hovered && hovered !== fig) hovered.userData.target = 1
  hovered = fig || null
  if (fig) fig.userData.target = 1.18
  renderer.domElement.style.cursor = h
    ? h.item.isAvailable
      ? 'pointer'
      : 'not-allowed'
    : !ev.buttons && unitAt(ev)
      ? 'zoom-in'
      : 'grab'
  if (h) {
    const r = host.value.getBoundingClientRect()
    tip.value = {
      x: ev.clientX - r.left,
      y: ev.clientY - r.top,
      name: h.item.name,
      price: props.formatPrice(h.item.price),
      available: h.item.isAvailable,
    }
  } else tip.value = null
}
function onDown(ev) {
  hint.value = false
  down = { x: ev.clientX, y: ev.clientY }
}
function onUp(ev) {
  if (!down) return
  const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 6
  down = null
  if (moved) return
  const h = itemAt(ev)
  if (h) {
    if (h.item.isAvailable) emit('pick', h.item.raw ?? h.item)
    return
  }
  const u = unitAt(ev)
  if (u) focus(u)
}
/** Mueble (nevera / repostería / estante) bajo el cursor, por la x del punto tocado. */
function unitAt(ev) {
  const r = renderer.domElement.getBoundingClientRect()
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
  raycaster.setFromCamera(ndc, camera)
  for (const hit of raycaster.intersectObjects(scene.children, true)) {
    const p = hit.point
    if (p.y < 0.02 || p.z < -0.75) return null // piso o pared
    for (const [k, U] of Object.entries(UNITS)) {
      if (Math.abs(p.x - U.x) <= U.w / 2 + 0.15 && p.y <= 2.45) return k
    }
    return null
  }
  return null
}
function onLeave() {
  tip.value = null
  if (hovered) hovered.userData.target = 1
  hovered = null
}

// ------------------------------------------------------------ cámara
const HOME = () => {
  // que quepan los tres muebles a lo ancho (≈ 9 m) sea cual sea la pantalla
  const halfW = 3.95
  const dist = halfW / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.aspect || 1.6))
  return new THREE.Vector3(0, 1.55, THREE.MathUtils.clamp(dist, 4.2, 12))
}
let camAnim = null
function flyTo(pos, target = new THREE.Vector3(0, 1.05, -0.2)) {
  camAnim = { from: camera.position.clone(), to: pos, tf: controls.target.clone(), tt: target, t: 0 }
}
const viewHome = () => flyTo(HOME())
const focus = (u) => {
  const U = UNITS[u]
  flyTo(new THREE.Vector3(U.x, 1.2, 2.3), new THREE.Vector3(U.x, 1.0, -0.25))
}

function animate() {
  raf = requestAnimationFrame(animate)
  const dt = clock.getDelta()
  if (camAnim) {
    camAnim.t = Math.min(1, camAnim.t + dt / 0.7)
    const k = 1 - Math.pow(1 - camAnim.t, 3)
    camera.position.lerpVectors(camAnim.from, camAnim.to, k)
    controls.target.lerpVectors(camAnim.tf, camAnim.tt, k)
    if (camAnim.t >= 1) camAnim = null
  }
  controls.update()
  // nunca por debajo del piso ni fuera del local (si no, el piso desaparece)
  const tg = controls.target
  const cx = THREE.MathUtils.clamp(tg.x, -4.2, 4.2)
  const cy = THREE.MathUtils.clamp(tg.y, 0.5, 1.9)
  const cz = THREE.MathUtils.clamp(tg.z, -0.6, 1.5)
  if (cx !== tg.x || cy !== tg.y || cz !== tg.z) {
    camera.position.x += cx - tg.x
    camera.position.y += cy - tg.y
    camera.position.z += cz - tg.z
    tg.set(cx, cy, cz)
  }
  if (camera.position.y < 0.35) camera.position.y = 0.35
  // las figuras miran siempre al frente y crecen al pasar el cursor
  if (itemsGroup) {
    for (const g of itemsGroup.children) {
      const fig = g.userData.fig
      if (!fig) continue
      const target = fig.userData.target ?? 1
      const s = fig.scale.x + (target - fig.scale.x) * Math.min(1, dt * 12)
      fig.scale.setScalar(s)
    }
  }
  renderer.render(scene, camera)
}

let framed = false
function resize() {
  if (!renderer || !host.value) return
  const w = host.value.clientWidth
  const h = host.value.clientHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (!framed && w > 0) {
    framed = true
    camera.position.copy(HOME())
  }
}

onMounted(() => {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true })
  } catch {
    emit('unsupported')
    return
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' })
  host.value.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  scene.background = new THREE.Color('#f6efe4')
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60)
  camera.position.set(0, 1.45, 5.6)

  scene.add(new THREE.HemisphereLight('#fff6e8', '#b59b7c', 1.2))
  const sun = new THREE.DirectionalLight('#fff1dc', 1.8)
  sun.position.set(-3, 6, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 4, bottom: -2 })
  sun.shadow.bias = -0.0005
  scene.add(sun)
  const front = new THREE.DirectionalLight('#ffffff', 0.7)
  front.position.set(0, 2, 6)
  scene.add(front)

  buildRoom()

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 1.05, -0.2)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minDistance = 1.6
  controls.maxDistance = 14
  controls.minPolarAngle = Math.PI * 0.28
  controls.maxPolarAngle = Math.PI * 0.47 // no mirar desde debajo del piso
  controls.minAzimuthAngle = -Math.PI * 0.32
  controls.maxAzimuthAngle = Math.PI * 0.32
  controls.screenSpacePanning = true
  controls.zoomToCursor = true // la rueda acerca hacia donde apunta el cursor

  const el = renderer.domElement
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointerleave', onLeave)

  resizeObs = new ResizeObserver(resize)
  resizeObs.observe(host.value)
  resize()
  buildItems()
  animate()
})

watch(
  () => props.items.map((i) => [i.id, i.isAvailable, i.price, i.img].join(',')).join(';'),
  () => scene && buildItems(),
)

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  resizeObs?.disconnect()
  if (!renderer) return
  for (const d of disposables) d.dispose?.()
  controls.dispose()
  renderer.dispose()
  renderer.domElement.remove()
})
</script>

<template>
  <div class="relative h-[440px] w-full overflow-hidden rounded-3xl border border-ink/10 bg-[#f6efe4] sm:h-[520px]">
    <div ref="host" class="absolute inset-0" />

    <!-- ir a cada mueble -->
    <div class="absolute left-3 top-3 flex flex-wrap gap-1.5">
      <button type="button" class="vit-btn" @click="viewHome"><Icon icon="carbon:home" :width="14" :height="14" /> Todo</button>
      <button type="button" class="vit-btn" @click="focus('nevera')">Nevera</button>
      <button type="button" class="vit-btn" @click="focus('reposteria')">Repostería</button>
      <button type="button" class="vit-btn" @click="focus('estante')">Estante</button>
    </div>

    <!-- ficha al pasar sobre un producto -->
    <div
      v-if="tip"
      class="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+14px)] whitespace-nowrap rounded-2xl bg-ink px-3 py-2 text-center text-cream shadow-lg"
      :style="{ left: `${tip.x}px`, top: `${tip.y}px` }"
    >
      <p class="text-sm font-bold">{{ tip.name }}</p>
      <p class="text-[11px] opacity-80">{{ tip.available ? `${tip.price} · toca para agregar` : 'Agotado hoy' }}</p>
    </div>

    <p
      v-if="hint"
      class="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink/80 px-4 py-2 text-center text-[11px] font-semibold text-cream"
    >
      Toca un producto para agregarlo · toca un mueble para acercarte · arrastra para girar
    </p>
  </div>
</template>

<style scoped>
.vit-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.94);
  padding: 0.4rem 0.8rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #241a17;
  box-shadow:
    0 2px 0 rgba(36, 26, 23, 0.12),
    0 6px 14px -8px rgba(36, 26, 23, 0.45);
}
.vit-btn:hover {
  background: #fff;
  transform: translateY(-1px);
}
</style>
