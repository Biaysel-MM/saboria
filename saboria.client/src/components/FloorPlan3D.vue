<script setup>
/**
 * Plano 3D del local (three.js): piso de madera, paredes, mesas con patas,
 * platos y centro de mesa, sillas con respaldo alrededor, anillo de color por
 * estado y etiqueta flotante con el número.
 *
 * Cámara libre: arrastrar = girar, rueda/pellizco = acercar, clic derecho o
 * dos dedos = desplazar. En modo `editable` las mesas se arrastran sobre el
 * piso (conservando el punto donde se agarraron).
 *
 * posX/posY (0..100) = CENTRO de la mesa en % del ancho/fondo del local.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { W, D, WALL_X, WALL_T, DOOR, COUNTER, PLANTS, AREAS, areaOf, tableDims, placeOf, dragTo, mToPct } from '../utils/floorLayout.js'

const props = defineProps({
  tables: { type: Array, required: true },
  editable: { type: Boolean, default: false },
  selectedId: { type: [Number, null], default: null },
  statusOf: { type: Function, default: (t) => (t.occupied ? 'ocupada' : 'libre') },
  captionOf: { type: Function, default: null },
})
const emit = defineEmits(['select', 'move', 'unsupported'])

const TABLE_H = 0.75

const STATUS_COLORS = {
  libre: '#10b981',
  ocupada: '#f43f5e',
  alerta: '#f59e0b',
  cuenta: '#0ea5e9',
  listo: '#8b5cf6',
  inactiva: '#9ca3af',
  nocabe: '#dc2626', // editor: la mesa no cabe en su área
}
const STATUS_TEXT = {
  libre: 'Libre',
  ocupada: 'Ocupada',
  alerta: 'Atención',
  cuenta: 'Cuenta',
  listo: 'Listo',
  inactiva: 'Inactiva',
  nocabe: 'No cabe',
}

const host = ref(null)
const autoRotate = ref(false)
const hint = ref(true)

let renderer, scene, camera, controls, raf, resizeObs
const entries = new Map() // id → { group, sig, ring, ringMat, label, halfW, halfD, geos[] }
let rugsGroup = null
let backWall = null
let leftWall = null
let clock = new THREE.Clock()

// ===================================================== texturas y materiales

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(...repeat)
  }
  return tex
}

/** Vetas de madera. */
function woodGrain(ctx, w, h, base, dark) {
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = dark
    ctx.globalAlpha = 0.04 + Math.random() * 0.08
    ctx.lineWidth = 1 + Math.random() * 2
    const y = Math.random() * h
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x / 60 + i) * 3)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/** Piso de tablones. */
function planks(ctx, w, h) {
  const rows = 8
  const rh = h / rows
  const tones = ['#d9b38a', '#cfa67b', '#e0bd95', '#c99d70', '#d6ae84']
  for (let r = 0; r < rows; r++) {
    let x = -Math.random() * 200
    while (x < w) {
      const len = 180 + Math.random() * 220
      ctx.fillStyle = tones[Math.floor(Math.random() * tones.length)]
      ctx.fillRect(x, r * rh, len, rh)
      ctx.strokeStyle = 'rgba(90,55,30,.35)'
      ctx.lineWidth = 2
      ctx.strokeRect(x, r * rh, len, rh)
      for (let k = 0; k < 6; k++) {
        ctx.strokeStyle = `rgba(110,70,40,${0.05 + Math.random() * 0.07})`
        ctx.beginPath()
        const yy = r * rh + Math.random() * rh
        ctx.moveTo(x, yy)
        ctx.lineTo(x + len, yy + (Math.random() - 0.5) * 4)
        ctx.stroke()
      }
      x += len
    }
  }
}

const mats = {}
function makeMaterials() {
  mats.top = new THREE.MeshStandardMaterial({
    map: canvasTexture(512, 512, (c, w, h) => woodGrain(c, w, h, '#a8703f', '#4a2b14')),
    roughness: 0.45,
  })
  mats.edge = new THREE.MeshStandardMaterial({ color: '#7a4b26', roughness: 0.5 })
  mats.leg = new THREE.MeshStandardMaterial({ color: '#3b2a20', roughness: 0.6 })
  mats.metal = new THREE.MeshStandardMaterial({ color: '#2c2c2c', metalness: 0.7, roughness: 0.3 })
  mats.plate = new THREE.MeshStandardMaterial({ color: '#fbfaf7', roughness: 0.25 })
  mats.napkin = new THREE.MeshStandardMaterial({ color: '#f3d9c4', roughness: 0.9 })
  mats.glass = new THREE.MeshStandardMaterial({ color: '#cfe8f3', transparent: true, opacity: 0.55, roughness: 0.05 })
  mats.coffee = new THREE.MeshStandardMaterial({ color: '#4b2c1a', roughness: 0.3 })
  mats.vase = new THREE.MeshStandardMaterial({ color: '#e9e2d6', roughness: 0.35 })
  mats.leaf = new THREE.MeshStandardMaterial({ color: '#3f7d4e', roughness: 0.8 })
  mats.flower = new THREE.MeshStandardMaterial({ color: '#e8467c', roughness: 0.6 })
  mats.chairWood = new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.55 })
  mats.wall = new THREE.MeshStandardMaterial({ color: '#f4ece0', roughness: 0.95 })
  mats.trim = new THREE.MeshStandardMaterial({ color: '#d9c7ae', roughness: 0.8 })
  mats.pot = new THREE.MeshStandardMaterial({ color: '#b5653b', roughness: 0.8 })
  mats.fabric = {}
}

/** Tapizado de las sillas: un color por zona. */
const FABRICS = ['#b45f45', '#2f6f6a', '#6b5ca5', '#a6436b', '#47704b']
function fabricFor(zone, zones) {
  const i = Math.max(0, zones.indexOf(zone)) % FABRICS.length
  if (!mats.fabric[i]) {
    mats.fabric[i] = new THREE.MeshStandardMaterial({ color: FABRICS[i], roughness: 0.9 })
  }
  return mats.fabric[i]
}

// ================================================================= escena

const wx = (x) => x - W / 2
const wz = (z) => z - D / 2

/** Color de marca del negocio (variable CSS), para el mostrador. */
function brandColor() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--color-brand').trim()
  return v || '#c2410c'
}

