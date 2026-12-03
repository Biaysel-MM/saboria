import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  FloorAdminController,
  MyLoyaltyController,
  PublicFloorController,
  StaffController,
} from './floor.controller';
import { FloorService } from './floor.service';
import { LoyaltyService } from './loyalty.service';
import { MetricsService } from './metrics.service';

/** Flujo del local: mesas + QR, pedidos, cocina, cuenta, mostrador, fidelidad. */
@Module({
  imports: [PrismaModule],
  controllers: [
    PublicFloorController,
    MyLoyaltyController,
    StaffController,
    FloorAdminController,
  ],
  providers: [FloorService, LoyaltyService, MetricsService],
})
export class FloorModule {}
