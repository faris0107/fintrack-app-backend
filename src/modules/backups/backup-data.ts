import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;
type Row = Record<string, any>;
export type BackupData = Record<string, Row[]>;

interface BackupTable {
  model: Prisma.ModelName;
  /** Missing rows only come back together with the record they belong to. */
  parent?: { field: string; model: Prisma.ModelName };
}

/** Everything a user enters, ordered so that a record always follows the ones it points to. */
const TABLES: BackupTable[] = [
  { model: 'ExpenseCategory' },
  { model: 'SalaryRecord' },
  { model: 'IncomeRecord' },
  { model: 'MonthlyBudget' },
  { model: 'CategoryBudget', parent: { field: 'monthlyBudgetId', model: 'MonthlyBudget' } },
  { model: 'BudgetAlertHistory', parent: { field: 'monthlyBudgetId', model: 'MonthlyBudget' } },
  { model: 'BorrowedLoan' },
  { model: 'BorrowedRepayment', parent: { field: 'borrowedLoanId', model: 'BorrowedLoan' } },
  { model: 'LentRecord' },
  { model: 'LentCollection', parent: { field: 'lentRecordId', model: 'LentRecord' } },
  { model: 'RecurringExpense' },
  { model: 'RecurringExpenseOccurrence', parent: { field: 'recurringExpenseId', model: 'RecurringExpense' } },
  { model: 'Subscription', parent: { field: 'recurringExpenseId', model: 'RecurringExpense' } },
  { model: 'Expense' },
  { model: 'SavingsGoal' },
  { model: 'SavingsContribution', parent: { field: 'goalId', model: 'SavingsGoal' } },
  { model: 'Investment' },
  { model: 'SplitExpense' },
  { model: 'SplitParticipant', parent: { field: 'splitExpenseId', model: 'SplitExpense' } },
  { model: 'Note' },
  { model: 'Reminder' },
  { model: 'TransactionDraft' },
  { model: 'Attachment' },
  { model: 'FinancialCalendarEvent' },
  { model: 'FinancialActivityHistory' },
];

const CHUNK = 1000;

const fieldsOf = (model: string) =>
  Prisma.dmmf.datamodel.models.find((m) => m.name === model)!.fields.filter((f) => f.kind !== 'object');
const hasField = (model: string, field: string) => fieldsOf(model).some((f) => f.name === field);
const delegate = (tx: Tx, model: string): any =>
  (tx as any)[model.charAt(0).toLowerCase() + model.slice(1)];
const inChunks = <T>(items: T[]): T[][] =>
  Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, i) => items.slice(i * CHUNK, (i + 1) * CHUNK));

export async function collectBackupData(tx: Tx, userId: string): Promise<BackupData> {
  const data: BackupData = {};
  for (const { model } of TABLES) {
    const where: Row =
      model === 'SplitParticipant'
        ? { splitExpense: { userId } }
        : model === 'ExpenseCategory'
          ? // Built-in categories are included so an expense can still find its category later
            { OR: [{ userId }, { userId: null }] }
          : { userId };
    if (hasField(model, 'deletedAt')) where.deletedAt = null;
    data[model] = await delegate(tx, model).findMany({ where });
  }
  return data;
}

/**
 * Brings back records that are in the backup but were deleted since. Records the user still has are
 * never changed, so newer edits and payments are safe. Returns how many came back, by table.
 */
export async function restoreBackupData(
  tx: Tx,
  userId: string,
  data: BackupData,
  now = new Date(),
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  /** Rows created by this restore, by table. */
  const created = new Map<string, Set<string>>();
  /** Every record this restore brought back, created or undeleted. */
  const restored = new Set<string>();
  const replacedLoans = await findReplacedSplitLoans(tx, userId, data);
  const rowsOf = (model: string): Row[] => (Array.isArray(data[model]) ? data[model] : []);

  for (const { model, parent } of TABLES) {
    const table = delegate(tx, model);
    const softDeletes = hasField(model, 'deletedAt');
    const owned = hasField(model, 'userId');
    let rows = rowsOf(model);
    if (model === 'LentRecord' || model === 'BorrowedLoan') rows = rows.filter((r) => !replacedLoans.has(r.id));

    const existing = new Map<string, Row>();
    for (const chunk of inChunks(rows)) {
      const found: Row[] = await table.findMany({
        where: { id: { in: chunk.map((r) => r.id) } },
        select: { id: true, ...(owned && { userId: true }), ...(softDeletes && { deletedAt: true }) },
      });
      found.forEach((r) => existing.set(r.id, r));
    }

    const undelete = [...existing.values()].filter((r) => r.deletedAt && r.userId === userId).map((r) => r.id);
    for (const ids of inChunks(undelete)) {
      const where = { id: { in: ids }, userId };
      if (model === 'Reminder') {
        // A reminder whose time has passed must not go off now
        await table.updateMany({
          where: { ...where, scheduledAt: { lte: now }, status: { in: ['PENDING', 'SNOOZED'] } },
          data: { status: 'COMPLETED' },
        });
      }
      await table.updateMany({ where, data: { deletedAt: null } });
    }

    const missing = rows.filter(
      (r) => !existing.has(r.id) && (!parent || created.get(parent.model)?.has(r[parent.field])),
    );
    const toCreate = await prepareRows(tx, userId, model, missing, restored, now);
    for (const chunk of inChunks(toCreate)) await table.createMany({ data: chunk });

    created.set(model, new Set(toCreate.map((r) => r.id)));
    [...undelete, ...toCreate.map((r) => r.id)].forEach((id) => restored.add(id));
    if (undelete.length + toCreate.length > 0) counts[model] = undelete.length + toCreate.length;
  }
  return counts;
}