/** Baldosas de la terraza. */
function tiles(ctx, w, h) {
  const n = 8
  const s = w / n
  const tones = ['#cbb8a0', '#c4b096', '#d2c0a9', '#bfa98e']
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = tones[(i * 3 + j * 5 + Math.floor(Math.random() * 2)) % tones.length]
      ctx.fillRect(i * s, j * s, s, s)
      for (let k = 0; k < 10; k++) {
        ctx.fillStyle = `rgba(90,70,50,${Math.random() * 0.06})`
        ctx.fillRect(i * s + Math.random() * s, j * s + Math.random() * s, 3 + Math.random() * 6, 3 + Math.random() * 6)
      }
    }
  }
  ctx.strokeStyle = 'rgba(120,100,80,.55)'
  ctx.lineWidth = 3
  for (let i = 0; i <= n; i++) {
    ctx.beginPath()
    ctx.moveTo(i * s, 0)
    ctx.lineTo(i * s, h)
    ctx.moveTo(0, i * s)
    ctx.lineTo(w, i * s)
    ctx.stroke()
  }
}

function box(w, h, d, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y, z)
  m.castShadow = shadow
  m.receiveShadow = true
  return m
}

/** Texto pintado en un plano (letreros, pizarra). */
function textPlane(w, h, draw) {
  const tex = canvasTexture(Math.round(w * 256), Math.round(h * 256), draw)
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }))
}

