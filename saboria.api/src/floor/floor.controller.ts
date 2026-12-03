import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AdminGuard } from '../auth/admin.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { RequestUser } from '../auth/jwt.strategy';
import { Roles, StaffGuard } from '../auth/roles.guard';
import { imageUploadOptions } from '../catalog/catalog.controller';
import { PrismaService } from '../prisma/prisma.service';
import { FloorService } from './floor.service';
import { LoyaltyService } from './loyalty.service';
import { MetricsService } from './metrics.service';
import { ORDER_STATUSES, PAY_METHODS } from './floor.util';
import type { OrderStatus } from './floor.util';

// ------------------------------------------------------------------- DTOs
// (declarados antes de los controladores: emitDecoratorMetadata los
//  referencia al evaluar el módulo)

class OrderLineDto {
  @IsInt()
  @Min(1)
  productId!: number;

  @IsInt()
  @Min(1)
  @Max(20)
  qty!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  diner?: string;
}

class PlaceOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  items!: OrderLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

class CounterOrderDto extends PlaceOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  customerName?: string;
}

class TipDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  tipPct?: number;
}

class AmountDto {
  @IsString()
  @MaxLength(40)
  label!: string;

  @IsInt()
  @Min(0)
  amount!: number;
}

class SplitDto {
  @IsIn(['unica', 'persona', 'iguales', 'montos'])
  mode!: 'unica' | 'persona' | 'iguales' | 'montos';

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(20)
  parts?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AmountDto)
  amounts?: AmountDto[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  tipPct?: number;
}

class TableDto {
  @IsInt()
  @Min(1)
  @Max(999)
  number!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  label?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  seats?: number;

  @IsOptional()
  @IsIn(['round', 'square', 'rect'])
  shape?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  zone?: string;

  @IsOptional()
  @IsInt()
  waiterId?: number | null;
}

class UpdateTableDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  number?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  label?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  seats?: number;

  @IsOptional()
  @IsIn(['round', 'square', 'rect'])
  shape?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  zone?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  waiterId?: number | null;
}

class LayoutItemDto {
  @IsInt()
  id!: number;

  @IsNumber()
  posX!: number;

  @IsNumber()
  posY!: number;
}

class LayoutDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LayoutItemDto)
  items!: LayoutItemDto[];
}

class OpenTableDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(40)
  guests?: number;
}

class CloseDto {
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

class ItemEditDto {
  @IsInt()
  id!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string | null;
}

class AcceptDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemEditDto)
  items?: ItemEditDto[];
}

class CancelDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

class StatusDto {
  @IsIn(ORDER_STATUSES as unknown as string[])
  status!: OrderStatus;
}

class PayDto {
  @IsIn(PAY_METHODS as unknown as string[])
  method!: string;
}

class AvailabilityDto {
  @IsBoolean()
  isAvailable!: boolean;
}

class ShowcaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  note?: string | null;
}

class RedeemDto {
  @IsString()
  @MaxLength(20)
  code!: string;
}

class CouponDto {
  @IsInt()
  userId!: number;

  @IsString()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

class CouponStatusDto {
  @IsIn(['activo', 'usado', 'vencido'])
  status!: 'activo' | 'usado' | 'vencido';
}

// ============================================================== público

/** El cliente en su mesa (QR) y enlaces compartidos. Sin login. */
@Controller('api')
export class PublicFloorController {
  constructor(private readonly floor: FloorService) {}

  @Get('mesa/:token')
  table(@Param('token') token: string) {
    return this.floor.tableView(token);
  }

  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  @Post('mesa/:token/orders')
  order(
    @Param('token') token: string,
    @Body() dto: PlaceOrderDto,
    @CurrentUser() user: RequestUser | null,
  ) {
    return this.floor.placeTableOrder(token, dto, user?.userId ?? null);
  }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('mesa/:token/call')
  call(@Param('token') token: string) {
    return this.floor.callWaiter(token);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mesa/:token/bill')
  bill(@Param('token') token: string, @Body() dto: TipDto) {
    return this.floor.requestBill(token, dto.tipPct);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('mesa/:token/split')
  split(@Param('token') token: string, @Body() dto: SplitDto) {
    return this.floor.splitByToken(token, dto);
  }

  @Get('cuenta/:token')
  shared(@Param('token') token: string) {
    return this.floor.splitByShareToken(token);
  }

  @Get('plano')
  plan() {
    return this.floor.publicPlan();
  }

  @Get('pantalla')
  board() {
    return this.floor.pickupBoard();
  }
}

/** Beneficios del cliente con sesión. */
@UseGuards(JwtAuthGuard)
@Controller('api/me')
export class MyLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get('beneficios')
  mine(@CurrentUser() user: RequestUser) {
    return this.loyalty.forUser(user.userId);
  }
}

// ============================================================ personal

@UseGuards(StaffGuard)
@Controller('api/staff')
export class StaffController {
  constructor(
    private readonly floor: FloorService,
    private readonly loyalty: LoyaltyService,
    private readonly prisma: PrismaService,
  ) {}

  // ---- salón (mesero)
  @Get('floor')
  floorView(@CurrentUser() user: RequestUser) {
    return this.floor.staffFloor(user.userId, user.role);
  }

  @Roles('mesero', 'caja')
  @Post('tables/:id/open')
  open(@Param('id', ParseIntPipe) id: number, @Body() dto: OpenTableDto) {
    return this.floor.openTable(id, dto.guests);
  }

  @Get('sessions/:id')
  session(@Param('id', ParseIntPipe) id: number) {
    return this.floor.sessionDetail(id);
  }

  @Roles('mesero', 'caja')
  @Post('sessions/:id/attend')
  attend(@Param('id', ParseIntPipe) id: number) {
    return this.floor.attendCall(id);
  }

