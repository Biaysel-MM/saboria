import { randomBytes } from 'node:crypto';

/** Token opaco para QR de mesa y enlaces de cuenta (22 chars, URL-safe). */
export const newToken = () => randomBytes(16).toString('base64url');

/** Código de cupón legible (sin 0/O/1/I para no confundir). */
export function newCouponCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  let code = '';
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `SAB-${code.slice(0, 4)}-${code.slice(4)}`;
}

export const ORDER_STATUSES = [
  'pendiente',
  'recibido',
  'preparando',
  'listo',
  'entregado',
  'cancelado',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Avances permitidos (cancelar se valida aparte). */
export const NEXT_STATUS: Record<string, OrderStatus[]> = {
  pendiente: ['recibido'],
  recibido: ['preparando', 'listo'],
  preparando: ['listo'],
  listo: ['entregado'],
  entregado: [],
  cancelado: [],
};

/** Pedidos que cuentan para la cuenta (todo menos cancelados). */
export const BILLABLE = ['pendiente', 'recibido', 'preparando', 'listo', 'entregado'];

export const PAY_METHODS = ['efectivo', 'tarjeta', 'transferencia'] as const;

/** Inicio del día local (servidor) para números de mostrador y métricas. */
export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Reparte `total` en partes enteras proporcionales a `weights` sin perder pesos. */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((r) => Math.floor(r));
  let rest = total - out.reduce((a, b) => a + b, 0);
  // los restos más grandes reciben el peso sobrante
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (rest <= 0) break;
    out[i] += 1;
    rest -= 1;
  }
  return out;
}