function buildRoom() {
  const wallH = 1.6
  const interiorW = WALL_X
  const terraceW = W - WALL_X

  // ---- pisos: madera adentro, baldosa afuera
  const wood = new THREE.Mesh(
    new THREE.PlaneGeometry(interiorW, D),
    new THREE.MeshStandardMaterial({ map: canvasTexture(1024, 1024, planks, [interiorW / 4, D / 4]), roughness: 0.7 }),
  )
  wood.rotation.x = -Math.PI / 2
  wood.position.set(wx(interiorW / 2), 0, 0)
  wood.receiveShadow = true
  const stone = new THREE.Mesh(
    new THREE.PlaneGeometry(terraceW, D),
    new THREE.MeshStandardMaterial({ map: canvasTexture(512, 512, tiles, [terraceW / 2.4, D / 2.4]), roughness: 0.9 }),
  )
  stone.rotation.x = -Math.PI / 2
  stone.position.set(wx(WALL_X + terraceW / 2), -0.002, 0)
  stone.receiveShadow = true
  scene.add(wood, stone)
  // losa / zócalo
  scene.add(box(W + 0.3, 0.12, D + 0.3, mats.trim, 0, -0.065, 0, false))

  // ---- paredes del interior: fondo (con ventanas) e izquierda.
  // Se ocultan cuando la cámara queda detrás (queda solo un zócalo bajo), así
  // nunca tapan el salón ni se ve "la parte de atrás" sin terminar.
  backWall = new THREE.Group()
  leftWall = new THREE.Group()
  const outside = new THREE.MeshStandardMaterial({ color: '#d8c6ad', roughness: 0.95 })
  // Las piezas de las dos paredes se TOPAN en la esquina, no se enciman: si dos
  // caras quedan en el mismo plano la GPU alterna cuál pinta (parpadeo).
  // span(a, b) = ancho y centro de un tramo de a hasta b (en metros del local).
  const span = (a, b) => [b - a, (a + b) / 2]
  const [bwW, bwX] = span(-0.155, interiorW + 0.08) // pared del fondo, incluye la esquina
  const [lwD, lwZ] = span(-0.005, D + 0.08) // pared izquierda, empieza donde acaba la del fondo
  backWall.add(box(bwW, wallH, 0.15, mats.wall, wx(bwX), wallH / 2, wz(-0.08), false))
  const [btW, btX] = span(-0.21, interiorW + 0.15)
  backWall.add(box(btW, 0.08, 0.26, mats.trim, wx(btX), wallH, wz(-0.08), false))
  const [boW, boX] = span(-0.165, interiorW + 0.08)
  backWall.add(box(boW, wallH, 0.01, outside, wx(boX), wallH / 2, wz(-0.16), false))
  leftWall.add(box(0.15, wallH, lwD, mats.wall, wx(-0.08), wallH / 2, wz(lwZ), false))
  const [ltD, ltZ] = span(0.05, D + 0.15)
  leftWall.add(box(0.26, 0.08, ltD, mats.trim, wx(-0.08), wallH, wz(ltZ), false))
  const [loD, loZ] = span(-0.005, D + 0.08)
  leftWall.add(box(0.01, wallH, loD, outside, wx(-0.16), wallH / 2, wz(loZ), false))
  const winMat = new THREE.MeshStandardMaterial({ color: '#bfe0f0', emissive: '#9fd0ea', emissiveIntensity: 0.35, roughness: 0.1 })
  for (const x of [WALL_X * 0.5, WALL_X * 0.8]) { // ventanas, según el ancho del salón
    backWall.add(box(2.1, 0.95, 0.03, mats.trim, wx(x), 0.95, wz(-0.005), false))
    backWall.add(box(1.95, 0.8, 0.04, winMat, wx(x), 0.95, wz(0.01), false))
  }
  scene.add(backWall, leftWall)
  // zócalos que siempre se ven (marcan el borde del local)
  // un poco más gruesos que la pared para que sus caras no coincidan con ella
  const [zbW, zbX] = span(-0.18, interiorW + 0.08)
  scene.add(box(zbW, 0.14, 0.2, mats.trim, wx(zbX), 0.07, wz(-0.08), false))
  const [zlD, zlZ] = span(0.02, D + 0.08)
  scene.add(box(0.2, 0.14, zlD, mats.trim, wx(-0.08), 0.07, wz(zlZ), false))

  // ---- pared interior / terraza con puerta de vidrio
  const segs = [
    [0, DOOR.z0],
    [DOOR.z1, D],
  ]
  const glass = new THREE.MeshStandardMaterial({ color: '#cfe8f3', transparent: true, opacity: 0.45, roughness: 0.05 })
  for (const [z0, z1] of segs) {
    const len = z1 - z0
    scene.add(box(WALL_T, 0.55, len, mats.wall, wx(WALL_X), 0.275, wz(z0 + len / 2)))
    scene.add(box(WALL_T * 0.4, wallH - 0.55, len - 0.1, glass, wx(WALL_X), 0.55 + (wallH - 0.55) / 2, wz(z0 + len / 2), false))
    scene.add(box(WALL_T + 0.04, 0.08, len, mats.trim, wx(WALL_X), wallH, wz(z0 + len / 2)))
    // parantes de la ventanería
    for (let z = z0 + 0.05; z <= z1 - 0.04; z += Math.max(0.9, len / Math.round(len / 1.2))) {
      scene.add(box(WALL_T + 0.02, wallH, 0.06, mats.chairWood, wx(WALL_X), wallH / 2, wz(z)))
    }
  }
  // marco de la puerta + alfombra de entrada
  const doorLen = DOOR.z1 - DOOR.z0
  scene.add(box(WALL_T + 0.04, 0.22, doorLen + 0.12, mats.chairWood, wx(WALL_X), wallH - 0.11, wz(DOOR.z0 + doorLen / 2)))
  const mat = box(0.7, 0.012, 1.2, new THREE.MeshStandardMaterial({ color: '#6b4b35', roughness: 1 }), wx(WALL_X), 0.006, wz(DOOR.z0 + doorLen / 2), false)
  scene.add(mat)

  // ---- baranda de la terraza (fondo, derecha y frente)
  const rail = new THREE.MeshStandardMaterial({ color: '#2f2a26', metalness: 0.5, roughness: 0.4 })
  const railH = 0.95
  const railRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const n = Math.max(2, Math.round(len / 1.1))
    for (let i = 0; i <= n; i++) {
      const k = i / n
      scene.add(box(0.05, railH, 0.05, rail, wx(x0 + (x1 - x0) * k), railH / 2, wz(z0 + (z1 - z0) * k)))
    }
    const along = x1 !== x0
    scene.add(box(along ? len : 0.07, 0.05, along ? 0.07 : len, rail, wx((x0 + x1) / 2), railH, wz((z0 + z1) / 2)))
    scene.add(box(along ? len : 0.025, 0.025, along ? 0.025 : len, rail, wx((x0 + x1) / 2), railH * 0.5, wz((z0 + z1) / 2), false))
  }
  railRun(WALL_X, 0.05, W - 0.05, 0.05)
  railRun(W - 0.05, 0.05, W - 0.05, D - 0.05)
  railRun(WALL_X, D - 0.05, W - 0.05, D - 0.05)
  // jardineras sobre la baranda del fondo
  const planterMat = new THREE.MeshStandardMaterial({ color: '#8a5a3b', roughness: 0.9 })
  // jardineras repartidas a lo ancho de la terraza (cada ~1.7 m)
  const nPlanters = Math.max(1, Math.floor((W - WALL_X - 0.4) / 1.7))
  const planterXs = Array.from({ length: nPlanters }, (_, i) => WALL_X + 0.2 + ((W - WALL_X - 0.4) * (i + 0.5)) / nPlanters)
  for (const x of planterXs) {
    scene.add(box(1.1, 0.3, 0.3, planterMat, wx(x), railH + 0.17, wz(0.05)))
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11 + Math.random() * 0.06, 0), Math.random() > 0.7 ? mats.flower : mats.leaf)
      leaf.position.set(wx(x - 0.45 + i * 0.22), railH + 0.38 + Math.random() * 0.08, wz(0.05))
      leaf.castShadow = false
      scene.add(leaf)
    }
  }

  // ---- guirnalda de luces sobre la terraza
  const poleMat = rail
  const corners = [
    [WALL_X + 0.15, 0.12],
    [W - 0.12, 0.12],
    [W - 0.12, D - 0.12],
    [WALL_X + 0.15, D - 0.12],
  ]
  const poleH = 2.5
  for (const [x, z] of corners) scene.add(box(0.06, poleH, 0.06, poleMat, wx(x), poleH / 2, wz(z)))
  const bulbMat = new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd36b', emissiveIntensity: 1.4 })
  const bulbGeo = new THREE.SphereGeometry(0.045, 10, 8)
  const wireMat = new THREE.LineBasicMaterial({ color: '#3a332d' })
  const strand = (a, b) => {
    const pts = []
    for (let i = 0; i <= 24; i++) {
      const k = i / 24
      const sag = Math.sin(Math.PI * k) * 0.45
      pts.push(new THREE.Vector3(wx(a[0] + (b[0] - a[0]) * k), poleH - 0.05 - sag, wz(a[1] + (b[1] - a[1]) * k)))
    }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat))
    for (let i = 2; i < pts.length - 1; i += 2) {
      const b2 = new THREE.Mesh(bulbGeo, bulbMat)
      b2.position.copy(pts[i]).add(new THREE.Vector3(0, -0.07, 0))
      scene.add(b2)
    }
  }
  strand(corners[0], corners[2])
  strand(corners[1], corners[3])

  // ---- plantas del interior
  for (const p of PLANTS) scene.add(plant(wx(p.x), wz(p.z)))

  // ---- mostrador
  buildCounter()

  // ---- letrero de la terraza en el piso
  const sign = textPlane(2.6, 0.5, (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch)
    ctx.fillStyle = 'rgba(60,45,35,.55)'
    ctx.font = `bold ${ch * 0.62}px "Plus Jakarta Sans", system-ui, sans-serif`
    ctx.textBaseline = 'middle'
    ctx.fillText('TERRAZA', 8, ch / 2)
  })
  sign.material.transparent = true
  sign.material.depthWrite = false
  sign.rotation.x = -Math.PI / 2
  sign.position.set(wx(WALL_X + 1.6), 0.01, wz(D - 0.45))
  scene.add(sign)
}

