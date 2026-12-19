/**
 * Pruebas de `src/lib/profile-cache.ts` (T-003 §4.3, AC-4).
 *
 * Empaqueta el módulo TypeScript real con esbuild (plataforma navegador, sin
 * built-ins de Node) y ejerce el contrato de la cookie `vc_profile` v2:
 * firma/verificación Web Crypto HMAC-SHA256, manipulación, `uid`, expiración,
 * versión, flags/TTL, secreto estable entre isolates simulados y validación
 * de `PROFILE_COOKIE_SECRET` (corto/ausente) sin filtrar valores.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = resolve(process.cwd());
const ENTRY = join(ROOT, 'src', 'lib', 'profile-cache.ts');
const ENV_SOURCE = readFileSync(join(ROOT, 'src', 'lib', 'env.ts'), 'utf8');
const CACHE_SOURCE = readFileSync(ENTRY, 'utf8');

const TEST_ENV = {
  SUPABASE_URL: 'https://supabase.co',
  SUPABASE_ANON_KEY: 'ci-placeholder-anon-key-123456',
  APP_URL: 'http://localhost:4321/',
  NODE_ENV: 'production',
  PROFILE_COOKIE_SECRET: 'ci-placeholder-profile-cookie-secret-0123456789',
};

const VALID_PROFILE = {
  id: 'profile-1',
  role: 'user',
  categories: ['member'],
  account_status: 'active',
  first_name: 'Ana',
  last_name: 'Prueba',
  email: 'ana@example.test',
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const temporaryDir = mkdtempSync(join(tmpdir(), 'vc-profile-cache-'));

const failures = [];
let passed = 0;

function assert(condition, message) {
  if (condition) {
    passed += 1;
  } else {
    failures.push(message);
  }
}

function encodeBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function encodePayload(payload) {
  return encodeBase64Url(encoder.encode(JSON.stringify(payload)));
}

async function signPayload(payload, secret = TEST_ENV.PROFILE_COOKIE_SECRET) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return encodeBase64Url(new Uint8Array(signature));
}

async function makeCookie(payload, secret = TEST_ENV.PROFILE_COOKIE_SECRET) {
  const encoded = encodePayload(payload);
  const signature = await signPayload(encoded, secret);
  return `${encoded}.${signature}`;
}

function makeCookies(initial = {}) {
  const store = new Map(Object.entries(initial));
  const calls = [];
  return {
    store,
    calls,
    get(name) {
      const value = store.get(name);
      return value === undefined ? undefined : { value };
    },
    set(name, value, options) {
      calls.push({ type: 'set', name, value, options });
      store.set(name, value);
    },
    delete(name, options) {
      calls.push({ type: 'delete', name, options });
      store.delete(name);
    },
  };
}

async function bundleTo(fileName) {
  const outfile = join(temporaryDir, fileName);
  await build({
    entryPoints: [ENTRY],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

function restoreEnv(previous) {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function run() {
  // Guardas de fuente: sin APIs Node-only y sin `import.meta.env` en runtime.
  const nodeOnlyPatterns = [
    /node:crypto/,
    /\bBuffer\b/,
    /\brandomBytes\b/,
    /\bcreateHmac\b/,
    /\btimingSafeEqual\b/,
  ];
  for (const pattern of nodeOnlyPatterns) {
    assert(!pattern.test(CACHE_SOURCE), `profile-cache.ts usa API Node-only: ${pattern}`);
  }
  assert(
    !/import\.meta\.env/.test(ENV_SOURCE),
    'env.ts no debe leer import.meta.env en runtime',
  );

  const previousEnv = Object.fromEntries(
    Object.keys(TEST_ENV).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, TEST_ENV);

  try {
    const cache = await bundleTo('profile-cache-isolate-a.mjs');
    const otherIsolate = await bundleTo('profile-cache-isolate-b.mjs');

    // 1. Escritura válida: nombre, versión payload, flags/TTL de cookie.
    const cookies = makeCookies();
    await cache.writeSessionProfile(cookies, 'user-1', VALID_PROFILE);

    const setCall = cookies.calls.find((call) => call.type === 'set');
    assert(setCall?.name === 'vc_profile', 'la cookie debe llamarse vc_profile');
    assert(setCall?.options?.httpOnly === true, 'la cookie debe ser HttpOnly');
    assert(setCall?.options?.sameSite === 'lax', 'SameSite debe ser Lax');
    assert(setCall?.options?.secure === true, 'Secure debe activarse en production');
    assert(setCall?.options?.path === '/', 'Path debe ser /');
    assert(setCall?.options?.maxAge === 120, 'maxAge debe ser 120 s (TTL 120 s)');

    const raw = cookies.store.get('vc_profile');
    assert(typeof raw === 'string' && raw.includes('.'), 'debe emitir payload.firma');
    const [encodedPayload] = raw.split('.');
    const payload = JSON.parse(
      decoder.decode(Buffer.from(encodedPayload, 'base64url')),
    );
    assert(payload.v === 2, 'la versión del payload debe ser 2');
    assert(payload.uid === 'user-1', 'el payload debe ligar el uid de sesión');
    assert(
      typeof payload.exp === 'number' &&
        payload.exp > Math.floor(Date.now() / 1000) &&
        payload.exp <= Math.floor(Date.now() / 1000) + 120,
      'exp debe estar dentro del TTL de 120 s',
    );
    assert(
      JSON.stringify(payload.profile) === JSON.stringify(VALID_PROFILE),
      'el payload debe conservar el perfil mínimo',
    );

    // 2. Lectura válida y estable entre isolates simulados (mismo secreto).
    const readSame = await cache.readSessionProfile(cookies, 'user-1');
    assert(
      JSON.stringify(readSame) === JSON.stringify(VALID_PROFILE),
      'readSessionProfile debe devolver el perfil válido',
    );
    const readOtherIsolate = await otherIsolate.readSessionProfile(cookies, 'user-1');
    assert(
      JSON.stringify(readOtherIsolate) === JSON.stringify(VALID_PROFILE),
      'la cookie debe validar en otro isolate con el mismo secreto',
    );

    // 3. uid ajeno rechazado.
    const foreignUid = await cache.readSessionProfile(cookies, 'user-2');
    assert(foreignUid === null, 'un uid distinto debe rechazar la cookie');

    // 4. Manipulación de payload rechazada.
    const [originalPayload, originalSignature] = raw.split('.');
    const tamperedPayload = `${originalPayload.slice(0, -1)}${originalPayload.endsWith('A') ? 'B' : 'A'}`;
    const payloadCookies = makeCookies({
      vc_profile: `${tamperedPayload}.${originalSignature}`,
    });
    assert(
      (await cache.readSessionProfile(payloadCookies, 'user-1')) === null,
      'payload manipulado debe rechazarse',
    );

    // 5. Manipulación de firma rechazada.
    const tamperedSignature = `${originalSignature.slice(0, -1)}${originalSignature.endsWith('A') ? 'B' : 'A'}`;
    const signatureCookies = makeCookies({
      vc_profile: `${originalPayload}.${tamperedSignature}`,
    });
    assert(
      (await cache.readSessionProfile(signatureCookies, 'user-1')) === null,
      'firma manipulada debe rechazarse',
    );
    const malformedSignature = makeCookies({
      vc_profile: `${originalPayload}.%%%no-base64%%%`,
    });
    assert(
      (await cache.readSessionProfile(malformedSignature, 'user-1')) === null,
      'firma malformada debe rechazarse sin lanzar',
    );

    // 6. Expiración rechazada.
    const now = Math.floor(Date.now() / 1000);
    const expiredCookie = await makeCookie({
      v: 2,
      uid: 'user-1',
      exp: now - 1,
      profile: VALID_PROFILE,
    });
    assert(
      (await cache.readSessionProfile(makeCookies({ vc_profile: expiredCookie }), 'user-1')) === null,
      'una cookie expirada debe rechazarse',
    );

    // 7. Versión inválida rechazada.
    const invalidVersionCookie = await makeCookie({
      v: 1,
      uid: 'user-1',
      exp: now + 120,
      profile: VALID_PROFILE,
    });
    assert(
      (
        await cache.readSessionProfile(
          makeCookies({ vc_profile: invalidVersionCookie }),
          'user-1',
        )
      ) === null,
      'una versión distinta de 2 debe rechazarse',
    );

    // 8. Payload v2 válido firmado con otro secreto rechazado.
    const wrongSecretCookie = await makeCookie(
      { v: 2, uid: 'user-1', exp: now + 120, profile: VALID_PROFILE },
      'otro-secreto-de-prueba-con-longitud-suficiente-1234567890',
    );
    assert(
      (
        await cache.readSessionProfile(
          makeCookies({ vc_profile: wrongSecretCookie }),
          'user-1',
        )
      ) === null,
      'una firma con otro secreto debe rechazarse',
    );

    // 9. clearSessionProfile elimina la cookie con Path=/.
    await cache.clearSessionProfile(cookies);
    const deleteCall = cookies.calls.find((call) => call.type === 'delete');
    assert(deleteCall?.name === 'vc_profile', 'clear debe borrar vc_profile');
    assert(deleteCall?.options?.path === '/', 'clear debe usar Path=/');
    assert(cookies.store.has('vc_profile') === false, 'la cookie debe desaparecer');

    // 10. En desarrollo Secure no se activa, pero se mantienen flags/TTL.
    process.env.NODE_ENV = 'development';
    const devCookies = makeCookies();
    await cache.writeSessionProfile(devCookies, 'user-1', VALID_PROFILE);
    const devSet = devCookies.calls.find((call) => call.type === 'set');
    assert(devSet?.options?.secure === false, 'Secure no debe activarse fuera de production');
    assert(devSet?.options?.httpOnly === true, 'HttpOnly debe mantenerse en development');
    assert(devSet?.options?.sameSite === 'lax', 'SameSite debe mantenerse en development');
    assert(devSet?.options?.maxAge === 120, 'TTL debe mantenerse en development');
    process.env.NODE_ENV = 'production';

    // 11. Secreto ausente o corto → error que nombra la clave y nunca su valor.
    delete process.env.PROFILE_COOKIE_SECRET;
    let missingError = null;
    try {
      await cache.writeSessionProfile(makeCookies(), 'user-1', VALID_PROFILE);
    } catch (error) {
      missingError = error;
    }
    assert(missingError instanceof Error, 'secreto ausente debe lanzar error');
    assert(
      missingError instanceof Error &&
        missingError.message.includes('PROFILE_COOKIE_SECRET'),
      'el error por secreto ausente debe nombrar PROFILE_COOKIE_SECRET',
    );
    assert(
      missingError instanceof Error && !missingError.message.includes('undefined'),
      'el error no debe volcar valores',
    );

    const shortSecret = 'demasiado-corto-1234567890';
    process.env.PROFILE_COOKIE_SECRET = shortSecret;
    let shortError = null;
    try {
      await cache.readSessionProfile(makeCookies({ vc_profile: 'payload.firma' }), 'user-1');
    } catch (error) {
      shortError = error;
    }
    assert(shortError instanceof Error, 'secreto corto debe lanzar error');
    assert(
      shortError instanceof Error && shortError.message.includes('PROFILE_COOKIE_SECRET'),
      'el error por secreto corto debe nombrar PROFILE_COOKIE_SECRET',
    );
    assert(
      shortError instanceof Error && !shortError.message.includes(shortSecret),
      'el error por secreto corto no debe incluir el valor del secreto',
    );

    // 12. Validación de las demás variables runtime (sin parse top-level).
    process.env.PROFILE_COOKIE_SECRET = TEST_ENV.PROFILE_COOKIE_SECRET;
    delete process.env.SUPABASE_URL;
    let envError = null;
    try {
      await cache.writeSessionProfile(makeCookies(), 'user-1', VALID_PROFILE);
    } catch (error) {
      envError = error;
    }
    assert(
      envError instanceof Error && envError.message.includes('SUPABASE_URL'),
      'la validación runtime debe nombrar SUPABASE_URL ausente',
    );
  } finally {
    restoreEnv(previousEnv);
    rmSync(temporaryDir, { recursive: true, force: true });
  }

  if (failures.length > 0) {
    console.error(`❌ test:profile-cache falló (${failures.length}):`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(`✅ test:profile-cache OK: ${passed} aserciones (Web Crypto, sin APIs Node-only).`);
}

await run();
