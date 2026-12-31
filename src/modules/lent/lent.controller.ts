import { Body, Controller, Delete, Get, Headers, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  CreateLentCollectionDto,
  CreateLentRecordDto,
  UpdateLentRecordDto,
} from './dto/lent.dto';
import { LentService } from './lent.service';

@ApiTags('Lent Money (Money Given)')
@ApiBearerAuth()
@Controller('lent')
export class LentController {
  constructor(private readonly lentService: LentService) {}

  @Get()
  @ApiOperation({ summary: 'List all lent money records with collection history' })
  list(@CurrentUser('userId') userId: string) {
    return this.lentService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Record money lent to someone' })
  create(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateLentRecordDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.lentService.create(userId, dto, idempotencyKey);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a lent money record (kept in the audit history)' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.lentService.remove(userId, id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update lent record (requires changeReason; preserves history)' })
  update(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateLentRecordDto,
  ) {
    return this.lentService.update(userId, id, dto);
  }

  @Post(':id/collections')
  @ApiOperation({ summary: 'Record partial or full money collection (immutable transaction)' })
  addCollection(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: CreateLentCollectionDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.lentService.addCollection(userId, id, dto, idempotencyKey);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Get complete collection & change history for a lent record' })
  history(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.lentService.getHistory(userId, id);
  }

  @Get(':id/share-summary')
  @ApiOperation({ summary: 'Get WhatsApp-ready shareable collection summary text' })
  async shareSummary(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    const data = await this.lentService.getHistory(userId, id);
    const r = data.lentRecord;
    return {
      shareText: `FinTrack Summary - ${r.personName}\nOriginal Lent: ₹${r.originalAmount}\nCollected: ₹${r.totalCollected}\nRemaining: ₹${r.remainingBalance}\nExpected Return: ${r.expectedReturnDate.toISOString().slice(0, 10)}`,
    };
  }
}
