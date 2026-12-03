import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newCouponCode } from './floor.util';

/**
 * Fidelidad: 1 sello por pedido PAGADO de un cliente con cuenta. Al llegar a
 * la meta (SiteSetting.loyaltyGoal) se canjean esos sellos por un cupón.
 */
@Injectable()
export class LoyaltyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Otorga sellos por los pedidos dados (idempotente: orderId es único). */
  async awardForOrders(orderIds: number[]) {
    if (!orderIds.length) return;
    const settings = await this.prisma.siteSetting.findFirst();
    if (!settings?.loyaltyEnabled) return;

    const orders = await this.prisma.order.findMany({
      where: {
        id: { in: orderIds },
        userId: { not: null },
        status: { not: 'cancelado' },
        stamps: { none: {} },
      },
      select: { id: true, userId: true },
    });
    if (!orders.length) return;

    await this.prisma.loyaltyStamp.createMany({
      data: orders.map((o) => ({ userId: o.userId!, orderId: o.id })),
      skipDuplicates: true,
    });

    const users = [...new Set(orders.map((o) => o.userId!))];
    for (const userId of users) await this.checkGoal(userId, settings);
  }

  private async checkGoal(
    userId: number,
    settings: { loyaltyGoal: number; loyaltyReward: string },
  ) {
    const goal = Math.max(1, settings.loyaltyGoal);
    const open = await this.prisma.loyaltyStamp.findMany({
      where: { userId, redeemed: false },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    let pool = open;
    while (pool.length >= goal) {
      const batch = pool.slice(0, goal);
      pool = pool.slice(goal);
      await this.prisma.$transaction([
        this.prisma.loyaltyStamp.updateMany({
          where: { id: { in: batch.map((s) => s.id) } },
          data: { redeemed: true },
        }),
        this.prisma.coupon.create({
          data: {
            userId,
            code: newCouponCode(),
            title: settings.loyaltyReward,
            description: `Por completar ${goal} sellos. ¡Gracias por volver!`,
            source: 'sellos',
            expiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000),
          },
        }),
      ]);
    }
  }

  /** Lo que ve el cliente en /mis-beneficios. */
  async forUser(userId: number) {
    const [settings, stamps, coupons] = await Promise.all([
      this.prisma.siteSetting.findFirst(),
      this.prisma.loyaltyStamp.count({ where: { userId, redeemed: false } }),
      this.prisma.coupon.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const now = Date.now();
    return {
      enabled: settings?.loyaltyEnabled ?? false,
      goal: settings?.loyaltyGoal ?? 10,
      reward: settings?.loyaltyReward ?? '',
      stamps,
      coupons: coupons.map((c) => ({
        ...c,
        status:
          c.status === 'activo' && c.expiresAt && c.expiresAt.getTime() < now
            ? 'vencido'
            : c.status,
      })),
    };
  }

  // ------------------------------------------------------------- admin

  listCoupons() {
    return this.prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: { user: { select: { id: true, fullName: true, email: true } } },
    });
  }

  async createCoupon(dto: {
    userId: number;
    title: string;
    description?: string;
    expiresAt?: string;
  }) {
    const user = await this.prisma.user.findUnique({
      where: { id: dto.userId },
    });
    if (!user) throw new NotFoundException('El usuario no existe');
    return this.prisma.coupon.create({
      data: {
        userId: dto.userId,
        code: newCouponCode(),
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        source: 'manual',
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
    });
  }

  async setCouponStatus(id: number, status: 'activo' | 'usado' | 'vencido') {
    const c = await this.prisma.coupon.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Cupón no encontrado');
    return this.prisma.coupon.update({
      where: { id },
      data: { status, usedAt: status === 'usado' ? new Date() : null },
    });
  }

  /** Caja: canjear un cupón por su código. */
  async redeem(codeInput: string) {
    const code = codeInput.trim().toUpperCase();
    const c = await this.prisma.coupon.findUnique({
      where: { code },
      include: { user: { select: { fullName: true } } },
    });
    if (!c) throw new NotFoundException('Ese código no existe');
    if (c.status !== 'activo') {
      throw new BadRequestException(`Este cupón ya está ${c.status}`);
    }
    if (c.expiresAt && c.expiresAt.getTime() < Date.now()) {
      await this.prisma.coupon.update({
        where: { id: c.id },
        data: { status: 'vencido' },
      });
      throw new BadRequestException('Este cupón está vencido');
    }
    return this.prisma.coupon.update({
      where: { id: c.id },
      data: { status: 'usado', usedAt: new Date() },
      include: { user: { select: { fullName: true } } },
    });
  }
}