  @Roles('mesero', 'caja')
  @Post('sessions/:id/close')
  close(@Param('id', ParseIntPipe) id: number, @Body() dto: CloseDto) {
    return this.floor.closeSession(id, dto.force ?? false);
  }

  @Roles('mesero', 'caja')
  @Post('sessions/:id/split')
  split(@Param('id', ParseIntPipe) id: number, @Body() dto: SplitDto) {
    return this.floor.split(id, dto);
  }

  @Roles('mesero', 'caja')
  @Post('sessions/:id/pay')
  payWhole(@Param('id', ParseIntPipe) id: number, @Body() dto: PayDto) {
    return this.floor.payWhole(id, dto.method);
  }

  @Roles('mesero', 'caja')
  @Post('splits/:id/pay')
  paySplit(@Param('id', ParseIntPipe) id: number, @Body() dto: PayDto) {
    return this.floor.paySplit(id, dto.method);
  }

  // ---- pedidos
  @Roles('mesero', 'caja')
  @Post('orders/:id/accept')
  accept(@Param('id', ParseIntPipe) id: number, @Body() dto: AcceptDto) {
    return this.floor.acceptOrder(id, dto.items);
  }

  @Post('orders/:id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number, @Body() dto: CancelDto) {
    return this.floor.cancelOrder(id, dto.reason);
  }

  @Post('orders/:id/status')
  status(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: StatusDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.floor.advanceOrder(id, dto.status, user.role);
  }

  // ---- cocina / barra
  @Get('kitchen')
  kitchen(@Query('station') station?: string) {
    const s = ['cocina', 'barra', 'todas'].includes(station ?? '')
      ? station!
      : 'todas';
    return this.floor.kitchen(s);
  }

  // ---- disponibilidad del menú ("Agotado")
  @Get('products')
  products() {
    return this.prisma.product.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        price: true,
        emoji: true,
        imageUrl: true,
        station: true,
        isAvailable: true,
        category: { select: { name: true } },
      },
    });
  }

  @Put('products/:id/availability')
  async availability(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AvailabilityDto,
  ) {
    const found = await this.prisma.product.findUnique({ where: { id } });
    if (!found) throw new BadRequestException('Producto no encontrado');
    return this.prisma.product.update({
      where: { id },
      data: { isAvailable: dto.isAvailable },
      select: { id: true, name: true, isAvailable: true },
    });
  }

  /** "Abrir el día": todo vuelve a estar disponible. */
  @Post('products/reset-availability')
  async resetAvailability() {
    const r = await this.prisma.product.updateMany({
      where: { isAvailable: false },
      data: { isAvailable: true },
    });
    return { updated: r.count };
  }

  // ---- vitrina del día
  @Put('showcase')
  async showcase(@Body() dto: ShowcaseDto) {
    const current = await this.prisma.siteSetting.findFirst();
    if (!current) throw new BadRequestException('Falta el seed de textos');
    return this.prisma.siteSetting.update({
      where: { id: current.id },
      data: {
        showcaseImageUrl:
          dto.imageUrl === undefined ? undefined : dto.imageUrl || null,
        showcaseNote: dto.note === undefined ? undefined : dto.note || null,
        showcaseUpdatedAt: new Date(),
      },
      select: { showcaseImageUrl: true, showcaseNote: true, showcaseUpdatedAt: true },
    });
  }

  @Post('upload/image')
  @UseInterceptors(FileInterceptor('file', imageUploadOptions))
  upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo');
    return { url: `/uploads/${file.filename}` };
  }

  // ---- mostrador
  @Roles('caja', 'mesero')
  @Get('counter')
  counter() {
    return this.floor.counterToday();
  }

  @Roles('caja', 'mesero')
  @Post('counter/orders')
  counterOrder(@Body() dto: CounterOrderDto) {
    return this.floor.counterOrder(dto);
  }

  @Roles('caja', 'mesero')
  @Post('counter/orders/:id/pay')
  payCounter(@Param('id', ParseIntPipe) id: number, @Body() dto: PayDto) {
    return this.floor.payCounter(id, dto.method);
  }

  // ---- cupones en caja
  @Roles('caja', 'mesero')
  @Post('coupons/redeem')
  redeem(@Body() dto: RedeemDto) {
    return this.loyalty.redeem(dto.code);
  }
}

// =============================================================== admin

@UseGuards(AdminGuard)
@Controller('api/admin')
export class FloorAdminController {
  constructor(
    private readonly floor: FloorService,
    private readonly loyalty: LoyaltyService,
    private readonly metrics: MetricsService,
  ) {}

  @Get('tables')
  tables() {
    return this.floor.listTables();
  }

  @Post('tables')
  create(@Body() dto: TableDto) {
    return this.floor.createTable(dto);
  }

  @Put('tables/layout')
  layout(@Body() dto: LayoutDto) {
    return this.floor.saveLayout(dto.items);
  }

  @Put('tables/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateTableDto) {
    return this.floor.updateTable(id, dto);
  }

  @Delete('tables/:id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.floor.deleteTable(id);
  }

  @Post('tables/:id/regenerate-qr')
  regenerate(@Param('id', ParseIntPipe) id: number) {
    return this.floor.regenerateQr(id);
  }

  @Get('coupons')
  coupons() {
    return this.loyalty.listCoupons();
  }

  @Post('coupons')
  createCoupon(@Body() dto: CouponDto) {
    return this.loyalty.createCoupon(dto);
  }

  @Put('coupons/:id')
  couponStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CouponStatusDto,
  ) {
    return this.loyalty.setCouponStatus(id, dto.status);
  }

  @Get('metrics')
  summary(@Query('days') days?: string) {
    return this.metrics.summary(parseInt(days ?? '7', 10) || 7);
  }
}
