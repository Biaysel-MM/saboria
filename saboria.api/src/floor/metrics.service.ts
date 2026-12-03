import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Panel del dueño: ventas, lo más pedido, tiempos y reseñas. */
@Injectable()
export class MetricsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(days: number) {
    const span = Math.max(1, Math.min(90, days));
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (span - 1));

    const [splits, counter, orders, reviews, products] = await Promise.all([
      this.prisma.billSplit.findMany({
        where: { status: 'pagada', paidAt: { gte: from } },
        select: { total: true, tip: true, paidAt: true, payMethod: true },
      }),
      this.prisma.order.findMany({
        where: { channel: 'mostrador', paidAt: { gte: from } },
        select: { paidAt: true, payMethod: true, items: { select: { unitPrice: true, qty: true } } },
      }),
      this.prisma.order.findMany({
        where: { createdAt: { gte: from }, status: { not: 'cancelado' } },
        select: {
          id: true,
          channel: true,
          createdAt: true,
          acceptedAt: true,
          readyAt: true,
          items: { select: { productId: true, name: true, qty: true, unitPrice: true } },
        },
      }),
      this.prisma.review.findMany({
        where: { createdAt: { gte: from }, parentId: null, isHidden: false },
        select: {
          rating: true,
          replies: { select: { user: { select: { role: true } } } },
        },
      }),
      this.prisma.product.findMany({
        select: { id: true, name: true, isAvailable: true, isActive: true },
      }),
    ]);

    // ---- ventas por día
    const dayKey = (d: Date) => d.toISOString().slice(0, 10);
    const series = new Map<string, number>();
    for (let i = 0; i < span; i++) {
      const d = new Date(from);
      d.setDate(from.getDate() + i);
      series.set(dayKey(d), 0);
    }
    const methods: Record<string, number> = {};
    let sales = 0;
    let tips = 0;
    for (const s of splits) {
      sales += s.total;
      tips += s.tip;
      const k = dayKey(s.paidAt!);
      series.set(k, (series.get(k) ?? 0) + s.total);
      methods[s.payMethod ?? 'otro'] = (methods[s.payMethod ?? 'otro'] ?? 0) + s.total;
    }
    for (const o of counter) {
      const t = o.items.reduce((a, i) => a + i.unitPrice * i.qty, 0);
      sales += t;
      const k = dayKey(o.paidAt!);
      series.set(k, (series.get(k) ?? 0) + t);
      methods[o.payMethod ?? 'otro'] = (methods[o.payMethod ?? 'otro'] ?? 0) + t;
    }
    const paidTickets = splits.length + counter.length;

    // ---- productos más pedidos
    const top = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const i of orders.flatMap((o) => o.items)) {
      const k = String(i.productId ?? i.name);
      const row = top.get(k) ?? { name: i.name, qty: 0, revenue: 0 };
      row.qty += i.qty;
      row.revenue += i.qty * i.unitPrice;
      top.set(k, row);
    }

    // ---- tiempos de cocina (aceptado → listo)
    const prep = orders
      .filter((o) => o.acceptedAt && o.readyAt)
      .map((o) => (o.readyAt!.getTime() - o.acceptedAt!.getTime()) / 60000);
    const avgPrep = prep.length ? prep.reduce((a, b) => a + b, 0) / prep.length : null;

    // ---- horas con más pedidos
    const hours = Array(24).fill(0) as number[];
    for (const o of orders) hours[o.createdAt.getHours()] += 1;

    // ---- reseñas
    const rated = reviews.filter((r) => r.rating != null);
    const avgRating = rated.length
      ? rated.reduce((a, r) => a + (r.rating ?? 0), 0) / rated.length
      : null;
    const unanswered = reviews.filter(
      (r) => !r.replies.some((x) => x.user.role !== 'cliente'),
    ).length;

    return {
      days: span,
      sales,
      tips,
      tickets: paidTickets,
      avgTicket: paidTickets ? Math.round(sales / paidTickets) : 0,
      orders: orders.length,
      tableOrders: orders.filter((o) => o.channel === 'mesa').length,
      counterOrders: orders.filter((o) => o.channel === 'mostrador').length,
      avgPrepMinutes: avgPrep == null ? null : Math.round(avgPrep * 10) / 10,
      salesByDay: [...series.entries()].map(([date, total]) => ({ date, total })),
      salesByMethod: methods,
      ordersByHour: hours,
      topProducts: [...top.values()].sort((a, b) => b.qty - a.qty).slice(0, 8),
      reviews: { count: reviews.length, avgRating, unanswered },
      soldOut: products.filter((p) => p.isActive && !p.isAvailable).map((p) => p.name),
    };
  }
}
