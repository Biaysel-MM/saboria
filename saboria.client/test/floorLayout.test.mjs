/**
 * Reglas del plano del local (src/utils/floorLayout.js).
 * Ejecutar: npm test  (usa el runner integrado de Node, sin dependencias)
 */
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import * as L from '../src/utils/floorLayout.js'

const table = (id, over = {}) => ({ id, number: id, seats: 4, shape: 'square', zone: 'Interior', posX: 50, posY: 50, ...over })

/** Caja de la mesa con sus sillas (m). */
const boxOf = (t, p) => {
  const d = L.tableDims(t)
  return { x0: p.x - d.extW, x1: p.x + d.extW, z0: p.z - d.extD, z1: p.z + d.extD }
}
// tocarse en el borde no es choque (1 µm de tolerancia por redondeo)
const E = 1e-6
const overlap = (a, b) => a.x0 < b.x1 - E && a.x1 > b.x0 + E && a.z0 < b.z1 - E && a.z1 > b.z0 + E
const inside = (b, A) => b.x0 >= A.x0 - 1e-6 && b.x1 <= A.x1 + 1e-6 && b.z0 >= A.z0 - 1e-6 && b.z1 <= A.z1 + 1e-6

beforeEach(() => L.setFloorSize()) // medidas por defecto antes de cada prueba

test('las zonas de afuera van a la terraza y el resto al salón', () => {
  for (const z of ['Terraza', 'patio', 'Jardín', 'Balcón', 'Rooftop']) assert.equal(L.areaOf(z), 'terraza', z)
  for (const z of ['Interior', 'Salón', 'Barra', '', undefined]) assert.equal(L.areaOf(z), 'interior', String(z))
})

test('una mesa nunca sale de su área (con margen a la pared)', () => {
  const corners = [
    [0, 0],
    [100, 0],
    [0, 100],
    [100, 100],
  ]
  for (const zone of ['Interior', 'Terraza']) {
    const A = L.AREAS[L.areaOf(zone)]
    const inner = { x0: A.x0 + L.WALL_GAP, x1: A.x1 - L.WALL_GAP, z0: A.z0 + L.WALL_GAP, z1: A.z1 - L.WALL_GAP }
    for (const [posX, posY] of corners) {
      const t = table(1, { zone, posX, posY })
      assert.ok(inside(boxOf(t, L.placeOf(t)), inner), `${zone} en (${posX},${posY})`)
    }
  }
})

test('una mesa no queda encima del mostrador, las plantas ni la puerta', () => {
  // se prueba una grilla de posiciones por todo el salón
  for (let x = 0; x <= 100; x += 5) {
    for (let y = 0; y <= 100; y += 5) {
      const t = table(1, { posX: x, posY: y, seats: 2, shape: 'round' })
      const b = boxOf(t, L.placeOf(t))
      for (const o of L.OBSTACLES) assert.ok(!overlap(b, o), `(${x},${y}) choca con ${JSON.stringify(o)}`)
    }
  }
})

test('al arrastrar, una mesa no se mete encima de otra', () => {
  const a = table(1)
  const pa = L.placeOf(a)
  const b = table(2, { posX: 20, posY: 80 })
  const start = L.placeOf(b)
  // se intenta llevar la mesa 2 justo encima de la 1
  const q = L.dragTo(b, pa.x, pa.z, start, [{ t: a, ...pa }])
  const gap = L.TABLE_GAP / 2
  const grow = (bx) => ({ x0: bx.x0 - gap, x1: bx.x1 + gap, z0: bx.z0 - gap, z1: bx.z1 + gap })
  assert.ok(!overlap(grow(boxOf(b, q)), grow(boxOf(a, pa))))
})

test('arrange separa las mesas guardadas una encima de otra', () => {
  const ts = [table(1), table(2), table(3)] // las tres en el mismo punto
  const out = L.arrange(ts)
  for (let i = 0; i < ts.length; i++) {
    for (let j = i + 1; j < ts.length; j++) {
      assert.ok(!overlap(boxOf(ts[i], out[ts[i].id]), boxOf(ts[j], out[ts[j].id])), `${i} y ${j}`)
    }
  }
  assert.equal(L.overflowOf(ts).length, 0)
})

test('si el área se llena, la mesa que sobra se marca como "no cabe"', () => {
  const ts = Array.from({ length: 12 }, (_, i) => table(i + 1, { zone: 'Terraza', posX: 80 }))
  const over = L.overflowOf(ts)
  assert.ok(over.length > 0, 'debería sobrar alguna')
  assert.ok(over.length < ts.length, 'pero alguna sí cabe')
  assert.equal(L.areaSummary(ts).terraza.full, true)
  assert.equal(L.fitsOne(ts, table(99, { zone: 'Terraza' })), false)
  assert.equal(L.fitsOne(ts, table(99, { zone: 'Interior' })), true)
})

test('agrandar la terraza hace que quepan más mesas', () => {
  const ts = Array.from({ length: 6 }, (_, i) => table(i + 1, { zone: 'Terraza', posX: 80 }))
  const before = L.overflowOf(ts).length
  L.setFloorSize({ interiorW: 10.4, terraceW: 12, depth: 10 })
  assert.equal(L.W, 22.4)
  assert.ok(L.overflowOf(ts).length < before)
  assert.equal(L.overflowOf(ts).length, 0)
})

test('setFloorSize respeta los límites y usa valores por defecto', () => {
  L.setFloorSize({ interiorW: 1, terraceW: 999, depth: 'x' })
  assert.equal(L.WALL_X, L.SIZE_LIMITS.interiorW.min)
  assert.equal(L.W - L.WALL_X, L.SIZE_LIMITS.terraceW.max)
  assert.equal(L.D, L.SIZE_LIMITS.depth.def)
  // la puerta queda centrada en el fondo
  assert.equal((L.DOOR.z0 + L.DOOR.z1) / 2, L.D / 2)
})

test('porcentaje ↔ metros es reversible', () => {
  const p = L.pctToM(37.5, 62.5)
  assert.deepEqual(L.mToPct(p.x, p.z), { posX: 37.5, posY: 62.5 })
})
