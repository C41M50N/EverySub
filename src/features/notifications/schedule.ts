import { advanceInvoiceDate } from '@/features/invoices/domain';
import type {
  NewMonthItem,
  ProjectedInvoiceItem,
  RecordedInvoiceItem,
  ReminderItem,
} from '@/features/notifications/content';
import { addDaysToDateKey, getSendTime, toLocalDateKey, type OverviewPeriod } from '@/features/notifications/time';
import type { SubscriptionCostFrequency, SubscriptionStatus } from '@/features/subscriptions/server';

export type ReminderSubscription = {
  id: string;
  collectionId: string;
  name: string;
  iconRef: string;
  status: SubscriptionStatus;
  notificationsIncluded: boolean;
  costAmount: number;
  costFrequency: SubscriptionCostFrequency;
  nextInvoiceDate: string;
  remindersEligibleAt: Date;
};

export type ReminderRoute = {
  collectionId: string;
  createdAt: Date;
};

export type ReminderTiming = {
  timeZone: string;
  leadDays: number;
  timingChangedAt: Date;
};

export type ReminderOccurrence = ReminderItem & {
  reminderDate: string;
};

function laterOf(a: Date, b: Date): Date {
  return a > b ? a : b;
}

function listOccurrencesBetween(
  schedule: { nextInvoiceDate: string; costFrequency: SubscriptionCostFrequency },
  afterDate: string,
  throughDate: string,
): string[] {
  const dates: string[] = [];
  let date = schedule.nextInvoiceDate;

  while (date <= afterDate) {
    date = advanceInvoiceDate(date, schedule.costFrequency);
  }

  while (date <= throughDate) {
    dates.push(date);
    date = advanceInvoiceDate(date, schedule.costFrequency);
  }

  return dates;
}

export function listDueReminderOccurrences(input: {
  subscriptions: ReminderSubscription[];
  routes: ReminderRoute[];
  timing: ReminderTiming;
  slotDate: string;
  now: Date;
}): ReminderOccurrence[] {
  const { timing } = input;
  const today = toLocalDateKey(input.now, timing.timeZone);
  const lastInvoiceDate = addDaysToDateKey(input.slotDate, timing.leadDays);
  const routeCreatedAt = new Map(input.routes.map((route) => [route.collectionId, route.createdAt]));
  const occurrences: ReminderOccurrence[] = [];

  for (const subscription of input.subscriptions) {
    const routedAt = routeCreatedAt.get(subscription.collectionId);

    if (subscription.status !== 'active' || !subscription.notificationsIncluded || !routedAt) {
      continue;
    }

    const eligibleFrom = laterOf(laterOf(subscription.remindersEligibleAt, routedAt), timing.timingChangedAt);

    // Catch up reminders missed during an outage, but never on or after the charge date.
    for (const invoiceDate of listOccurrencesBetween(subscription, today, lastInvoiceDate)) {
      const reminderDate = addDaysToDateKey(invoiceDate, -timing.leadDays);
      const reminderAt = getSendTime(reminderDate, timing.timeZone);

      // Never catch up reminders whose send time passed before the subscription, route, or timing became eligible.
      if (reminderAt < eligibleFrom || reminderAt > input.now) {
        continue;
      }

      occurrences.push({
        subscriptionId: subscription.id,
        collectionId: subscription.collectionId,
        name: subscription.name,
        iconRef: subscription.iconRef,
        expectedDate: invoiceDate,
        amountCents: subscription.costAmount,
        reminderDate,
      });
    }
  }

  return occurrences;
}

export type OverviewInvoice = {
  id: string;
  subscriptionId: string | null;
  collectionId: string;
  name: string;
  iconRef: string;
  category: string;
  amount: number;
  invoiceDate: string;
  notificationsIncluded: boolean;
};

export type OverviewSubscription = {
  id: string;
  collectionId: string;
  name: string;
  iconRef: string;
  category: string | null;
  status: SubscriptionStatus;
  notificationsIncluded: boolean;
  costAmount: number;
  costFrequency: SubscriptionCostFrequency;
  nextInvoiceDate: string;
};

function toRecordedItem(invoice: OverviewInvoice): RecordedInvoiceItem {
  return {
    source: 'recorded',
    invoiceId: invoice.id,
    subscriptionId: invoice.subscriptionId,
    collectionId: invoice.collectionId,
    name: invoice.name,
    iconRef: invoice.iconRef,
    category: invoice.category,
    date: invoice.invoiceDate,
    amountCents: invoice.amount,
  };
}

export function buildOverviewItems(input: {
  period: OverviewPeriod;
  collectionIds: ReadonlySet<string>;
  invoices: OverviewInvoice[];
  subscriptions: OverviewSubscription[];
}): { previousItems: RecordedInvoiceItem[]; newMonthItems: NewMonthItem[] } {
  const { period } = input;
  const isListed = (invoice: OverviewInvoice) =>
    invoice.notificationsIncluded && input.collectionIds.has(invoice.collectionId);

  const previousItems = input.invoices
    .filter(
      (invoice) =>
        invoice.invoiceDate >= period.previousStartDate &&
        invoice.invoiceDate < period.previousEndDate &&
        isListed(invoice),
    )
    .map(toRecordedItem);

  // Collect recorded occurrences before filtering by routed collections so an invoice recorded in another collection before a move isn't projected again.
  const newMonthInvoices = input.invoices.filter(
    (invoice) => invoice.invoiceDate >= period.startDate && invoice.invoiceDate < period.endDate,
  );
  const recordedOccurrences = new Set(
    newMonthInvoices.flatMap((invoice) =>
      invoice.subscriptionId ? [`${invoice.subscriptionId}:${invoice.invoiceDate}`] : [],
    ),
  );

  const projectedItems: ProjectedInvoiceItem[] = [];

  for (const subscription of input.subscriptions) {
    if (
      subscription.status !== 'active' ||
      !subscription.notificationsIncluded ||
      !input.collectionIds.has(subscription.collectionId)
    ) {
      continue;
    }

    const dates = listOccurrencesBetween(
      subscription,
      addDaysToDateKey(period.startDate, -1),
      addDaysToDateKey(period.endDate, -1),
    );

    for (const date of dates) {
      if (recordedOccurrences.has(`${subscription.id}:${date}`)) {
        continue;
      }

      projectedItems.push({
        source: 'projected',
        subscriptionId: subscription.id,
        collectionId: subscription.collectionId,
        name: subscription.name,
        iconRef: subscription.iconRef,
        category: subscription.category ?? 'Uncategorized',
        date,
        amountCents: subscription.costAmount,
      });
    }
  }

  return {
    previousItems,
    newMonthItems: [...newMonthInvoices.filter(isListed).map(toRecordedItem), ...projectedItems],
  };
}