/** Mostrador tipo cabina: barra en L, vitrina, cafetera, caja, repisas, pizarra y techo con lámparas. */
function buildCounter() {
  const g = new THREE.Group()
  const brand = new THREE.MeshStandardMaterial({ color: brandColor(), roughness: 0.55 })
  const marble = new THREE.MeshStandardMaterial({ color: '#f3efe8', roughness: 0.25 })
  const dark = new THREE.MeshStandardMaterial({ color: '#2a2320', roughness: 0.6 })
  const chrome = new THREE.MeshStandardMaterial({ color: '#d7d7d7', metalness: 0.9, roughness: 0.2 })
  const H = 1.05
  const fx0 = 0.15
  const fx1 = COUNTER.x1 - 0.25
  const fz = COUNTER.z1 - 0.35 // centro del frente
  const fd = 0.55

  // barra frontal + retorno lateral (forma de L)
  g.add(box(fx1 - fx0, H, fd, mats.chairWood, wx((fx0 + fx1) / 2), H / 2, wz(fz)))
  g.add(box(fx1 - fx0 + 0.02, 0.32, fd + 0.02, brand, wx((fx0 + fx1) / 2), H * 0.55, wz(fz))) // franja de marca
  g.add(box(fx1 - fx0 + 0.12, 0.05, fd + 0.12, marble, wx((fx0 + fx1) / 2), H + 0.025, wz(fz)))
  const rz0 = 0.6
  const rz1 = fz - fd / 2
  g.add(box(fd, H, rz1 - rz0, mats.chairWood, wx(fx1 - fd / 2), H / 2, wz((rz0 + rz1) / 2)))
  g.add(box(fd + 0.12, 0.05, rz1 - rz0, marble, wx(fx1 - fd / 2), H + 0.025, wz((rz0 + rz1) / 2)))
  // zócalo metálico abajo
  g.add(box(fx1 - fx0, 0.08, fd + 0.03, chrome, wx((fx0 + fx1) / 2), 0.04, wz(fz), false))

  // vitrina de postres (vidrio con dos niveles)
  const glassMat = new THREE.MeshStandardMaterial({ color: '#dff1f8', transparent: true, opacity: 0.3, roughness: 0.02 })
  const vx = fx0 + 0.75
  g.add(box(1.2, 0.42, 0.45, glassMat, wx(vx), H + 0.26, wz(fz), false))
  g.add(box(1.2, 0.02, 0.45, marble, wx(vx), H + 0.26, wz(fz), false))
  const treats = ['#c98a4b', '#e8b4c8', '#7a4a2a', '#f2d27a', '#b5543c', '#f5e6c8']
  for (let lvl = 0; lvl < 2; lvl++) {
    for (let i = 0; i < 5; i++) {
      const m = new THREE.MeshStandardMaterial({ color: treats[(i + lvl * 2) % treats.length], roughness: 0.7 })
      const geo = i % 2 ? new THREE.CylinderGeometry(0.07, 0.07, 0.06, 16) : new THREE.SphereGeometry(0.065, 12, 8)
      const p = new THREE.Mesh(geo, m)
      p.position.set(wx(vx - 0.44 + i * 0.22), H + 0.09 + lvl * 0.2, wz(fz))
      p.castShadow = true
      g.add(p)
    }
  }

  // cafetera espresso
  const cx = fx0 + 1.85
  g.add(box(0.6, 0.45, 0.38, chrome, wx(cx), H + 0.275, wz(fz - 0.05)))
  g.add(box(0.5, 0.06, 0.3, dark, wx(cx), H + 0.53, wz(fz - 0.05)))
  for (const dx of [-0.13, 0.13]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.06, 12), mats.plate)
    cup.position.set(wx(cx + dx), H + 0.08, wz(fz + 0.12))
    g.add(cup)
  }
  // caja registradora / pantalla en el retorno
  g.add(box(0.32, 0.05, 0.25, dark, wx(fx1 - fd / 2), H + 0.075, wz(rz0 + 0.45)))
  const screen = box(0.3, 0.22, 0.02, new THREE.MeshStandardMaterial({ color: '#1b2a33', emissive: '#2f6f8f', emissiveIntensity: 0.6 }), wx(fx1 - fd / 2), H + 0.22, wz(rz0 + 0.45))
  screen.rotation.y = -Math.PI / 2
  screen.rotation.x = -0.25
  g.add(screen)

  // repisas en la pared del fondo con tazas y frascos
  for (const y of [1.12, 1.4]) {
    backWall.add(box(1.5, 0.04, 0.2, mats.chairWood, wx(0.95), y, wz(0.11)))
    for (let i = 0; i < 5; i++) {
      const jar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 0.12 + (i % 3) * 0.03, 12),
        i % 3 === 0 ? brand : i % 3 === 1 ? mats.plate : mats.glass,
      )
      jar.position.set(wx(0.4 + i * 0.28), y + 0.08, wz(0.11))
      backWall.add(jar)
    }
  }
  // pizarra del menú
  const board = textPlane(1.6, 0.5, (ctx, cw, ch) => {
    ctx.fillStyle = '#26302b'
    ctx.fillRect(0, 0, cw, ch)
    ctx.strokeStyle = '#8a6a4a'
    ctx.lineWidth = 10
    ctx.strokeRect(0, 0, cw, ch)
    ctx.fillStyle = '#f5f1e6'
    ctx.font = `bold ${ch * 0.34}px "Plus Jakarta Sans", system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('MENÚ DEL DÍA', cw / 2, ch * 0.38)
    ctx.font = `${ch * 0.2}px "Plus Jakarta Sans", system-ui, sans-serif`
    ctx.fillText('café · jugos · postres', cw / 2, ch * 0.72)
  })
  board.position.set(wx(2.55), 1.28, wz(0.02))
  board.scale.set(0.62, 0.62, 1)
  backWall.add(board)

  // letrero en el frente de la barra (sin techo: no tapa las mesas ni la vista)
  const sign = textPlane(fx1 - fx0 - 0.2, 0.3, (ctx, cw, ch) => {
    ctx.fillStyle = brandColor()
    ctx.fillRect(0, 0, cw, ch)
    ctx.fillStyle = '#ffffff'
    ctx.font = `bold ${ch * 0.56}px "Plus Jakarta Sans", system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('MOSTRADOR · PIDE AQUÍ', cw / 2, ch / 2 + 2)
  })
  sign.position.set(wx((fx0 + fx1) / 2), H * 0.55, wz(fz + fd / 2 + 0.015))
  g.add(sign)

  // mueble bajo del fondo (contra-barra) bajo las repisas
  g.add(box(2.6, 0.85, 0.5, mats.chairWood, wx(1.4), 0.425, wz(0.3)))
  g.add(box(2.7, 0.04, 0.55, marble, wx(1.4), 0.87, wz(0.3)))
  for (let i = 0; i < 4; i++) {
    g.add(box(0.6, 0.7, 0.01, mats.edge, wx(0.35 + i * 0.7), 0.42, wz(0.56), false)) // puertas
  }
  // licuadora y molino sobre la contra-barra
  g.add(box(0.16, 0.32, 0.16, dark, wx(2.2), 1.05, wz(0.3)))
  g.add(box(0.18, 0.22, 0.18, chrome, wx(0.6), 1.0, wz(0.3)))

  // tapete de goma detrás de la barra (área del barista)
  const mat = box(fx1 - fx0 - fd - 0.1, 0.012, fz - fd / 2 - 0.6, new THREE.MeshStandardMaterial({ color: '#2d2724', roughness: 1 }), wx((fx0 + fx1 - fd) / 2), 0.006, wz((0.6 + fz - fd / 2) / 2), false)
  g.add(mat)

  // dos lámparas bajas sobre la barra (de la pared, no del techo)
  const shade = new THREE.MeshStandardMaterial({ color: '#2a2320', roughness: 0.5, side: THREE.DoubleSide })
  const bulb = new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd36b', emissiveIntensity: 1.6 })
  for (const x of [fx0 + 0.9, fx1 - 1.1]) {
    const arm = box(0.03, 0.03, fz - 0.05, dark, wx(x), 1.55, wz((fz + 0.05) / 2), false)
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.16, 20, 1, true), shade)
    cone.position.set(wx(x), 1.47, wz(fz))
    const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), bulb)
    b2.position.set(wx(x), 1.41, wz(fz))
    g.add(arm, cone, b2)
  }
  scene.add(g)
}

