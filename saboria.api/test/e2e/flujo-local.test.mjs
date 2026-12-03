/**
 * Flujo completo del local contra la API de prueba (lo levanta test/run-e2e.mjs
 * con una base `_test` recién sembrada). Las pruebas van EN ORDEN y comparten
 * estado: cada una sigue la historia de la anterior.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';

const API = process.env.E2E_API;
if (!API) throw new Error('Corre estas pruebas con: npm run test:e2e');

/** Llamada a la API. Devuelve { status, body }. */
async function call(method, path, { token, body } = {}) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: r.status, body: json };
}
/** Como `call` pero exige 2xx y devuelve el cuerpo. */
async function ok(method, path, opts) {
  const r = await call(method, path, opts);
  assert.ok(r.status >= 200 && r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
const login = async (email, password) => (await ok('POST', '/auth/login', { body: { email, password } })).token;

// estado compartido entre pruebas
const S = {};

before(async () => {
  // credenciales del seed (solo existen en la base de prueba / desarrollo)
  S.admin = await login('admin@saboria.do', 'Saboria2026!');
  S.mesero = await login('mesero@saboria.do', 'Personal2026!');
  S.cocina = await login('cocina@saboria.do', 'Personal2026!');
  S.caja = await login('caja@saboria.do', 'Personal2026!');

  // cliente nuevo: registro + verificación con el código de desarrollo
  const email = `cliente.${Date.now()}@prueba.test`;
  const password = 'Prueba-12345';
  const reg = await ok('POST', '/auth/register', { body: { fullName: 'Ana Prueba', email, password } });
  assert.ok(reg.devCode, 'sin SMTP el registro devuelve devCode');
  await ok('POST', '/auth/verify', { body: { email, code: reg.devCode } });
  S.cliente = await login(email, password);

  const boot = await ok('GET', '/bootstrap');
  const products = (boot.products ?? []).filter((p) => p.isActive !== false && p.isAvailable !== false);
  assert.ok(products.length >= 2, 'el seed trae productos');
  S.p1 = products[0];
  S.p2 = products[1];

  const tables = await ok('GET', '/admin/tables', { token: S.admin });
  S.table = tables.find((t) => t.number === 1);
  S.table2 = tables.find((t) => t.number === 2);
  assert.ok(S.table && S.table2, 'el seed trae las mesas 1 y 2');

  // meta de fidelidad baja para probar el cupón en dos visitas
  await ok('PUT', '/admin/settings', { token: S.admin, body: { loyaltyGoal: 2, loyaltyEnabled: true } });
});

// ------------------------------------------------------------ permisos
test('permisos: un cliente no entra al panel del personal y sin sesión no hay beneficios', async () => {
  assert.equal((await call('GET', '/staff/floor', { token: S.cliente })).status, 403);
  assert.equal((await call('GET', '/me/beneficios')).status, 401);
  assert.equal((await call('GET', '/admin/tables', { token: S.mesero })).status, 403);
});

// ------------------------------------------------------- pedido en mesa
test('un pedido desde el QR de una mesa sin abrir queda pendiente hasta que el mesero lo acepta', async () => {
  const order = await ok('POST', `/mesa/${S.table.qrToken}/orders`, {
    token: S.cliente,
    body: {
      items: [
        { productId: S.p1.id, qty: 2, diner: 'Ana' },
        { productId: S.p2.id, qty: 1, diner: 'Luis' },
      ],
    },
  });
  assert.equal(order.status, 'pendiente');
  S.order = order;
  S.sessionId = order.sessionId;

  const accepted = await ok('POST', `/staff/orders/${order.id}/accept`, { token: S.mesero, body: {} });
  assert.equal(accepted.status, 'recibido');
  const detail = await ok('GET', `/staff/sessions/${S.sessionId}`, { token: S.mesero });
  assert.equal(detail.session.confirmed, true, 'aceptar el pedido confirma la mesa');
});

test('un pedido con un producto inexistente se rechaza y no abre la mesa', async () => {
  const r = await call('POST', `/mesa/${S.table2.qrToken}/orders`, { body: { items: [{ productId: 999999, qty: 1 }] } });
  assert.equal(r.status, 400);
  const view = await ok('GET', `/mesa/${S.table2.qrToken}`);
  assert.equal(view.session, null);
});

test('cocina prepara y marca listo; no puede saltar estados ni marcar entregado', async () => {
  const id = S.order.id;
  const st = (token, status) => call('POST', `/staff/orders/${id}/status`, { token, body: { status } });

  assert.equal((await st(S.cocina, 'entregado')).status, 400, 'recibido → entregado no se permite');
  assert.equal((await st(S.cocina, 'preparando')).status, 201);
  assert.equal((await st(S.cocina, 'listo')).status, 201);
  assert.equal((await st(S.cocina, 'entregado')).status, 403, 'la entrega la marca el mesero');
  const r = await st(S.mesero, 'entregado');
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'entregado');
  assert.ok(r.body.readyAt && r.body.deliveredAt);
});

// --------------------------------------------------------------- cuenta
test('la cuenta suma lo pedido y se divide en partes iguales sin perder pesos', async () => {
  const view = await ok('GET', `/mesa/${S.table.qrToken}`);
  const expected = S.p1.price * 2 + S.p2.price;
  assert.equal(view.totals.subtotal, expected);

  const split = await ok('POST', `/mesa/${S.table.qrToken}/split`, { body: { mode: 'iguales', parts: 3, tipPct: 10 } });
  assert.equal(split.splits.length, 3);
  const sum = split.splits.reduce((a, s) => a + s.total, 0);
  assert.equal(sum, split.totals.total, 'las partes suman el total con propina y servicio');
  assert.equal(split.totals.tip, Math.round((expected * 10) / 100));
  S.splits = split.splits;
});

test('dividir por montos exige que sumen el subtotal', async () => {
  const r = await call('POST', `/mesa/${S.table.qrToken}/split`, {
    body: { mode: 'montos', amounts: [{ label: 'Ana', amount: 1 }] },
  });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /deben sumar/);
  // la división anterior sigue intacta
  const view = await ok('GET', `/mesa/${S.table.qrToken}`);
  assert.equal(view.splits.length, 3);
});

