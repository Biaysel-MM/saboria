/**
 * Distribución del local, compartida por el plano 3D y el 2D (misma regla en los dos).
 *
 *   x (0..16 m) →
 *  ┌──────────────────────────────┬──────────────┐ z=0 (fondo)
 *  │ MOSTRADOR │                  │              │
 *  │───────────┘    INTERIOR      ║   TERRAZA    │
 *  │                              ║ (puerta)     │
 *  │                             (║)             │
 *  │ planta                       ║              │
 *  └──────────────────────────────┴──────────────┘ z=10 (frente)
 *
 * - posX/posY de una mesa (0..100) = CENTRO en % del local completo.
 * - Las zonas cuyo nombre suena a exterior (terraza, patio, jardín…) van en la
 *   terraza; las demás, adentro. Una mesa nunca sale de su área, no se mete en el
 *   mostrador ni en las plantas, y no se encima con otra mesa.
 */

/**
 * Medidas del local (metros). Son `let` exportados: los módulos que las importan
 * ven el valor nuevo al instante (enlace vivo de ES modules). Se cambian con
 * setFloorSize() desde los ajustes del local (admin → Mesas → Tamaño del local).
 */
export const SIZE_LIMITS = {
  interiorW: { min: 7, max: 25, def: 10.4 },
  terraceW: { min: 3, max: 15, def: 5.6 },
  depth: { min: 6, max: 20, def: 10 },
}
export let W = 16
export let D = 10
/** Pared que separa el interior de la terraza (x en metros) y su puerta (z). */
export let WALL_X = 10.4
export const WALL_T = 0.16
export let DOOR = { z0: 3.9, z1: 6.1 }
export let AREAS = {}
/** Mostrador (esquina del fondo a la izquierda) y otras cosas fijas del local. */
export const COUNTER = { x0: 0, x1: 3.6, z0: 0, z1: 2.1 }
export let PLANTS = []
const PLANT_R = 0.6
/** Espacio libre mínimo: contra paredes/baranda, contra el mostrador y entre mesas (m). */
export const WALL_GAP = 0.45
export const COUNTER_GAP = 0.7
export const TABLE_GAP = 0.6
export let OBSTACLES = []

const clampN = (v, k) => {
  const L = SIZE_LIMITS[k]
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.min(L.max, Math.max(L.min, n)) : L.def
}

/** Aplica el tamaño del local y recalcula áreas, puerta, plantas y obstáculos. */
export function setFloorSize({ interiorW, terraceW, depth } = {}) {
  const iw = clampN(interiorW, 'interiorW')
  const tw = clampN(terraceW, 'terraceW')
  D = clampN(depth, 'depth')
  WALL_X = iw
  W = iw + tw
  DOOR = { z0: D / 2 - 1.1, z1: D / 2 + 1.1 }
  AREAS = {
    interior: { x0: 0.12, x1: WALL_X - WALL_T / 2 - 0.05, z0: 0.12, z1: D - 0.05 },
    terraza: { x0: WALL_X + WALL_T / 2 + 0.08, x1: W - 0.2, z0: 0.22, z1: D - 0.2 },
  }
  PLANTS = [
    { x: 0.42, z: D - 0.42 }, // interior, esquina del frente
    { x: WALL_X - 0.42, z: 0.42 }, // interior, junto a la pared de la terraza
  ]
  OBSTACLES = [
    { ...COUNTER, x1: COUNTER.x1 + COUNTER_GAP, z1: COUNTER.z1 + COUNTER_GAP }, // + espacio para hacer fila
    { x0: WALL_X - 0.8, x1: WALL_X + 0.8, z0: DOOR.z0, z1: DOOR.z1 }, // paso libre por la puerta
    ...PLANTS.map((p) => ({ x0: p.x - PLANT_R, x1: p.x + PLANT_R, z0: p.z - PLANT_R, z1: p.z + PLANT_R })),
  ]
}
setFloorSize()

/** Tamaño guardado en los ajustes del local (siteTexts) → objeto para setFloorSize. */
export const sizeFromSettings = (s) => ({
  interiorW: s?.floorInteriorW,
  terraceW: s?.floorTerraceW,
  depth: s?.floorDepth,
})

const OUTDOOR = /terra|patio|exterior|afuera|jard|balc|azotea|rooftop/i
export const areaOf = (zone) => (OUTDOOR.test(zone || '') ? 'terraza' : 'interior')

/** Medidas de la mesa (tablero) y de su huella con sillas, en metros. */
export function tableDims(t) {
  const seats = Math.min(t.seats || 2, 14)
  let halfW
  let halfD
  let r = 0
  if (t.shape === 'round') {
    r = 0.42 + seats * 0.045
    halfW = halfD = r
  } else if (t.shape === 'rect') {
    halfW = (0.9 + Math.ceil(seats / 2) * 0.55) / 2
    halfD = 0.5
  } else {
    halfW = halfD = (0.75 + Math.min(seats, 8) * 0.07) / 2
  }
  return { r, halfW, halfD, extW: halfW + 0.55, extD: halfD + 0.55 }
}

export const pctToM = (posX, posY) => ({ x: (posX / 100) * W, z: (posY / 100) * D })
export const mToPct = (x, z) => ({
  posX: Math.round((x / W) * 1000) / 10,
  posY: Math.round((z / D) * 1000) / 10,
})

const clamp = (v, a, b) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)))

