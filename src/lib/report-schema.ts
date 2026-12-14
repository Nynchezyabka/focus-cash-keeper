import { z } from "zod";
const money = z.number().finite().min(-1e10).max(1e10);
export const reportSchema = z.object({
  at: z.iso.datetime(),
  balance: money,
  setAside: money.nonnegative(),
  free: money.nonnegative(),
  savings: money.nullable(),
  rates: z
    .array(
      z.object({
        window: z.number().int().min(1).max(14),
        days: z.number().int().min(0).max(14),
        expense: money.nonnegative().nullable(),
        net: money.nullable(),
      }),
    )
    .length(2),
  nextDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  nextAmount: money.nullable(),
  daysToIncome: z.number().int().min(1).max(10000).nullable(),
  zeroDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  enough: z.boolean().nullable(),
  payments: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        name: z.string().max(100),
        amount: money.nonnegative(),
      }),
    )
    .max(3),
});
const token = z.string().regex(/^[a-f0-9]{64}$/);
export const reportRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pair"), token, pairToken: z.string().regex(/^[a-f0-9]{48}$/) }),
  z.object({ action: z.literal("status"), token }),
  z.object({ action: z.literal("disconnect"), token }),
  z.object({
    action: z.literal("send"),
    token,
    daily: z.boolean(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    report: reportSchema,
  }),
]);
export async function reportHash(input: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}