test('dividir por persona agrupa lo de cada comensal', async () => {
  const split = await ok('POST', `/mesa/${S.table.qrToken}/split`, { body: { mode: 'persona', tipPct: 10 } });
  const byLabel = Object.fromEntries(split.splits.map((s) => [s.label, s]));
  assert.equal(byLabel.Ana.subtotal, S.p1.price * 2);
  assert.equal(byLabel.Luis.subtotal, S.p2.price);
  S.splits = split.splits;
});

test('no se puede cerrar la mesa si falta cobrar', async () => {
  const r = await call('POST', `/staff/sessions/${S.sessionId}/close`, { token: S.mesero, body: {} });
  assert.equal(r.status, 409);
  assert.match(r.body.message, /Falta cobrar/);
});

test('al cobrar todas las partes la mesa se cierra y el cliente gana un sello', async () => {
  for (const s of S.splits) {
    await ok('POST', `/staff/splits/${s.id}/pay`, { token: S.mesero, body: { method: 'efectivo' } });
  }
  const again = await call('POST', `/staff/splits/${S.splits[0].id}/pay`, { token: S.mesero, body: { method: 'efectivo' } });
  assert.equal(again.status, 400, 'una parte pagada no se cobra dos veces');

  const view = await ok('GET', `/mesa/${S.table.qrToken}`);
  assert.equal(view.session, null, 'la mesa quedó libre');
  const ben = await ok('GET', '/me/beneficios', { token: S.cliente });
  assert.equal(ben.stamps, 1);
  assert.equal(ben.coupons.length, 0);
});