function plant(x, z) {
  const g = new THREE.Group()
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.42, 20), mats.pot)
  pot.position.y = 0.21
  pot.castShadow = false // sin sombra en el piso
  g.add(pot)
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17 + Math.random() * 0.1, 0), mats.leaf)
    leaf.position.set((Math.random() - 0.5) * 0.34, 0.55 + Math.random() * 0.6, (Math.random() - 0.5) * 0.34)
    leaf.castShadow = false
    g.add(leaf)
  }
  g.position.set(x, 0, z)
  return g
}

// ============================================================== modelos

const mesh = (geo, mat, geos) => {
  geos.push(geo)
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

/** Silla mirando hacia +Z (el frente va hacia la mesa). */
function chair(fabric, geos) {
  const g = new THREE.Group()
  const seat = mesh(new RoundedBoxGeometry(0.44, 0.07, 0.42, 2, 0.025), fabric, geos)
  seat.position.y = 0.47
  g.add(seat)
  const frameSeat = mesh(new THREE.BoxGeometry(0.42, 0.03, 0.4), mats.chairWood, geos)
  frameSeat.position.y = 0.425
  g.add(frameSeat)
  // patas
  for (const [x, z] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) {
    const leg = mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.42, 8), mats.chairWood, geos)
    leg.position.set(x, 0.21, z)
    g.add(leg)
  }
  // respaldo: dos postes + travesaños + cojín
  for (const x of [-0.19, 0.19]) {
    const post = mesh(new THREE.BoxGeometry(0.035, 0.5, 0.035), mats.chairWood, geos)
    post.position.set(x, 0.72, -0.19)
    g.add(post)
  }
  const rail = mesh(new RoundedBoxGeometry(0.42, 0.06, 0.035, 2, 0.012), mats.chairWood, geos)
  rail.position.set(0, 0.95, -0.19)
  g.add(rail)
  const cushion = mesh(new RoundedBoxGeometry(0.36, 0.26, 0.04, 2, 0.015), fabric, geos)
  cushion.position.set(0, 0.72, -0.175)
  cushion.rotation.x = -0.08
  g.add(cushion)
  return g
}

/** Posiciones de las sillas alrededor de la mesa: [{x, z}] relativas al centro. */
function chairSpots(t, halfW, halfD, r) {
  const n = Math.max(1, Math.min(t.seats, 14))
  const gap = 0.32
  if (t.shape === 'round') {
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + Math.PI / 2
      return { x: Math.cos(a) * (r + gap), z: Math.sin(a) * (r + gap) }
    })
  }
  // lados: norte/sur (largo) y este/oeste
  const counts = { n: 0, s: 0, e: 0, w: 0 }
  const order = t.shape === 'rect' ? ['s', 'n', 's', 'n', 's', 'n', 's', 'n', 'e', 'w'] : ['s', 'n', 'e', 'w']
  for (let i = 0; i < n; i++) counts[order[i % order.length]]++
  const spots = []
  const along = (k, len) => Array.from({ length: k }, (_, i) => -len / 2 + (len * (i + 1)) / (k + 1))
  for (const x of along(counts.s, halfW * 2)) spots.push({ x, z: halfD + gap })
  for (const x of along(counts.n, halfW * 2)) spots.push({ x, z: -halfD - gap })
  for (const z of along(counts.e, halfD * 2)) spots.push({ x: halfW + gap, z })
  for (const z of along(counts.w, halfD * 2)) spots.push({ x: -halfW - gap, z })
  return spots
}

