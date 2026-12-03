import {
  IsBoolean,
  IsHexColor,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Max,
  Min,
} from 'class-validator';

export class UpdateSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  footerDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  scheduleWeek?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  scheduleSaturday?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  scheduleSunday?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  menuBadge?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  menuTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  menuText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  catalogBadge?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  catalogTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  catalogText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  ctaTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  ctaText?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  heroLimit?: number;

  // ---- marca blanca
  @IsOptional()
  @IsString()
  @MaxLength(80)
  businessName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  logoUrl?: string | null;

  @IsOptional()
  @IsHexColor()
  brandColor?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{0,15}$/, { message: 'WhatsApp: solo dígitos con código de país (ej. 18095551234)' })
  whatsapp?: string | null;

  // ---- operación
  @IsOptional()
  @IsIn(['special', 'all'])
  orderApproval?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,2}(,\d{1,2}){0,5}$/, { message: 'Propinas: porcentajes separados por coma (ej. 0,10,15)' })
  tipOptions?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  serviceChargePct?: number;

  // ---- tamaño del local (metros)
  @IsOptional()
  @IsNumber()
  @Min(7)
  @Max(25)
  floorInteriorW?: number;

  @IsOptional()
  @IsNumber()
  @Min(3)
  @Max(15)
  floorTerraceW?: number;

  @IsOptional()
  @IsNumber()
  @Min(6)
  @Max(20)
  floorDepth?: number;

  // ---- fidelidad
  @IsOptional()
  @IsBoolean()
  loyaltyEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  loyaltyGoal?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  loyaltyReward?: string;
}
