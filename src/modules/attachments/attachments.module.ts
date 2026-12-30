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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateAttachmentDto {
  @ApiProperty({ example: 'EXPENSE' })
  @IsString()
  entityType!: string;

  @ApiProperty()
  @IsString()
  entityId!: string;

  @ApiProperty({ example: 'receipt_lunch.jpg' })
  @IsString()
  @MaxLength(255)
  fileName!: string;

  @ApiProperty({ example: 'image/jpeg' })
  @IsString()
  mimeType!: string;

  @ApiProperty({ example: 102400 })
  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @ApiProperty({ example: 'attachments/u1/receipt_lunch.jpg' })
  @IsString()
  storagePath!: string;

  @ApiPropertyOptional({ description: 'Optional raw OCR text to parse amount & merchant' })
  @IsOptional()
  @IsString()
  rawOcrText?: string;
}

export function parseReceiptOcrText(rawText: string) {
  const amountMatch = rawText.match(/(?:total|amount|rs\.?|₹)\s*[:\-]?\s*([0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)/i);
  const dateMatch = rawText.match(/(\d{2}[\/\-]\d{2}[\/\-]\d{2,4}|\d{4}-\d{2}-\d{2})/);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return {
    detectedAmount: amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : null,
    detectedDate: dateMatch ? dateMatch[1] : null,
    detectedMerchant: lines[0] ?? null,
  };
}

@Injectable()
export class AttachmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, entityType?: string, entityId?: string) {
    return this.prisma.attachment.findMany({
      where: {
        userId,
        ...(entityType ? { entityType } : {}),
        ...(entityId ? { entityId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(userId: string, dto: CreateAttachmentDto) {
    const ocrExtractedJson = dto.rawOcrText ? parseReceiptOcrText(dto.rawOcrText) : undefined;
    return this.prisma.attachment.create({
      data: {
        userId,
        entityType: dto.entityType,
        entityId: dto.entityId,
        fileName: dto.fileName,
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        storagePath: dto.storagePath,
        ocrExtractedJson,
      },
    });
  }

  async remove(userId: string, id: string) {
    const existing = await this.prisma.attachment.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException('Attachment not found');
    await this.prisma.attachment.delete({ where: { id } });
    return { success: true };
  }
}

@ApiTags('Receipt & Invoice Attachments')
@ApiBearerAuth()
@Controller('attachments')
export class AttachmentsController {
  constructor(private readonly attachmentsService: AttachmentsService) {}

  @Get()
  @ApiOperation({ summary: 'List attachments for a financial record' })
  list(
    @CurrentUser('userId') userId: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.attachmentsService.list(userId, entityType, entityId);
  }

  @Post()
  @ApiOperation({ summary: 'Attach receipt/invoice and optionally parse OCR text' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateAttachmentDto) {
    return this.attachmentsService.create(userId, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete attachment' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.attachmentsService.remove(userId, id);
  }
}

@Module({
  controllers: [AttachmentsController],
  providers: [AttachmentsService],
})
export class AttachmentsModule {}
