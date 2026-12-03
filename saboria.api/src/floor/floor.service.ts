import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LoyaltyService } from './loyalty.service';
import {
  BILLABLE,
  NEXT_STATUS,
  OrderStatus,
  distribute,
  newToken,
  startOfToday,
} from './floor.util';

export interface OrderLineInput {
  productId: number;
  qty: number;
  note?: string;
  diner?: string;
}

export interface SplitInput {
  mode: 'unica' | 'persona' | 'iguales' | 'montos';
  parts?: number;
  amounts?: { label: string; amount: number }[];
  tipPct?: number;
}

const orderInclude = {
  items: { orderBy: { id: 'asc' as const } },
  session: { select: { id: true, table: { select: { id: true, number: true, label: true } } } },
};

/** Límite anti-abuso: pedidos por mesa en 10 minutos. */
const MAX_ORDERS_PER_10MIN = 8;

/**
 * Núcleo del flujo del local: sesiones de mesa, pedidos, cocina, cuenta
 * dividida y cobro. Lo usan los endpoints públicos (QR) y los del personal.
 */
@Injectable()
export class FloorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
  ) {}

  // ================================================================ mesas

  listTables() {
    return this.prisma.diningTable.findMany({
      orderBy: [{ number: 'asc' }],
      include: { waiter: { select: { id: true, fullName: true } } },
    });
  }

  async createTable(dto: {
    number: number;
    label?: string;
    seats?: number;
    shape?: string;
    zone?: string;
    waiterId?: number | null;
  }) {
    const exists = await this.prisma.diningTable.findUnique({
      where: { number: dto.number },
    });
    if (exists) throw new ConflictException(`Ya existe la mesa ${dto.number}`);
    const count = await this.prisma.diningTable.count();
    return this.prisma.diningTable.create({
      data: {
        number: dto.number,
        label: dto.label?.trim() || null,
        seats: dto.seats ?? 4,
        shape: dto.shape ?? 'square',
        zone: dto.zone?.trim() || 'Interior',
        waiterId: dto.waiterId ?? null,
        // se acomodan en cuadrícula; luego el admin las arrastra
        posX: 8 + (count % 5) * 19,
        posY: 10 + Math.floor(count / 5) * 22,
        qrToken: newToken(),
      },
    });
  }

  async updateTable(
    id: number,
    dto: Partial<{
      number: number;
      label: string | null;
      seats: number;
      shape: string;
      zone: string;
      isActive: boolean;
      waiterId: number | null;
    }>,
  ) {
    await this.ensureTable(id);
    if (dto.number !== undefined) {
      const clash = await this.prisma.diningTable.findFirst({
        where: { number: dto.number, id: { not: id } },
      });
      if (clash) throw new ConflictException(`Ya existe la mesa ${dto.number}`);
    }
    return this.prisma.diningTable.update({
      where: { id },
      data: {
        ...dto,
        label: dto.label === undefined ? undefined : dto.label?.trim() || null,
      },
    });
  }

  async deleteTable(id: number) {
    await this.ensureTable(id);
    const open = await this.prisma.tableSession.count({
      where: { tableId: id, status: { not: 'closed' } },
    });
    if (open) {
      throw new ConflictException('La mesa tiene una cuenta abierta; ciérrala primero');
    }
    await this.prisma.diningTable.delete({ where: { id } });
    return { success: true };
  }

  async saveLayout(items: { id: number; posX: number; posY: number }[]) {
    await this.prisma.$transaction(
      items.map((i) =>
        this.prisma.diningTable.update({
          where: { id: i.id },
          data: {
            posX: Math.min(100, Math.max(0, i.posX)),
            posY: Math.min(100, Math.max(0, i.posY)),
          },
        }),
      ),
    );
    return { success: true };
  }

  async regenerateQr(id: number) {
    await this.ensureTable(id);
    return this.prisma.diningTable.update({
      where: { id },
      data: { qrToken: newToken() },
    });
  }

  /** Plano público: ocupación sin datos de los clientes. */
  async publicPlan() {
    const tables = await this.prisma.diningTable.findMany({
      where: { isActive: true },
      orderBy: [{ number: 'asc' }],
      include: {
        sessions: {
          where: { status: { not: 'closed' } },
          select: { id: true, guests: true },
        },
      },
    });
    return tables.map((t) => ({
      id: t.id,
      number: t.number,
      label: t.label,
      seats: t.seats,
      shape: t.shape,
      zone: t.zone,
      posX: t.posX,
      posY: t.posY,
      occupied: t.sessions.length > 0,
    }));
  }

  // ======================================================= mesa (público)

  async tableByToken(token: string) {
    const table = await this.prisma.diningTable.findUnique({
      where: { qrToken: token },
    });
    if (!table || !table.isActive) {
      throw new NotFoundException(
        'Este QR ya no es válido. Pídele al personal el QR de tu mesa.',
      );
    }
    return table;
  }

  private openSession(tableId: number) {
    return this.prisma.tableSession.findFirst({
      where: { tableId, status: { not: 'closed' } },
      orderBy: { openedAt: 'desc' },
    });
  }

  /** Estado de la mesa para el cliente que escaneó el QR. */
  async tableView(token: string) {
    const table = await this.tableByToken(token);
    const session = await this.openSession(table.id);
    const base = {
      table: {
        number: table.number,
        label: table.label,
        seats: table.seats,
        zone: table.zone,
      },
    };
    if (!session) return { ...base, session: null, orders: [], splits: [], totals: null };
    return { ...base, ...(await this.sessionDetail(session.id)) };
  }

  /** Detalle de una sesión: pedidos, partes de la cuenta y totales. */
  async sessionDetail(sessionId: number) {
    const [session, settings] = await Promise.all([
      this.prisma.tableSession.findUnique({
        where: { id: sessionId },
        include: {
          table: { select: { id: true, number: true, label: true } },
          orders: { include: { items: true }, orderBy: { createdAt: 'asc' } },
          splits: { orderBy: { id: 'asc' } },
        },
      }),
      this.prisma.siteSetting.findFirst(),
    ]);
    if (!session) throw new NotFoundException('Mesa no encontrada');
    const subtotal = this.subtotalOf(session.orders);
    const service = Math.round(
      (subtotal * (settings?.serviceChargePct ?? 0)) / 100,
    );
    const tip = Math.round((subtotal * session.tipPct) / 100);
    const { orders, splits, ...rest } = session;
    return {
      session: rest,
      orders,
      splits: splits.map((s) => ({ ...s, items: JSON.parse(s.itemsJson), itemsJson: undefined })),
      totals: {
        subtotal,
        service,
        servicePct: settings?.serviceChargePct ?? 0,
        tip,
        tipPct: session.tipPct,
        total: subtotal + service + tip,
        paid: splits.filter((s) => s.status === 'pagada').reduce((a, s) => a + s.total, 0),
      },
    };
  }

  private subtotalOf(
    orders: { status: string; items: { unitPrice: number; qty: number }[] }[],
  ) {
    return orders
      .filter((o) => BILLABLE.includes(o.status))
      .flatMap((o) => o.items)
      .reduce((a, i) => a + i.unitPrice * i.qty, 0);
  }

  /** El cliente envía un pedido desde el QR de su mesa. */
  async placeTableOrder(
    token: string,
    dto: { items: OrderLineInput[]; note?: string },
    userId: number | null,
  ) {
    const table = await this.tableByToken(token);
    // validar productos ANTES de abrir nada: un pedido inválido (agotado,
    // inexistente) no debe dejar una mesa "ocupada" vacía
    const lines = await this.buildLines(dto.items);
    let session = await this.openSession(table.id);

    if (session) {
      const recent = await this.prisma.order.count({
        where: {
          sessionId: session.id,
          createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
        },
      });
      if (recent >= MAX_ORDERS_PER_10MIN) {
        throw new BadRequestException(
          'Se enviaron muchos pedidos seguidos. Llama al mesero si necesitas algo más.',
        );
      }
      if (!session.confirmed) {
        const pending = await this.prisma.order.count({
          where: { sessionId: session.id, status: 'pendiente' },
        });
        if (pending >= 3) {
          throw new BadRequestException(
            'Tu mesa aún no fue confirmada por el mesero. Espera a que te atienda.',
          );
        }
      }
    } else {
      // Mesa sin abrir: se abre "sin confirmar" y todo queda pendiente
      session = await this.prisma.tableSession.create({
        data: { tableId: table.id, confirmed: false },
      });
    }

    const settings = await this.prisma.siteSetting.findFirst();
    const hasNotes = !!dto.note?.trim() || lines.some((l) => !!l.note);
    const needsWaiter =
      !session.confirmed || settings?.orderApproval === 'all' || hasNotes;

    const order = await this.prisma.order.create({
      data: {
        channel: 'mesa',
        status: needsWaiter ? 'pendiente' : 'recibido',
        acceptedAt: needsWaiter ? null : new Date(),
        note: dto.note?.trim() || null,
        sessionId: session.id,
        userId,
        items: { create: lines },
      },
      include: orderInclude,
    });

    if (session.status === 'billing') {
      // pidió algo más después de pedir la cuenta: la cuenta se rehace
      await this.prisma.tableSession.update({
        where: { id: session.id },
        data: { status: 'open', billRequestedAt: null },
      });
      await this.prisma.billSplit.deleteMany({
        where: { sessionId: session.id, status: 'pendiente' },
      });
    }
    return order;
  }

  /** Valida productos (activos y disponibles) y copia nombre/precio. */
  private async buildLines(items: OrderLineInput[]) {
    if (!items?.length) throw new BadRequestException('El pedido está vacío');
    const ids = [...new Set(items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    return items.map((i) => {
      const p = byId.get(i.productId);
      if (!p || !p.isActive) {
        throw new BadRequestException('Un producto del pedido ya no está en el menú');
      }
      if (!p.isAvailable) {
        throw new BadRequestException(`"${p.name}" se agotó. Quítalo del pedido.`);
      }
      return {
        productId: p.id,
        name: p.name,
        unitPrice: p.price,
        qty: Math.max(1, Math.min(20, Math.floor(i.qty))),
        note: i.note?.trim() || null,
        diner: i.diner?.trim() || null,
        station: p.station,
      };
    });
  }

  async callWaiter(token: string) {
    const table = await this.tableByToken(token);
    const session = await this.openSession(table.id);
    if (!session) {
      // Sin sesión aún: se crea sin confirmar para que el mesero vea el llamado
      await this.prisma.tableSession.create({
        data: { tableId: table.id, confirmed: false, waiterCalledAt: new Date() },
      });
    } else {
      await this.prisma.tableSession.update({
        where: { id: session.id },
        data: { waiterCalledAt: new Date() },
      });
    }
    return { success: true };
  }

  async requestBill(token: string, tipPct?: number) {
    const table = await this.tableByToken(token);
    const session = await this.openSession(table.id);
    if (!session) throw new BadRequestException('Esta mesa no tiene pedidos');
    await this.prisma.tableSession.update({
      where: { id: session.id },
      data: {
        status: 'billing',
        billRequestedAt: new Date(),
        ...(tipPct !== undefined ? { tipPct } : {}),
      },
    });
    return this.sessionDetail(session.id);
  }

  async splitByToken(token: string, dto: SplitInput) {
    const table = await this.tableByToken(token);
    const session = await this.openSession(table.id);
    if (!session) throw new BadRequestException('Esta mesa no tiene pedidos');
    return this.split(session.id, dto);
  }

  /**
   * Divide la cuenta. Rehace las partes pendientes; si ya hay partes pagadas
   * no se puede volver a dividir (se cobra lo que falta como una parte).
   */
  async split(sessionId: number, dto: SplitInput) {
    const detail = await this.sessionDetail(sessionId);
    if (detail.session.status === 'closed') {
      throw new BadRequestException('Esta cuenta ya está cerrada');
    }
    if (detail.splits.some((s) => s.status === 'pagada')) {
      throw new ConflictException(
        'Ya hay partes pagadas; pide al mesero que cobre lo que falta',
      );
    }
    const pending = detail.orders.filter((o) => o.status === 'pendiente');
    if (pending.length) {
      throw new BadRequestException(
        'Hay pedidos esperando confirmación del mesero; espera un momento',
      );
    }

    const tipPct = dto.tipPct ?? detail.session.tipPct;
    const items = detail.orders
      .filter((o) => BILLABLE.includes(o.status))
      .flatMap((o) => o.items);
    const subtotal = items.reduce((a, i) => a + i.unitPrice * i.qty, 0);
    if (subtotal <= 0) throw new BadRequestException('No hay nada que cobrar');
    const service = detail.totals.service;
    const tip = Math.round((subtotal * tipPct) / 100);

    type Part = { label: string; items: { name: string; qty: number; amount: number }[]; subtotal: number };
    let parts: Part[] = [];
    const line = (i: (typeof items)[number]) => ({
      name: i.name,
      qty: i.qty,
      amount: i.unitPrice * i.qty,
    });

    if (dto.mode === 'unica') {
      parts = [{ label: 'Mesa completa', items: items.map(line), subtotal }];
    } else if (dto.mode === 'persona') {
      const groups = new Map<string, Part>();
      for (const i of items) {
        const label = i.diner || 'Mesa';
        const g = groups.get(label) ?? { label, items: [], subtotal: 0 };
        g.items.push(line(i));
        g.subtotal += i.unitPrice * i.qty;
        groups.set(label, g);
      }
      parts = [...groups.values()];
    } else if (dto.mode === 'iguales') {
      const n = Math.max(2, Math.min(20, dto.parts ?? 2));
      const amounts = distribute(subtotal, Array(n).fill(1));
      parts = amounts.map((a, idx) => ({
        label: `Parte ${idx + 1}`,
        items: [{ name: `1/${n} de la cuenta`, qty: 1, amount: a }],
        subtotal: a,
      }));
    } else if (dto.mode === 'montos') {
      const list = (dto.amounts ?? []).filter((a) => a.amount > 0);
      const sum = list.reduce((a, b) => a + b.amount, 0);
      if (list.length < 1 || sum !== subtotal) {
        throw new BadRequestException(
          `Los montos deben sumar RD$${subtotal} (ahora suman RD$${sum})`,
        );
      }
      parts = list.map((a, idx) => ({
        label: a.label?.trim() || `Parte ${idx + 1}`,
        items: [{ name: 'Monto acordado', qty: 1, amount: a.amount }],
        subtotal: a.amount,
      }));
    } else {
      throw new BadRequestException('Modo de división no válido');
    }

    const weights = parts.map((p) => p.subtotal);
    const services = distribute(service, weights);
    const tips = distribute(tip, weights);

    await this.prisma.$transaction([
      this.prisma.billSplit.deleteMany({ where: { sessionId } }),
      this.prisma.tableSession.update({
        where: { id: sessionId },
        data: { tipPct, status: 'billing', billRequestedAt: detail.session.billRequestedAt ?? new Date() },
      }),
      ...parts.map((p, idx) =>
        this.prisma.billSplit.create({
          data: {
            sessionId,
            label: p.label.slice(0, 40),
            itemsJson: JSON.stringify(p.items),
            subtotal: p.subtotal,
            service: services[idx],
            tip: tips[idx],
            total: p.subtotal + services[idx] + tips[idx],
            shareToken: newToken(),
          },
        }),
      ),
    ]);
    return this.sessionDetail(sessionId);
  }

  /** Enlace compartido por WhatsApp: una parte de la cuenta (o su recibo). */
  async splitByShareToken(token: string) {
    const split = await this.prisma.billSplit.findUnique({
      where: { shareToken: token },
      include: {
        session: {
          select: {
            id: true,
            status: true,
            openedAt: true,
            table: { select: { number: true, label: true } },
          },
        },
      },
    });
    if (!split) throw new NotFoundException('Este enlace de cuenta no existe');
    const settings = await this.prisma.siteSetting.findFirst();
    return {
      ...split,
      items: JSON.parse(split.itemsJson),
      itemsJson: undefined,
      business: {
        name: settings?.businessName ?? 'Saboria',
        address: settings?.address,
        phone: settings?.phone,
        logoUrl: settings?.logoUrl,
      },
    };
  }

  // ============================================================ personal

  /** Todo lo que necesita la pantalla del mesero en una sola consulta. */
  async staffFloor(userId: number, role: string) {
    const tables = await this.prisma.diningTable.findMany({
      where: { isActive: true },
      orderBy: [{ number: 'asc' }],
      include: {
        waiter: { select: { id: true, fullName: true } },
        sessions: {
          where: { status: { not: 'closed' } },
          include: { orders: { include: { items: true } } },
        },
      },
    });

    const floor = tables.map((t) => {
      const s = t.sessions[0];
      const orders = s?.orders ?? [];
      const count = (st: string) => orders.filter((o) => o.status === st).length;
      return {
        id: t.id,
        number: t.number,
        label: t.label,
        seats: t.seats,
        shape: t.shape,
        zone: t.zone,
        posX: t.posX,
        posY: t.posY,
        waiter: t.waiter,
        mine: t.waiterId === userId,
        session: s
          ? {
              id: s.id,
              status: s.status,
              confirmed: s.confirmed,
              guests: s.guests,
              openedAt: s.openedAt,
              waiterCalledAt: s.waiterCalledAt,
              billRequestedAt: s.billRequestedAt,
              pending: count('pendiente'),
              inKitchen: count('recibido') + count('preparando'),
              ready: count('listo'),
              total: this.subtotalOf(orders),
            }
          : null,
      };
    });

    const [pending, ready] = await Promise.all([
      this.prisma.order.findMany({
        where: { status: 'pendiente' },
        include: orderInclude,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.order.findMany({
        where: { status: 'listo' },
        include: orderInclude,
        orderBy: { readyAt: 'asc' },
      }),
    ]);
    return { role, tables: floor, pending, ready };
  }

  async openTable(tableId: number, guests?: number) {
    await this.ensureTable(tableId);
    const session = await this.openSession(tableId);
    if (session) {
      return this.prisma.tableSession.update({
        where: { id: session.id },
        data: { confirmed: true, ...(guests ? { guests } : {}) },
      });
    }
    return this.prisma.tableSession.create({
      data: { tableId, confirmed: true, guests: guests ?? null },
    });
  }

  async attendCall(sessionId: number) {
    await this.ensureSession(sessionId);
    return this.prisma.tableSession.update({
      where: { id: sessionId },
      data: { waiterCalledAt: null },
    });
  }

  /** Cierra la mesa. Sin `force` exige que la cuenta esté pagada. */
  async closeSession(sessionId: number, force = false) {
    const detail = await this.sessionDetail(sessionId);
    if (detail.session.status === 'closed') return { success: true };
    const unpaid = detail.totals.total - detail.totals.paid;
    if (!force && detail.totals.subtotal > 0 && unpaid > 0) {
      throw new ConflictException(
        `Falta cobrar RD$${unpaid}. Cobra la cuenta o ciérrala forzando.`,
      );
    }
    await this.prisma.$transaction([
      this.prisma.order.updateMany({
        where: { sessionId, status: 'pendiente' },
        data: { status: 'cancelado', cancelReason: 'Mesa cerrada' },
      }),
      // lo que estaba listo ya se sirvió: no debe quedar en la bandeja del mesero
      this.prisma.order.updateMany({
        where: { sessionId, status: 'listo' },
        data: { status: 'entregado', deliveredAt: new Date() },
      }),
      this.prisma.tableSession.update({
        where: { id: sessionId },
        data: { status: 'closed', closedAt: new Date(), waiterCalledAt: null },
      }),
    ]);
    if (unpaid <= 0 || detail.totals.subtotal === 0) {
      await this.loyalty.awardForOrders(detail.orders.map((o) => o.id));
    }
    return { success: true };
  }

  async acceptOrder(orderId: number, edits?: { id: number; note?: string | null }[]) {
    const order = await this.ensureOrder(orderId);
    if (order.status !== 'pendiente') {
      throw new BadRequestException('Este pedido ya fue atendido');
    }
    if (edits?.length) {
      await this.prisma.$transaction(
        edits
          .filter((e) => order.items.some((i) => i.id === e.id))
          .map((e) =>
            this.prisma.orderItem.update({
              where: { id: e.id },
              data: { note: e.note?.trim() || null },
            }),
          ),
      );
    }
    // aceptar un pedido de una mesa no confirmada la confirma
    if (order.sessionId) {
      await this.prisma.tableSession.update({
        where: { id: order.sessionId },
        data: { confirmed: true },
      });
    }
    return this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'recibido', acceptedAt: new Date() },
      include: orderInclude,
    });
  }

  async cancelOrder(orderId: number, reason?: string) {
    const order = await this.ensureOrder(orderId);
    if (['entregado', 'cancelado'].includes(order.status)) {
      throw new BadRequestException('Este pedido ya no se puede cancelar');
    }
    return this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'cancelado', cancelReason: reason?.trim() || null },
      include: orderInclude,
    });
  }

  async advanceOrder(orderId: number, status: OrderStatus, role: string) {
    const order = await this.ensureOrder(orderId);
    if (!NEXT_STATUS[order.status]?.includes(status)) {
      throw new BadRequestException(
        `No se puede pasar de "${order.status}" a "${status}"`,
      );
    }
    if (status === 'recibido') return this.acceptOrder(orderId);
    // cocina prepara; mesero/caja entregan (admin todo)
    if (role === 'cocina' && status === 'entregado') {
      throw new ForbiddenException('La entrega la marca el mesero');
    }
    const now = new Date();
    return this.prisma.order.update({
      where: { id: orderId },
      data: {
        status,
        ...(status === 'listo' ? { readyAt: now } : {}),
        ...(status === 'entregado' ? { deliveredAt: now } : {}),
      },
      include: orderInclude,
    });
  }

  /** Pantalla de cocina/barra: pedidos activos con solo los ítems de su estación. */
  async kitchen(station: string) {
    const orders = await this.prisma.order.findMany({
      where: {
        OR: [
          { status: { in: ['recibido', 'preparando'] } },
          // los listos se quedan visibles un rato por si hay que rehacer algo
          { status: 'listo', readyAt: { gte: new Date(Date.now() - 15 * 60 * 1000) } },
        ],
      },
      include: orderInclude,
      orderBy: { acceptedAt: 'asc' },
    });
    if (station === 'todas') return orders;
    return orders
      .map((o) => ({ ...o, items: o.items.filter((i) => i.station === station) }))
      .filter((o) => o.items.length > 0);
  }

  // --------------------------------------------------------- cobro

  async payWhole(sessionId: number, method: string) {
    const detail = await this.sessionDetail(sessionId);
    if (!detail.splits.length) {
      await this.split(sessionId, { mode: 'unica' });
    }
    await this.prisma.billSplit.updateMany({
      where: { sessionId, status: 'pendiente' },
      data: { status: 'pagada', payMethod: method, paidAt: new Date() },
    });
    // los pedidos aún pendientes no se cobraron: closeSession los cancela
    await this.closeSession(sessionId, true);
    return this.sessionDetail(sessionId);
  }

  async paySplit(splitId: number, method: string) {
    const split = await this.prisma.billSplit.findUnique({ where: { id: splitId } });
    if (!split) throw new NotFoundException('Parte de la cuenta no encontrada');
    if (split.status === 'pagada') throw new BadRequestException('Esta parte ya está pagada');
    await this.prisma.billSplit.update({
      where: { id: splitId },
      data: { status: 'pagada', payMethod: method, paidAt: new Date() },
    });
    const left = await this.prisma.billSplit.count({
      where: { sessionId: split.sessionId, status: 'pendiente' },
    });
    if (left === 0) await this.closeSession(split.sessionId, true);
    return this.sessionDetail(split.sessionId);
  }

  // ------------------------------------------------------- mostrador

  async counterOrder(dto: { items: OrderLineInput[]; customerName?: string; note?: string }) {
    const lines = await this.buildLines(dto.items);
    const today = startOfToday();
    const last = await this.prisma.order.findFirst({
      where: { channel: 'mostrador', createdAt: { gte: today } },
      orderBy: { pickupNumber: 'desc' },
      select: { pickupNumber: true },
    });
    return this.prisma.order.create({
      data: {
        channel: 'mostrador',
        status: 'recibido',
        acceptedAt: new Date(),
        pickupNumber: (last?.pickupNumber ?? 0) + 1,
        customerName: dto.customerName?.trim() || null,
        note: dto.note?.trim() || null,
        items: { create: lines },
      },
      include: orderInclude,
    });
  }

  counterToday() {
    return this.prisma.order.findMany({
      where: { channel: 'mostrador', createdAt: { gte: startOfToday() } },
      include: orderInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async payCounter(orderId: number, method: string) {
    const order = await this.ensureOrder(orderId);
    if (order.channel !== 'mostrador') throw new BadRequestException('No es un pedido de mostrador');
    return this.prisma.order.update({
      where: { id: orderId },
      data: { paidAt: new Date(), payMethod: method },
      include: orderInclude,
    });
  }

  /** Pantalla pública: números de mostrador en preparación y listos. */
  async pickupBoard() {
    const orders = await this.prisma.order.findMany({
      where: {
        channel: 'mostrador',
        createdAt: { gte: startOfToday() },
        OR: [
          { status: { in: ['recibido', 'preparando'] } },
          { status: 'listo' },
        ],
      },
      select: { pickupNumber: true, status: true, readyAt: true },
      orderBy: { pickupNumber: 'asc' },
    });
    return {
      preparing: orders.filter((o) => o.status !== 'listo').map((o) => o.pickupNumber),
      ready: orders.filter((o) => o.status === 'listo').map((o) => o.pickupNumber),
    };
  }

  // ------------------------------------------------------------- utils

  private async ensureTable(id: number) {
    const t = await this.prisma.diningTable.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Mesa no encontrada');
    return t;
  }

  private async ensureSession(id: number) {
    const s = await this.prisma.tableSession.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Mesa no encontrada');
    return s;
  }

  private async ensureOrder(id: number) {
    const o = await this.prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!o) throw new NotFoundException('Pedido no encontrado');
    return o;
  }
}
