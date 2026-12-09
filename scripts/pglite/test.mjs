// Entrada de `npm run db:test:pglite`.
//
// Aplica el shim + todas las migraciones de supabase/migrations/ una sola vez
// y ejecuta las dos suites sobre la misma base efímera:
//
//   1. test-core.mjs   → 78 aserciones de regresión 1B
//   2. test-portal.mjs →  55 aserciones nuevas de 1C
//                                  ─────────────────────
//                          total → 133 aserciones (spec 03 §16.2)
//
// Cada aserción imprime PASS/FAIL; el proceso sale con código 1 si hay
// cualquier FAIL.
//
// Nota: `supabase test db` (pgTAP, requiere Docker) sigue siendo la prueba
// canónica; esta suite es el sustituto ejecutable en cualquier entorno.
import { createHarness } from './lib.mjs';
import { runCore } from './test-core.mjs';
import { runPortal } from './test-portal.mjs';

const harness = await createHarness();

console.log('\n────────────── SUITE: regresión 1B (core) ──────────────');
await runCore(harness);

console.log('\n────────────── SUITE: portal 1C ──────────────');
await runPortal(harness);

const { total, pass, fail } = harness.report();
await harness.db.close();
process.exit(fail === 0 && total === 133 ? 0 : 1);