/**
 * Changing the people in a split replaces its Lent and Borrowed records. The old ones must stay
 * deleted, or the same money would be owed twice.
 */
async function findReplacedSplitLoans(tx: Tx, userId: string, data: BackupData): Promise<Set<string>> {
  const people = data.SplitParticipant ?? [];
  const splits = await tx.splitExpense.findMany({
    where: { userId, id: { in: [...new Set(people.map((p) => p.splitExpenseId as string))] } },
    select: { id: true, participants: { select: { id: true } } },
  });
  const current = new Map(splits.map((s) => [s.id, new Set(s.participants.map((p) => p.id))]));
  return new Set(
    people
      .filter((p) => p.linkedRecordId && current.has(p.splitExpenseId) && !current.get(p.splitExpenseId)!.has(p.id))
      .map((p) => p.linkedRecordId as string),
  );
}

/** Keeps only known columns, sets the owner, and drops links to records that no longer exist. */
async function prepareRows(
  tx: Tx,
  userId: string,
  model: string,
  rows: Row[],
  restored: Set<string>,
  now: Date,
): Promise<Row[]> {
  if (rows.length === 0) return [];
  const fields = fieldsOf(model);
  let result = rows.map((row) => {
    const clean: Row = {};
    for (const { name } of fields) {
      // Nulls are the column default, and JSON columns don't accept a plain null
      if (row[name] !== undefined && row[name] !== null) clean[name] = row[name];
    }
    delete clean.idempotencyKey;
    if (hasField(model, 'userId')) clean.userId = userId;
    return clean;
  });

  if (hasField(model, 'categoryId')) {
    const found = await tx.expenseCategory.findMany({
      where: { id: { in: [...new Set(result.map((r) => r.categoryId))] }, OR: [{ userId: null }, { userId }] },
      select: { id: true },
    });
    const known = new Set(found.map((c) => c.id));
    result = result.filter((r) => known.has(r.categoryId));
  }

  switch (model) {
    case 'ExpenseCategory':
      result.forEach((r) => (r.isDefault = false));
      break;
    case 'MonthlyBudget': {
      const taken = await tx.monthlyBudget.findMany({ where: { userId }, select: { year: true, month: true } });
      const months = new Set(taken.map((b) => `${b.year}-${b.month}`));
      result = result.filter((r) => !months.has(`${r.year}-${r.month}`));
      break;
    }
    case 'Expense': {
      const ids = result.flatMap((r) => r.recurringOccurrenceId ?? []);
      const [bills, linked] = await Promise.all([
        tx.recurringExpenseOccurrence.findMany({ where: { id: { in: ids }, userId }, select: { id: true } }),
        tx.expense.findMany({ where: { recurringOccurrenceId: { in: ids } }, select: { recurringOccurrenceId: true } }),
      ]);
      const free = new Set(bills.map((b) => b.id));
      linked.forEach((e) => free.delete(e.recurringOccurrenceId!));
      for (const r of result) if (!free.has(r.recurringOccurrenceId)) delete r.recurringOccurrenceId;
      break;
    }
    case 'Reminder':
      for (const r of result) {
        if (['PENDING', 'SNOOZED'].includes(r.status) && new Date(r.scheduledAt) <= now) r.status = 'COMPLETED';
      }
      break;
    case 'FinancialCalendarEvent':
      // Events of records the user still has are kept up to date by the app itself
      result = result.filter((r) => !r.referenceId || restored.has(r.referenceId));
      break;
  }
  return result;
}
