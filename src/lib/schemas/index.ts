import { z } from 'zod';

// Mensajes de validación en español para todo el proyecto (spec 02 §13).
z.config(z.locales.es());

// Los esquemas de las entidades llegan con sus subfases (plan, campaign,
// booking): 1B.6 añade service + space.
export * from './common';
export * from './auth';
export * from './profile';
export * from './guardian';
export * from './service';
export * from './space';