/** Etiqueta flotante: número grande + estado/caption. */
function labelSprite(t, status, caption, selected) {
  const c = document.createElement('canvas')
  c.width = 320
  c.height = 150
  const ctx = c.getContext('2d')
  const col = STATUS_COLORS[status] || STATUS_COLORS.libre
  ctx.shadowColor = 'rgba(36,26,23,.25)'
  ctx.shadowBlur = 14
  ctx.shadowOffsetY = 4
  ctx.fillStyle = selected ? '#241a17' : '#ffffff'
  roundRect(ctx, 14, 10, 292, 118, 40)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.fillStyle = col
  ctx.beginPath()
  ctx.arc(62, 69, 26, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 30px "Plus Jakarta Sans", system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(t.number), 62, 71)
  ctx.textAlign = 'left'
  ctx.fillStyle = selected ? '#fffaf3' : '#241a17'
  ctx.font = 'bold 30px "Plus Jakarta Sans", system-ui, sans-serif'
  ctx.fillText(`Mesa ${t.number}`, 102, 52)
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif'
  ctx.fillStyle = selected ? 'rgba(255,250,243,.75)' : 'rgba(36,26,23,.6)'
  ctx.fillText(truncate(ctx, caption || `${t.seats} pers. · ${STATUS_TEXT[status] || ''}`, 190), 102, 90)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  sp.renderOrder = 10
  sp.scale.set(1.55, 0.73, 1)
  return sp
}
function truncate(ctx, text, max) {
  let s = String(text)
  while (s.length > 3 && ctx.measureText(s).width > max) s = s.slice(0, -2)
  return s === String(text) ? s : `${s}…`
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Construye una mesa completa (mesa + sillas + decoración + estado). */
function buildTable(t, zones) {
  const geos = []
  const g = new THREE.Group()
  g.userData.tableId = t.id
  const status = props.statusOf(t)
  const caption = props.captionOf ? props.captionOf(t) : null
  const selected = props.selectedId === t.id
  const busy = !['libre', 'inactiva'].includes(status)

  const { halfW, halfD, r, extW, extD } = tableDims(t)
  if (t.shape === 'round') {
    const top = mesh(new THREE.CylinderGeometry(r, r, 0.045, 48), mats.top, geos)
    top.position.y = TABLE_H
    const edge = mesh(new THREE.TorusGeometry(r, 0.022, 10, 48), mats.edge, geos)
    edge.rotation.x = Math.PI / 2
    edge.position.y = TABLE_H
    const ped = mesh(new THREE.CylinderGeometry(0.05, 0.07, TABLE_H - 0.04, 16), mats.metal, geos)
    ped.position.y = (TABLE_H - 0.04) / 2
    const base = mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.48, 0.035, 32), mats.metal, geos)
    base.position.y = 0.018
    g.add(top, edge, ped, base)
  } else {
    const top = mesh(new RoundedBoxGeometry(halfW * 2, 0.05, halfD * 2, 3, 0.02), mats.top, geos)
    top.position.y = TABLE_H
    const apron = mesh(new THREE.BoxGeometry(halfW * 2 - 0.12, 0.08, halfD * 2 - 0.12), mats.edge, geos)
    apron.position.y = TABLE_H - 0.06
    g.add(top, apron)
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = mesh(new THREE.BoxGeometry(0.06, TABLE_H - 0.03, 0.06), mats.leg, geos)
      leg.position.set(sx * (halfW - 0.09), (TABLE_H - 0.03) / 2, sz * (halfD - 0.09))
      g.add(leg)
    }
  }

  // sillas + puestos (plato, servilleta; taza si la mesa está ocupada)
  const fabric = fabricFor(t.zone, zones)
  const spots = chairSpots(t, halfW, halfD, r)
  spots.forEach((s, i) => {
    const ch = chair(fabric, geos)
    ch.position.set(s.x, 0, s.z)
    ch.rotation.y = Math.atan2(-s.x, -s.z)
    g.add(ch)

    // puesto sobre la mesa, hacia la silla
    const len = Math.hypot(s.x, s.z) || 1
    const reach = t.shape === 'round' ? r * 0.68 : Math.min(halfW, halfD) * 0.62
    const px = t.shape === 'round' ? (s.x / len) * reach : Math.sign(s.x) * Math.min(Math.abs(s.x), halfW - 0.2)
    const pz = t.shape === 'round' ? (s.z / len) * reach : Math.sign(s.z) * Math.min(Math.abs(s.z), halfD - 0.2)
    const plate = mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.014, 24), mats.plate, geos)
    plate.position.set(px, TABLE_H + 0.03, pz)
    g.add(plate)
    if (busy && i % 2 === 0) {
      const cup = mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.08, 16), mats.plate, geos)
      cup.position.set(px + 0.14, TABLE_H + 0.065, pz)
      const coffee = mesh(new THREE.CircleGeometry(0.036, 16), mats.coffee, geos)
      coffee.rotation.x = -Math.PI / 2
      coffee.position.set(px + 0.14, TABLE_H + 0.104, pz)
      g.add(cup, coffee)
    } else if (!busy) {
      const napkin = mesh(new THREE.BoxGeometry(0.06, 0.01, 0.16), mats.napkin, geos)
      napkin.position.set(px + 0.15, TABLE_H + 0.028, pz)
      g.add(napkin)
    }
    if (busy && i % 2 === 1) {
      const glass = mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 16), mats.glass, geos)
      glass.position.set(px - 0.14, TABLE_H + 0.085, pz)
      g.add(glass)
    }
  })

  // centro de mesa: florero con flor
  const vase = mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.14, 16), mats.vase, geos)
  vase.position.y = TABLE_H + 0.095
  const stem = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), mats.leaf, geos)
  stem.position.y = TABLE_H + 0.22
  const bloom = mesh(new THREE.SphereGeometry(0.045, 14, 10), mats.flower, geos)
  bloom.position.y = TABLE_H + 0.29
  g.add(vase, stem, bloom)

  // anillo de estado en el piso
  const ringGeo = new THREE.RingGeometry(0.86, 1, 64)
  geos.push(ringGeo)
  const ringMat = new THREE.MeshBasicMaterial({
    color: STATUS_COLORS[status] || STATUS_COLORS.libre,
    transparent: true,
    opacity: selected ? 0.95 : 0.6,
    depthWrite: false,
  })
  const ring = new THREE.Mesh(ringGeo, ringMat)
  ring.renderOrder = 3 // siempre encima del piso y de las letras de zona
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.012
  // elipse que envuelve mesa + sillas (círculo si no es rectangular)
  const ext = Math.max(halfW, halfD) + 0.85
  if (t.shape === 'rect') ring.scale.set(halfW + 0.85, halfD + 0.95, 1)
  else ring.scale.set(ext, ext, 1)
  g.add(ring)
  // relleno suave
  const fillGeo = new THREE.CircleGeometry(1, 64)
  geos.push(fillGeo)
  const fillMat = new THREE.MeshBasicMaterial({
    color: STATUS_COLORS[status] || STATUS_COLORS.libre,
    transparent: true,
    opacity: selected ? 0.22 : 0.1,
    depthWrite: false,
  })
  const fill = new THREE.Mesh(fillGeo, fillMat)
  fill.renderOrder = 2
  fill.rotation.x = -Math.PI / 2
  fill.position.y = 0.01
  fill.scale.copy(ring.scale)
  g.add(fill)

  const label = labelSprite(t, status, caption, selected)
  label.position.y = 1.75
  g.add(label)

  g.position.copy(toWorld(t))
  return {
    group: g,
    sig: signature(t),
    ring,
    ringMat,
    fillMat,
    label,
    halfW: extW,
    halfD: extD,
    status,
    geos,
  }
}

function disposeEntry(e) {
  scene.remove(e.group)
  for (const geo of e.geos) geo.dispose()
  e.ringMat.dispose()
  e.fillMat.dispose()
  e.label.material.map.dispose()
  e.label.material.dispose()
}

const signature = (t) =>
  [t.shape, t.seats, t.zone, t.number, props.statusOf(t), props.captionOf?.(t) ?? '', props.selectedId === t.id].join('|')

