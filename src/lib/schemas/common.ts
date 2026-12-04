import { z } from 'zod';

export const uuidSchema = z.uuid();

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use minúsculas, números y guiones');

export const copSchema = z.number().int().min(0).max(1_000_000_000);

export const isoDateSchema = z.iso.date();
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export const searchSchema = z.object({
  q: z.string().trim().max(120).optional(),
});

export function parseJson<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  return schema.parse(input);
}
