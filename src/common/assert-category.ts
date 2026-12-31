import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Refuses categories that are neither built in nor the user's own. */
export async function assertCategories(prisma: PrismaService, userId: string, ids: string[]): Promise<void> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return;
  const found = await prisma.expenseCategory.count({
    where: { id: { in: wanted }, deletedAt: null, OR: [{ userId: null }, { userId }] },
  });
  if (found !== wanted.length) throw new NotFoundException('Category not found');
}