/** Posición en el mundo 3D, ya corregida (dentro de su área, sin chocar con el mostrador). */
const toWorld = (t) => {
  const p = placeOf(t)
  return new THREE.Vector3(p.x - W / 2, 0, p.z - D / 2)
}

// ====================================================== alfombras de zona

function rebuildRugs() {
  if (rugsGroup) {
    rugsGroup.traverse((o) => {
      o.geometry?.dispose()
      if (o.material) {
        o.material.map?.dispose()
        o.material.dispose()
      }
    })
    scene.remove(rugsGroup)
  }
  rugsGroup = new THREE.Group()
  // solo el nombre de cada zona del interior pintado en el piso (sin alfombras)
  const interiorZones = [...new Set(props.tables.map((t) => t.zone))].filter((z) => areaOf(z) === 'interior')
  let i = 0
  for (const zone of interiorZones) {
    // nombre de la zona pintado en el piso
    const tex = canvasTexture(512, 96, (ctx, cw, ch) => {
      ctx.clearRect(0, 0, cw, ch)
      ctx.fillStyle = 'rgba(36,26,23,.55)'
      ctx.font = 'bold 54px "Plus Jakarta Sans", system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.fillText(zone.toUpperCase(), 8, ch / 2)
    })
    const lbl = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.49),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    )
    lbl.rotation.x = -Math.PI / 2
    // nombre fijo al frente del interior (no queda debajo de ninguna mesa)
    lbl.position.set(wx(1.0 + 1.3 + i * 2.9), 0.008, wz(D - 0.28))
    rugsGroup.add(lbl)
    i++
  }
  scene.add(rugsGroup)
}

// ======================================================= sincronización

function sync() {
  if (!scene) return
  const zones = [...new Set(props.tables.map((t) => t.zone))]
  const ids = new Set(props.tables.map((t) => t.id))
  for (const [id, e] of entries) {
    if (!ids.has(id)) {
      disposeEntry(e)
      entries.delete(id)
    }
  }
  for (const t of props.tables) {
    const e = entries.get(t.id)
    if (!e || e.sig !== signature(t)) {
      if (e) disposeEntry(e)
      const ne = buildTable(t, zones)
      entries.set(t.id, ne)
      scene.add(ne.group)
    } else if (!dragging || dragging.id !== t.id) {
      e.group.position.copy(toWorld(t))
    }
  }
  rebuildRugs()
}

// ======================================================== interacción

const raycaster = new THREE.Raycaster()
const ndc = new THREE.Vector2()
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
let down = null
let dragging = null

function setNdc(ev) {
  const r = renderer.domElement.getBoundingClientRect()
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
  raycaster.setFromCamera(ndc, camera)
}
function tableAt(ev) {
  setNdc(ev)
  const groups = [...entries.values()].map((e) => e.group)
  const hit = raycaster.intersectObjects(groups, true)[0]
  let o = hit?.object
  while (o && o.userData.tableId === undefined) o = o.parent
  return o ? o.userData.tableId : null
}
function floorPoint(ev) {
  setNdc(ev)
  const p = new THREE.Vector3()
  return raycaster.ray.intersectPlane(floorPlane, p) ? p : null
}

function onDown(ev) {
  if (ev.target !== renderer.domElement) return // botones encima del canvas
  hint.value = false
  const id = tableAt(ev)
  down = { x: ev.clientX, y: ev.clientY, id }
  if (props.editable && id != null) {
    const e = entries.get(id)
    const p = floorPoint(ev)
    if (!e || !p) return
    // se guarda la distancia entre el punto agarrado y el centro de la mesa:
    // así la mesa se mueve "pegada" al cursor sin saltar
    dragging = { id, dx: e.group.position.x - p.x, dz: e.group.position.z - p.z, moved: false }
    ev.stopPropagation()
    ev.preventDefault()
    controls.enabled = false
    renderer.domElement.setPointerCapture(ev.pointerId)
    renderer.domElement.style.cursor = 'grabbing'
  }
}

function onMove(ev) {
  if (dragging) {
    const p = floorPoint(ev)
    const e = entries.get(dragging.id)
    if (!p || !e) return
    const t = props.tables.find((x) => x.id === dragging.id)
    if (!t) return
    // en metros del local: dentro de su área, sin mostrador/plantas ni otras mesas
    const others = props.tables
      .filter((o) => o.id !== t.id && entries.get(o.id))
      .map((o) => {
        const gp = entries.get(o.id).group.position
        return { t: o, x: gp.x + W / 2, z: gp.z + D / 2 }
      })
    const prev = { x: e.group.position.x + W / 2, z: e.group.position.z + D / 2 }
    const q = dragTo(t, p.x + dragging.dx + W / 2, p.z + dragging.dz + D / 2, prev, others)
    e.group.position.set(q.x - W / 2, 0.12, q.z - D / 2) // se levanta un poco mientras se arrastra
    dragging.moved = true
    emit('move', { id: dragging.id, ...mToPct(q.x, q.z) })
    return
  }
  // cursor: mano sobre las mesas
  const id = tableAt(ev)
  renderer.domElement.style.cursor = id != null ? (props.editable ? 'grab' : 'pointer') : 'default'
}

function onUp(ev) {
  if (dragging) {
    const e = entries.get(dragging.id)
    if (e) e.group.position.y = 0
    renderer.domElement.releasePointerCapture?.(ev.pointerId)
    controls.enabled = true
    const wasMoved = dragging.moved
    const id = dragging.id
    dragging = null
    renderer.domElement.style.cursor = 'grab'
    rebuildRugs()
    if (!wasMoved) emitSelect(id)
    down = null
    return
  }
  // clic (sin arrastrar la cámara) = seleccionar
  if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 6 && down.id != null) {
    emitSelect(down.id)
  }
  down = null
}
function emitSelect(id) {
  const t = props.tables.find((x) => x.id === id)
  if (t) emit('select', t)
}

// =============================================================== cámara