// tocarse justo en el borde no cuenta como choque (tolerancia por redondeo)
const EPS = 1e-6
const hits = (a, b) => a.x0 < b.x1 - EPS && a.x1 > b.x0 + EPS && a.z0 < b.z1 - EPS && a.z1 > b.z0 + EPS
const boxOf = (x, z, d) => ({ x0: x - d.extW, x1: x + d.extW, z0: z - d.extD, z1: z + d.extD })

/** Deja la mesa dentro de su área y fuera del mostrador y las plantas. */
export function confine(t, x, z) {
  const d = tableDims(t)
  const A = AREAS[areaOf(t.zone)]
  const a = { x0: A.x0 + WALL_GAP, x1: A.x1 - WALL_GAP, z0: A.z0 + WALL_GAP, z1: A.z1 - WALL_GAP }
  const fit = () => {
    x = clamp(x, a.x0 + d.extW, a.x1 - d.extW)
    z = clamp(z, a.z0 + d.extD, a.z1 - d.extD)
  }
  fit()
  for (const o of OBSTACLES) {
    const b = boxOf(x, z, d)
    if (!hits(b, o)) continue
    // se empuja hacia el lado que menos haya que mover
    const pushes = [
      { dx: o.x1 - b.x0, dz: 0 },
      { dx: o.x0 - b.x1, dz: 0 },
      { dx: 0, dz: o.z1 - b.z0 },
      { dx: 0, dz: o.z0 - b.z1 },
    ]
      .map((p) => ({ ...p, x: x + p.dx, z: z + p.dz }))
      .filter((p) => p.x - d.extW >= a.x0 - 1e-6 && p.x + d.extW <= a.x1 + 1e-6 && p.z - d.extD >= a.z0 - 1e-6 && p.z + d.extD <= a.z1 + 1e-6)
      .sort((p, q) => Math.abs(p.dx) + Math.abs(p.dz) - (Math.abs(q.dx) + Math.abs(q.dz)))
    if (pushes[0]) {
      x = pushes[0].x
      z = pushes[0].z
    }
  }
  return { x, z }
}

/** Posición de una mesa para mostrarla (en metros), ya corregida. */
export const placeOf = (t) => {
  const p = pctToM(t.posX ?? 50, t.posY ?? 50)
  return confine(t, p.x, p.z)
}

/**
 * Posición mientras se arrastra: dentro del área, sin mostrador/plantas y sin
 * encimarse con otras mesas (si choca, se desliza por un solo eje o se queda).
 * `others` = [{ t, x, z }] en metros. `prev` = última posición válida.
 */
/** ¿La mesa `t` en `p` deja el espacio mínimo con las demás? */
function freeOf(t, p, others, slack = 0) {
  const d = tableDims(t)
  const g = (TABLE_GAP - slack) / 2
  return others.every((o) => {
    const od = tableDims(o.t)
    return !hits(boxOf(p.x, p.z, { extW: d.extW + g, extD: d.extD + g }), boxOf(o.x, o.z, { extW: od.extW + g, extD: od.extD + g }))
  })
}

export function dragTo(t, x, z, prev, others) {
  const target = confine(t, x, z)
  // si ya estaba encimada (plano viejo) se deja mover libremente para poder separarla
  if (!freeOf(t, prev, others)) return target
  for (const c of [target, confine(t, x, prev.z), confine(t, prev.x, z)]) {
    if (freeOf(t, c, others)) return c
  }
  return prev
}

/**
 * Acomoda todas las mesas: cada una dentro de su área y, si se encima con otra,
 * se busca el lugar libre más cercano (en anillos de 25 cm). Devuelve id → {x,z}.
 */
export function arrange(tables) {
  const placed = []
  const out = {}
  const sorted = [...tables].sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
  for (const t of sorted) {
    let p = placeOf(t)
    if (!freeOf(t, p, placed, 0.15)) {
      let found = false
      search: for (let r = 0.25; r <= Math.max(W, D); r += 0.25) {
        const steps = Math.max(8, Math.round((2 * Math.PI * r) / 0.25))
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2
          const c = confine(t, p.x + Math.cos(a) * r, p.z + Math.sin(a) * r)
          if (freeOf(t, c, placed)) {
            p = c
            found = true
            break search
          }
        }
      }
      // no hay hueco libre en su área: queda marcada como "no cabe"
      if (!found) p = { ...p, overflow: true }
    }
    placed.push({ t, ...p })
    out[t.id] = p
  }
  return out
}

/** Mesas que no caben en su área con el tamaño actual del local. */
export const overflowOf = (tables) =>
  Object.entries(arrange(tables))
    .filter(([, p]) => p.overflow)
    .map(([id]) => tables.find((t) => String(t.id) === String(id)))
    .filter(Boolean)

/** ¿Cabe una mesa más (`t`) en su área junto a las que ya hay? */
export function fitsOne(tables, t) {
  const probe = { ...t, id: '__nueva__', number: 1e9 }
  return !arrange([...tables, probe]).__nueva__.overflow
}

/** Resumen por área: mesas, puestos, m² y si ya no cabe ni una mesa chica. */
export function areaSummary(tables) {
  const res = {}
  for (const k of Object.keys(AREAS)) {
    const A = AREAS[k]
    const list = tables.filter((t) => areaOf(t.zone) === k)
    res[k] = {
      tables: list.length,
      seats: list.reduce((n, t) => n + (t.seats || 0), 0),
      m2: Math.round((A.x1 - A.x0) * (A.z1 - A.z0)),
      full: !fitsOne(tables, { shape: 'round', seats: 2, zone: k === 'terraza' ? 'Terraza' : 'Interior', posX: 50, posY: 50 }),
    }
  }
  return res
}
