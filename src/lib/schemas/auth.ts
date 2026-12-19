import { z } from 'zod';

// Sanea espacios/mayúsculas del teclado móvil ANTES de validar el correo.
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(254);

export const otpRequestSchema = z.object({
  email: emailSchema,
  // Se sanea con la allowlist de `sanitizeNext`, nunca como URL (spec 03 §14.3).
  next: z.string().max(500).optional(),
});

export const otpVerifySchema = z.object({
  email: emailSchema,
  token: z.string().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
  next: z.string().max(500).optional(),
});
