import { z } from 'zod';

export const emailSchema = z.email().max(254).transform((v) => v.trim().toLowerCase());

export const otpRequestSchema = z.object({ email: emailSchema });

export const otpVerifySchema = z.object({
  email: emailSchema,
  token: z.string().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
});