// ------------------------------------------------------------ fidelidad
test('al llegar a la meta de sellos se crea un cupón que se canjea una sola vez', async () => {
  // segunda visita: esta vez el mesero abre la mesa antes
  await ok('POST', `/staff/tables/${S.table.id}/open`, { token: S.mesero, body: { guests: 2 } });
  const order = await ok('POST', `/mesa/${S.table.qrToken}/orders`, {
    token: S.cliente,
    body: { items: [{ productId: S.p1.id, qty: 1 }] },
  });
  assert.equal(order.status, 'recibido', 'mesa abierta por el mesero y sin notas: va directo a cocina');
  await ok('POST', `/staff/sessions/${order.sessionId}/pay`, { token: S.caja, body: { method: 'tarjeta' } });

  const ben = await ok('GET', '/me/beneficios', { token: S.cliente });
  assert.equal(ben.stamps, 0, 'los 2 sellos se cambiaron por el cupón');
  assert.equal(ben.coupons.length, 1);
  const code = ben.coupons[0].code;

  const used = await ok('POST', '/staff/coupons/redeem', { token: S.caja, body: { code: code.toLowerCase() } });
  assert.equal(used.status, 'usado');
  const twice = await call('POST', '/staff/coupons/redeem', { token: S.caja, body: { code } });
  assert.equal(twice.status, 400);
});

// ------------------------------------------------------------- reseñas
test('reseña de quien pidió: "Pidió aquí", resumen por estrellas y sin fotos de otros sitios', async () => {
  const created = await ok('POST', `/products/${S.p1.id}/reviews`, {
    token: S.cliente,
    body: { rating: 5, comment: 'Riquísimo', photoUrl: 'https://otro-sitio.example/foto.png' },
  });
  assert.equal(created.review.photoUrl, null, 'solo se aceptan fotos subidas a la API');
  assert.equal(created.summary.dist[5] >= 1, true);
  S.reviewId = created.review.id;

  await ok('POST', `/reviews/${S.reviewId}/replies`, { token: S.admin, body: { comment: '¡Gracias por venir!' } });

  const list = await ok('GET', `/products/${S.p1.id}/reviews`);
  const mine = list.reviews.find((r) => r.id === S.reviewId);
  assert.equal(mine.verified, true, 'pidió el producto en el local');
  assert.equal(mine.replies[0].user.isStaff, true, 'la respuesta del admin sale como del local');
  assert.equal(mine.user.role, undefined, 'el rol no se expone');
});

test('una foto subida a la API sí se guarda en la reseña', async () => {
  const fd = new FormData();
  // PNG de 1×1
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  fd.append('file', new Blob([png], { type: 'image/png' }), 'foto.png');
  const up = await fetch(`${API}/reviews/photo`, { method: 'POST', body: fd, headers: { Authorization: `Bearer ${S.cliente}` } });
  assert.equal(up.status, 201);
  const { url } = await up.json();
  assert.match(url, /^\/uploads\/[\w-]+\.png$/);

  const edited = await ok('PUT', `/reviews/${S.reviewId}`, { token: S.cliente, body: { rating: 4, comment: 'Muy bueno', photoUrl: url } });
  assert.equal(edited.review.photoUrl, url);
  // la foto de prueba no se queda en la carpeta de imágenes
  await rm(new URL(`../..${url}`, import.meta.url), { force: true });
});

// ----------------------------------------------------------- mostrador
test('mostrador: pedido con número del día y cobro en caja', async () => {
  const o = await ok('POST', '/staff/counter/orders', {
    token: S.caja,
    body: { items: [{ productId: S.p2.id, qty: 1 }], customerName: 'Pedro' },
  });
  assert.equal(o.channel, 'mostrador');
  assert.ok(o.pickupNumber >= 1);
  const paid = await ok('POST', `/staff/counter/orders/${o.id}/pay`, { token: S.caja, body: { method: 'efectivo' } });
  assert.ok(paid.paidAt);
  const o2 = await ok('POST', '/staff/counter/orders', { token: S.caja, body: { items: [{ productId: S.p1.id, qty: 1 }] } });
  assert.equal(o2.pickupNumber, o.pickupNumber + 1, 'los números del día van seguidos');
});