let camAnim = null
function flyTo(pos, target = new THREE.Vector3(0, 0, 0)) {
  camAnim = {
    from: camera.position.clone(),
    to: pos,
    tFrom: controls.target.clone(),
    tTo: target,
    t: 0,
  }
}
/** En pantallas angostas la cámara se aleja para que quepa todo el salón. */
// encuadre: según la forma de la pantalla y el tamaño del local (16×10 m = 1)
const fit = () => THREE.MathUtils.clamp(1.75 / (camera.aspect || 1.75), 1, 2.4) * Math.max(W / 16, D / 10, 0.75)
const V3D = () => new THREE.Vector3(0, 9.5, 11).multiplyScalar(fit())
const view3d = () => flyTo(V3D())
const viewTop = () => flyTo(new THREE.Vector3(0, 17 * fit(), 0.01))
const viewSide = () => flyTo(new THREE.Vector3(-12, 5, 8).multiplyScalar(fit()))
function zoom(f) {
  const dir = camera.position.clone().sub(controls.target).multiplyScalar(f)
  const len = THREE.MathUtils.clamp(dir.length(), controls.minDistance, controls.maxDistance)
  flyTo(controls.target.clone().add(dir.setLength(len)), controls.target.clone())
}

// ============================================================== ciclo

function animate() {
  raf = requestAnimationFrame(animate)
  const dt = clock.getDelta()
  const time = clock.elapsedTime
  if (camAnim) {
    camAnim.t = Math.min(1, camAnim.t + dt / 0.7)
    const k = 1 - Math.pow(1 - camAnim.t, 3)
    camera.position.lerpVectors(camAnim.from, camAnim.to, k)
    controls.target.lerpVectors(camAnim.tFrom, camAnim.tTo, k)
    if (camAnim.t >= 1) camAnim = null
  }
  controls.autoRotate = autoRotate.value
  controls.update()
  // pared detrás de la cámara = oculta
  if (backWall) backWall.visible = camera.position.z > -D / 2 + 0.3
  if (leftWall) leftWall.visible = camera.position.x > -W / 2 + 0.3
  // las mesas que piden atención laten
  for (const e of entries.values()) {
    if (e.status === 'alerta' || e.status === 'listo') {
      const s = 0.5 + 0.5 * Math.sin(time * 5)
      e.ringMat.opacity = 0.45 + 0.5 * s
      e.label.position.y = 1.75 + 0.06 * s
    }
  }
  renderer.render(scene, camera)
}

function resize() {
  if (!renderer || !host.value) return
  const w = host.value.clientWidth
  const h = host.value.clientHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (!framed && w > 0) {
    framed = true
    camera.position.copy(V3D())
  }
}
let framed = false

onMounted(() => {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  } catch {
    emit('unsupported')
    return
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.touchAction = 'none'
  host.value.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  scene.background = new THREE.Color('#f6efe4')
  scene.fog = new THREE.Fog('#f6efe4', 26, 48)

  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
  camera.position.set(0, 9.5, 11).multiplyScalar(Math.max(W / 16, D / 10, 0.75))

  scene.add(new THREE.HemisphereLight('#fff6e8', '#b59b7c', 1.1))
  const sun = new THREE.DirectionalLight('#fff1dc', 2.2)
  sun.position.set(-6, 12, 7)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -W / 2 - 1
  sun.shadow.camera.right = W / 2 + 1
  sun.shadow.camera.top = D / 2 + 1
  sun.shadow.camera.bottom = -D / 2 - 1
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.02
  sun.shadow.radius = 4
  scene.add(sun)
  const fillLight = new THREE.DirectionalLight('#dfe8ff', 0.5)
  fillLight.position.set(8, 6, -4)
  scene.add(fillLight)

  makeMaterials()
  buildRoom()

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minDistance = 4
  controls.maxDistance = 40
  controls.maxPolarAngle = Math.PI * 0.47
  controls.autoRotateSpeed = 0.8
  controls.screenSpacePanning = false

  const el = renderer.domElement
  // pointerdown en CAPTURA sobre el contenedor: llega antes que OrbitControls
  // (que escucha en el canvas). Si se agarra una mesa se detiene ahí y la
  // cámara no se entera; si no, sigue y la cámara gira normal.
  el.parentElement.addEventListener('pointerdown', onDown, true)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointercancel', onUp)

  resizeObs = new ResizeObserver(resize)
  resizeObs.observe(host.value)
  resize()
  sync()
  animate()
})

watch(() => [props.tables, props.selectedId], sync, { deep: true })

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  resizeObs?.disconnect()
  if (!renderer) return
  for (const e of entries.values()) disposeEntry(e)
  entries.clear()
  scene.traverse((o) => {
    o.geometry?.dispose?.()
    if (o.material) {
      for (const m of [].concat(o.material)) {
        m.map?.dispose?.()
        m.dispose?.()
      }
    }
  })
  controls.dispose()
  renderer.dispose()
  renderer.domElement.remove()
})
</script>

<template>
  <div class="relative h-[460px] w-full overflow-hidden rounded-3xl border border-ink/10 bg-[#f6efe4] sm:h-[560px]">
    <div ref="host" class="absolute inset-0" />

    <!-- controles de cámara -->
    <div class="absolute right-3 top-3 flex flex-col gap-1.5">
      <button type="button" class="cam-btn" title="Vista 3D" @click="view3d"><Icon icon="carbon:cube" :width="16" :height="16" /></button>
      <button type="button" class="cam-btn" title="Vista desde arriba" @click="viewTop"><Icon icon="carbon:grid" :width="16" :height="16" /></button>
      <button type="button" class="cam-btn" title="Vista lateral" @click="viewSide"><Icon icon="carbon:side-panel-open" :width="16" :height="16" /></button>
      <button type="button" class="cam-btn" title="Acercar" @click="zoom(0.75)"><Icon icon="carbon:zoom-in" :width="16" :height="16" /></button>
      <button type="button" class="cam-btn" title="Alejar" @click="zoom(1.3)"><Icon icon="carbon:zoom-out" :width="16" :height="16" /></button>
      <button
        type="button"
        class="cam-btn"
        :class="autoRotate ? '!bg-ink !text-cream' : ''"
        title="Girar solo"
        @click="autoRotate = !autoRotate"
      >
        <Icon icon="carbon:rotate-360" :width="16" :height="16" />
      </button>
    </div>

    <p
      v-if="hint"
      class="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink/80 px-4 py-2 text-center text-[11px] font-semibold text-cream"
    >
      {{ editable ? 'Arrastra una mesa para moverla · ' : 'Toca una mesa para verla · ' }}arrastra el fondo para girar · rueda o pellizco para acercar
    </p>
  </div>
</template>

<style scoped>
.cam-btn {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.92);
  color: #241a17;
  box-shadow: 0 6px 16px -8px rgba(36, 26, 23, 0.45);
  transition: background 0.15s;
}
.cam-btn:hover {
  background: #fff;
}
</style>
