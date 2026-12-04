import { z } from 'zod';

// Mensajes de validación en español para todo el proyecto (spec 02 §13).
z.config(z.locales.es());

// Los esquemas de las entidades llegan con sus subfases (profile, guardian,
// service, space, plan, campaign, booking): 1B.3 solo necesita common + auth.
export * from './common';
export * from './auth';
