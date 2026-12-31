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
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CalendarEventType } from '@prisma/client';
import { IsDateString, IsEnum, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateCalendarEventDto {
  @ApiProperty({ enum: CalendarEventType })
  @IsEnum(CalendarEventType)
  eventType!: CalendarEventType;

  @ApiProperty({ example: 'Rent Payment Due' })
  @IsString()
  @MaxLength(160)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: '2027-01-05T00:00:00.000Z' })
  @IsDateString()
  eventDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  amount?: number;
}

@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService) {}

  async listEvents(userId: string, startDate?: string, endDate?: string, eventType?: CalendarEventType) {
    const where: any = { userId };
    if (eventType) where.eventType = eventType;
    if (startDate || endDate) {
      where.eventDate = {};
      if (startDate) where.eventDate.gte = new Date(startDate);
      if (endDate) where.eventDate.lte = new Date(endDate);
    }

    return this.prisma.financialCalendarEvent.findMany({
      where,
      orderBy: { eventDate: 'asc' },
    });
  }

  async createEvent(userId: string, dto: CreateCalendarEventDto) {
    return this.prisma.financialCalendarEvent.create({
      data: {
        userId,
        eventType: dto.eventType,
        title: dto.title.trim(),
        description: dto.description ?? null,
        eventDate: new Date(dto.eventDate),
        amount: dto.amount ?? null,
        colorHex: '#0284C7',
      },
    });
  }

  /** Only events added by hand; the others follow their salary, loan or bill. */
  async remove(userId: string, id: string) {
    const removed = await this.prisma.financialCalendarEvent.deleteMany({
      where: { id, userId, referenceId: null },
    });
    if (removed.count === 0) throw new NotFoundException('Calendar event not found');
    return { success: true };
  }

  async updateEventDate(userId: string, id: string, eventDate: string) {
    const existing = await this.prisma.financialCalendarEvent.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException('Calendar event not found');

    return this.prisma.financialCalendarEvent.update({
      where: { id },
      data: { eventDate: new Date(eventDate) },
    });
  }
}

@ApiTags('Financial Calendar')
@ApiBearerAuth()
@Controller('calendar')
export class CalendarController {
  constructor(private readonly calendarService: CalendarService) {}

  @Get('events')
  @ApiOperation({ summary: 'List financial calendar events with date and type filters' })
  listEvents(
    @CurrentUser('userId') userId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('eventType') eventType?: CalendarEventType,
  ) {
    return this.calendarService.listEvents(userId, startDate, endDate, eventType);
  }

  @Post('events')
  @ApiOperation({ summary: 'Create a custom financial calendar event' })
  createEvent(@CurrentUser('userId') userId: string, @Body() dto: CreateCalendarEventDto) {
    return this.calendarService.createEvent(userId, dto);
  }

  @Delete('events/:id')
  @ApiOperation({ summary: 'Delete a custom calendar event' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.calendarService.remove(userId, id);
  }

  @Put('events/:id/date')
  @ApiOperation({ summary: 'Update event date' })
  updateDate(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body('eventDate') eventDate: string,
  ) {
    return this.calendarService.updateEventDate(userId, id, eventDate);
  }
}

@Module({
  controllers: [CalendarController],
  providers: [CalendarService],
})
export class CalendarModule {}
