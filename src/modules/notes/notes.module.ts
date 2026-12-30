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
import { IsBoolean, IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class UpsertNoteDto {
  @ApiProperty({ example: 'January Loan Reminder' })
  @IsString()
  @MaxLength(160)
  title!: string;

  @ApiProperty({ example: 'Need to collect the remaining ₹3,000 from Alex.' })
  @IsString()
  content!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  noteDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;

  @ApiPropertyOptional({ example: 'LENT' })
  @IsOptional()
  @IsString()
  entityType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityId?: string;
}

@Injectable()
export class NotesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, search?: string) {
    return this.prisma.note.findMany({
      where: {
        userId,
        deletedAt: null,
        ...(search ? { OR: [{ title: { contains: search } }, { content: { contains: search } }] } : {}),
      },
      orderBy: [{ isPinned: 'desc' }, { noteDate: 'desc' }],
    });
  }

  async create(userId: string, dto: UpsertNoteDto) {
    return this.prisma.note.create({
      data: {
        userId,
        title: dto.title.trim(),
        content: dto.content.trim(),
        noteDate: dto.noteDate ? new Date(dto.noteDate) : new Date(),
        isPinned: dto.isPinned ?? false,
        entityType: dto.entityType ?? null,
        entityId: dto.entityId ?? null,
      },
    });
  }

  async update(userId: string, id: string, dto: Partial<UpsertNoteDto>) {
    const existing = await this.prisma.note.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Note not found');

    return this.prisma.note.update({
      where: { id },
      data: {
        title: dto.title?.trim() ?? existing.title,
        content: dto.content?.trim() ?? existing.content,
        noteDate: dto.noteDate ? new Date(dto.noteDate) : existing.noteDate,
        isPinned: dto.isPinned ?? existing.isPinned,
      },
    });
  }

  async remove(userId: string, id: string) {
    const existing = await this.prisma.note.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Note not found');
    await this.prisma.note.update({ where: { id }, data: { deletedAt: new Date() } });
    return { success: true };
  }
}

@ApiTags('Notes')
@ApiBearerAuth()
@Controller('notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  @ApiOperation({ summary: 'List and search notes' })
  list(@CurrentUser('userId') userId: string, @Query('search') search?: string) {
    return this.notesService.list(userId, search);
  }

  @Post()
  @ApiOperation({ summary: 'Create a note' })
  create(@CurrentUser('userId') userId: string, @Body() dto: UpsertNoteDto) {
    return this.notesService.create(userId, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update or pin/unpin a note' })
  update(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: UpsertNoteDto) {
    return this.notesService.update(userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a note' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.notesService.remove(userId, id);
  }
}

@Module({
  controllers: [NotesController],
  providers: [NotesService],
})
export class NotesModule {}
