/**
 * Lógica pura del flujo del local (src/floor/floor.util.ts).
 * Ejecutar: npm test  (runner integrado de Node; Node 24 ejecuta TypeScript)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BILLABLE,
  NEXT_STATUS,
  distribute,
  newCouponCode,
  newToken,
} from '../src/floor/floor.util.ts';

test('distribute: las partes suman exactamente el total', () => {
  const cases: [number, number[]][] = [
    [100, [1, 1, 1]],
    [1001, [1, 1, 1]],
    [7, [3, 3, 3]],
    [250, [450, 180, 95]],
    [1, [1, 1, 1, 1]],
  ];
  for (const [total, w] of cases) {
    const out = distribute(total, w);
    assert.equal(out.reduce((a, b) => a + b, 0), total, `${total} en ${w}`);
    assert.ok(out.every((n) => Number.isInteger(n) && n >= 0));
  }
});

test('distribute: reparte en proporción y sin diferencias de más de 1 peso', () => {
  assert.deepEqual(distribute(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(distribute(90, [2, 1]), [60, 30]);
  const out = distribute(1000, [1, 1, 1, 1, 1, 1, 1]);
  assert.ok(Math.max(...out) - Math.min(...out) <= 1);
});

test('distribute: sin total o sin pesos devuelve ceros', () => {
  assert.deepEqual(distribute(0, [1, 2]), [0, 0]);
  assert.deepEqual(distribute(50, [0, 0]), [0, 0]);
  assert.deepEqual(distribute(50, []), []);
});

test('estados del pedido: solo avanza hacia adelante', () => {
  assert.deepEqual(NEXT_STATUS.pendiente, ['recibido']);
  assert.ok(NEXT_STATUS.recibido.includes('preparando'));
  assert.deepEqual(NEXT_STATUS.listo, ['entregado']);
  assert.deepEqual(NEXT_STATUS.entregado, []);
  assert.deepEqual(NEXT_STATUS.cancelado, []);
  // un pedido cancelado no se cobra
  assert.ok(!BILLABLE.includes('cancelado'));
});

test('tokens y cupones: formato y sin repetirse', () => {
  const tokens = new Set(Array.from({ length: 200 }, newToken));
  assert.equal(tokens.size, 200);
  for (const t of tokens) assert.match(t, /^[A-Za-z0-9_-]{22}$/);
  for (let i = 0; i < 50; i++) {
    // sin 0/O/1/I para que no se confundan al dictarlo
    assert.match(newCouponCode(), /^SAB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  }
});
