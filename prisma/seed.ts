import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Food', icon: 'utensils', color: '#F97316' },
  { name: 'Groceries', icon: 'shopping-cart', color: '#22C55E' },
  { name: 'Rent', icon: 'home', color: '#6366F1' },
  { name: 'Electricity', icon: 'zap', color: '#EAB308' },
  { name: 'Internet', icon: 'wifi', color: '#0EA5E9' },
  { name: 'Mobile recharge', icon: 'smartphone', color: '#8B5CF6' },
  { name: 'Transportation', icon: 'car', color: '#14B8A6' },
  { name: 'Shopping', icon: 'shopping-bag', color: '#EC4899' },
  { name: 'Entertainment', icon: 'film', color: '#F43F5E' },
  { name: 'Medical', icon: 'heart-pulse', color: '#EF4444' },
  { name: 'Family', icon: 'users', color: '#3B82F6' },
  { name: 'Education', icon: 'book-open', color: '#10B981' },
  { name: 'Travel', icon: 'plane', color: '#06B6D4' },
  { name: 'Subscriptions', icon: 'repeat', color: '#A855F7' },
  { name: 'Other', icon: 'more-horizontal', color: '#64748B' },
];

async function main() {
  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    const existing = await prisma.expenseCategory.findFirst({
      where: { name: cat.name, userId: null, isDefault: true },
    });
    if (!existing) {
      await prisma.expenseCategory.create({
        data: {
          name: cat.name,
          icon: cat.icon,
          color: cat.color,
          isDefault: true,
          userId: null,
        },
      });
    }
  }
  console.log(`Seeded ${DEFAULT_EXPENSE_CATEGORIES.length} default expense categories.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
