import { Prisma } from '../lib/prisma';

/** Prisma needs an explicit marker to store NULL in a JSON column. */
export function toNullableJson(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}
