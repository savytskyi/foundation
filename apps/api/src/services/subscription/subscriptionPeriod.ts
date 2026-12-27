type PlanInterval = 'MONTH' | 'YEAR';

type PeriodPlan = {
  interval?: PlanInterval | null;
  intervalCount?: number | null;
};

function isValidDate(value: Date | null | undefined): value is Date {
  return !!value && !Number.isNaN(value.getTime());
}

export function parseStoreDateValue(value: unknown): Date | null {
  if (value instanceof Date) {
    return isValidDate(value) ? new Date(value.getTime()) : null;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }

    const parsed = new Date(value);
    return isValidDate(parsed) ? parsed : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    if (/^\d+$/.test(trimmed)) {
      const millis = Number.parseInt(trimmed, 10);
      if (!Number.isFinite(millis)) {
        return null;
      }
      const parsed = new Date(millis);
      return isValidDate(parsed) ? parsed : null;
    }

    const utcLikeMatch = trimmed
      .replace(' Etc/GMT', '')
      .match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
    if (utcLikeMatch) {
      const [, year, month, day, hour, minute, second] = utcLikeMatch;
      const parsed = new Date(
        Date.UTC(
          Number.parseInt(year, 10),
          Number.parseInt(month, 10) - 1,
          Number.parseInt(day, 10),
          Number.parseInt(hour, 10),
          Number.parseInt(minute, 10),
          Number.parseInt(second, 10),
        ),
      );
      return parsed;
    }

    const parsed = new Date(trimmed.replace(' Etc/GMT', ''));
    return isValidDate(parsed) ? parsed : null;
  }

  return null;
}

export function firstValidStoreDate(
  source: Record<string, unknown>,
  keys: readonly string[],
): Date | null {
  for (const key of keys) {
    const parsed = parseStoreDateValue(source[key]);
    if (parsed) {
      return parsed;
    }
  }

  return null;
}

function normalizeIntervalCount(intervalCount: number | null | undefined): number {
  if (!intervalCount || intervalCount < 1) {
    return 1;
  }

  return Math.floor(intervalCount);
}

function shiftUtcMonths(value: Date, monthOffset: number): Date {
  const totalMonths = value.getUTCFullYear() * 12 + value.getUTCMonth() + monthOffset;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate();
  const day = Math.min(value.getUTCDate(), maxDay);

  return new Date(
    Date.UTC(
      nextYear,
      nextMonth,
      day,
      value.getUTCHours(),
      value.getUTCMinutes(),
      value.getUTCSeconds(),
      value.getUTCMilliseconds(),
    ),
  );
}

export function addPlanInterval(startDate: Date, plan: PeriodPlan): Date {
  const interval = plan.interval === 'YEAR' ? 'YEAR' : 'MONTH';
  const intervalCount = normalizeIntervalCount(plan.intervalCount);
  const monthOffset = interval === 'YEAR' ? intervalCount * 12 : intervalCount;
  return shiftUtcMonths(startDate, monthOffset);
}

export function subtractPlanInterval(endDate: Date, plan: PeriodPlan): Date {
  const interval = plan.interval === 'YEAR' ? 'YEAR' : 'MONTH';
  const intervalCount = normalizeIntervalCount(plan.intervalCount);
  const monthOffset = interval === 'YEAR' ? intervalCount * 12 : intervalCount;
  return shiftUtcMonths(endDate, -monthOffset);
}

export function resolveSubscriptionPeriodStart(params: {
  periodEnd: Date;
  plan: PeriodPlan;
  storePeriodStart?: Date | null;
}): Date {
  const { periodEnd, plan, storePeriodStart } = params;

  if (isValidDate(storePeriodStart) && storePeriodStart.getTime() <= periodEnd.getTime()) {
    return storePeriodStart;
  }

  return subtractPlanInterval(periodEnd, plan);
}
