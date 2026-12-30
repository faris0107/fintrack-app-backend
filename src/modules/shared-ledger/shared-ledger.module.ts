import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateSharedLedgerDto {
  @ApiProperty({ example: 'partner@example.com' })
  @IsEmail()
  sharedWithEmail!: string;

  @ApiProperty({ example: 'Household Groceries' })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 12000 })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  monthlyLimit?: number;

  @ApiPropertyOptional({ example: 'READ_ONLY' })
  @IsOptional()
  @IsString()
  permission?: string;
}

@Injectable()
export class SharedLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, email: string) {
    return this.prisma.sharedLedger.findMany({
      where: {
        status: { not: 'REVOKED' },
        OR: [{ ownerUserId: userId }, { sharedWithEmail: email.toLowerCase() }],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(userId: string, dto: CreateSharedLedgerDto) {
    return this.prisma.sharedLedger.create({
      data: {
        ownerUserId: userId,
        sharedWithEmail: dto.sharedWithEmail.trim().toLowerCase(),
        title: dto.title.trim(),
        categoryId: dto.categoryId ?? null,
        monthlyLimit: dto.monthlyLimit ?? null,
        permission: dto.permission ?? 'READ_ONLY',
        status: 'PENDING',
      },
    });
  }

  async accept(email: string, id: string) {
    const ledger = await this.prisma.sharedLedger.findFirst({
      where: { id, sharedWithEmail: email.toLowerCase() },
    });
    if (!ledger) throw new NotFoundException('Shared ledger invite not found');
    return this.prisma.sharedLedger.update({ where: { id }, data: { status: 'ACCEPTED' } });
  }

  async revoke(userId: string, id: string) {
    const ledger = await this.prisma.sharedLedger.findFirst({ where: { id, ownerUserId: userId } });
    if (!ledger) throw new NotFoundException('Shared ledger not found');
    return this.prisma.sharedLedger.update({ where: { id }, data: { status: 'REVOKED' } });
  }
}

@ApiTags('Family Shared Ledger')
@ApiBearerAuth()
@Controller('shared-ledger')
export class SharedLedgerController {
  constructor(private readonly sharedLedgerService: SharedLedgerService) {}

  @Get()
  @ApiOperation({ summary: 'List owned and invited shared ledgers' })
  list(@CurrentUser('userId') userId: string, @CurrentUser('email') email: string) {
    return this.sharedLedgerService.list(userId, email);
  }

  @Post()
  @ApiOperation({ summary: 'Invite a family member to a shared category/budget ledger' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateSharedLedgerDto) {
    return this.sharedLedgerService.create(userId, dto);
  }

  @Post(':id/accept')
  @ApiOperation({ summary: 'Accept a shared ledger invitation' })
  accept(@CurrentUser('email') email: string, @Param('id') id: string) {
    return this.sharedLedgerService.accept(email, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Revoke a shared ledger' })
  revoke(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.sharedLedgerService.revoke(userId, id);
  }
}

@Module({
  controllers: [SharedLedgerController],
  providers: [SharedLedgerService],
})
export class SharedLedgerModule {}
