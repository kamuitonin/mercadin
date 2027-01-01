import { createAuthService, runAuthMigrations, type AuthService } from '@mercadin/auth';
import { createMercadinService, runMigrations, type MercadinService } from '@mercadin/core';
import { SqlJsAdapter, deleteSqlJsDatabase } from '@mercadin/core/web';
import { createRemoteServiceProxy, detectServerStorageMode } from './remote';

declare global {
  interface Window {
    __MERCADIN_SQL_WASM_BASE64__?: string;
  }
}

function decodeBase64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getExpectedWasmSha256(): string {
  try {
    return typeof __SQL_WASM_SHA256__ === 'string'
      ? __SQL_WASM_SHA256__.trim().toLowerCase()
      : '';
  } catch {
    return '';
  }
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const out = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < out.length; i += 1) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function verifyWasmIntegrity(bytes: Uint8Array, source: string): Promise<Uint8Array> {
  const expected = getExpectedWasmSha256();
  if (!expected) {
    return bytes;
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(`Cannot verify SQL.js WASM integrity (${source}): Web Crypto unavailable.`);
  }
  const actual = await computeSha256Hex(bytes);
  if (actual !== expected) {
    throw new Error(`SQL.js WASM integrity verification failed for ${source}.`);
  }
  return bytes;
}

async function loadVerifiedWasmBinary(): Promise<Uint8Array | null> {
  const expected = getExpectedWasmSha256();
  const embeddedWasm =
    typeof window !== 'undefined' ? window.__MERCADIN_SQL_WASM_BASE64__ : undefined;

  if (embeddedWasm) {
    if (!expected) {
      throw new Error(
        'Refusing to load embedded SQL.js WASM binary without build-time SHA-256 integrity hash.',
      );
    }
    return verifyWasmIntegrity(decodeBase64ToUint8Array(embeddedWasm), 'embedded');
  }

  if (!expected) {
    return null;
  }

  const res = await fetch('/sql-wasm.wasm');
  if (!res.ok) {
    throw new Error(`Failed to fetch SQL.js WASM binary (HTTP ${res.status}).`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return verifyWasmIntegrity(bytes, '/sql-wasm.wasm');
}

export type AppProfile = 'production' | 'simulation';

export type AppContext = {
  profile: AppProfile;
  dbName: string;
  db: SqlJsAdapter | null;
  storageMode: 'local' | 'server';
  service: MercadinService;
  rawService: MercadinService;
  authService: AuthService | null;
};

export const PRODUCTION_DB_NAME = 'mercadin-pos-v1';
export const SIMULATION_DB_NAME = 'mercadin-pos-sim-v1';

export function getDbNameForProfile(profile: AppProfile): string {
  return profile === 'simulation' ? SIMULATION_DB_NAME : PRODUCTION_DB_NAME;
}

const SEED_PRODUCTS = [
  {
    name: 'Pão Francês',
    unit: 'kg' as const,
    priceCents: 1890,
    costCents: 950,
    ean: null,
    minStockMilli: 5000,
    isFavorite: true,
    initialQtyMilli: 12000,
  },
  {
    name: 'Leite Integral 1L',
    unit: 'un' as const,
    priceCents: 599,
    costCents: 430,
    ean: '7891000100103',
    minStockMilli: 12000,
    isFavorite: true,
    initialQtyMilli: 24000,
  },
  {
    name: 'Arroz Tipo 1 5kg',
    unit: 'un' as const,
    priceCents: 2890,
    costCents: 2250,
    ean: '7891000200209',
    minStockMilli: 5000,
    isFavorite: true,
    initialQtyMilli: 10000,
  },
  {
    name: 'Feijão Carioca 1kg',
    unit: 'un' as const,
    priceCents: 849,
    costCents: 620,
    ean: '7891000300305',
    minStockMilli: 6000,
    isFavorite: true,
    initialQtyMilli: 15000,
  },
  {
    name: 'Açúcar Cristal 1kg',
    unit: 'un' as const,
    priceCents: 529,
    costCents: 380,
    ean: '7891000400401',
    minStockMilli: 8000,
    isFavorite: true,
    initialQtyMilli: 4000, // intentionally low stock for PoC visibility
  },
  {
    name: 'Café Torrado 500g',
    unit: 'un' as const,
    priceCents: 1890,
    costCents: 1390,
    ean: '7891000500507',
    minStockMilli: 4000,
    isFavorite: true,
    initialQtyMilli: 8000,
  },
  {
    name: 'Refrigerante Lata 350ml',
    unit: 'un' as const,
    priceCents: 450,
    costCents: 285,
    ean: '7894900011517',
    minStockMilli: 24000,
    isFavorite: true,
    initialQtyMilli: 36000,
  },
  {
    name: 'Banana Prata',
    unit: 'kg' as const,
    priceCents: 799,
    costCents: 450,
    ean: null,
    minStockMilli: 5000,
    isFavorite: true,
    initialQtyMilli: 0, // intentionally zero stock to demonstrate non-blocking POS sale
  },
  {
    name: 'Ovos Brancos dz',
    unit: 'un' as const,
    priceCents: 1190,
    costCents: 840,
    ean: '7891000600603',
    minStockMilli: 6000,
    isFavorite: true,
    initialQtyMilli: 14000,
  },
  {
    name: 'Tomate Italiano',
    unit: 'kg' as const,
    priceCents: 990,
    costCents: 600,
    ean: null,
    minStockMilli: 3000,
    isFavorite: true,
    initialQtyMilli: 7500,
  },
];

let activeContext: AppContext | null = null;
let initPromise: Promise<AppContext> | null = null;

async function bootContext(profile: AppProfile): Promise<AppContext> {
  if (profile === 'production' && (await detectServerStorageMode())) {
    const remoteCore = createRemoteServiceProxy<MercadinService>('core');
    const remoteAuth = createRemoteServiceProxy<AuthService>('auth');
    const ctx: AppContext = {
      profile,
      dbName: 'mercadin-server',
      db: null,
      storageMode: 'server',
      service: remoteCore,
      rawService: remoteCore,
      authService: remoteAuth,
    };
    activeContext = ctx;
    return ctx;
  }

  const dbName = getDbNameForProfile(profile);
  const verifiedWasm = await loadVerifiedWasmBinary();
  const db = new SqlJsAdapter(
    verifiedWasm
      ? {
          dbName,
          wasmBinary: verifiedWasm,
        }
      : {
          dbName,
          locateFile: () => '/sql-wasm.wasm',
        },
  );
  await db.init();
  await runMigrations(db);
  const service = createMercadinService(db);
  let authService: AuthService | null = null;
  if (profile === 'production') {
    await runAuthMigrations(db);
    authService = createAuthService(db);
  }

  const existing = await service.listProducts({ includeDeleted: true });
  if (existing.length === 0) {
    for (const item of SEED_PRODUCTS) {
      const product = await service.createProduct({
        name: item.name,
        unit: item.unit,
        priceCents: item.priceCents,
        costCents: item.costCents,
        ean: item.ean,
        minStockMilli: item.minStockMilli,
        isFavorite: item.isFavorite,
      });
      if (item.initialQtyMilli > 0) {
        await service.recordStockEntry({
          productId: product.id,
          qtyMilli: item.initialQtyMilli,
          unitCostCents: item.costCents,
          reason:
            profile === 'simulation'
              ? 'Estoque inicial (simulação)'
              : 'Estoque inicial (demonstração)',
        });
      }
    }
    if (profile === 'simulation') {
      await service.updateStoreSettings({
        storeName: 'Mercadin Demo',
        storeSubtitle: 'Simulação Isolada',
      });
    }
  }

  const ctx: AppContext = {
    profile,
    dbName,
    db,
    storageMode: 'local',
    service,
    rawService: service,
    authService,
  };
  activeContext = ctx;
  return ctx;
}

export function getAppContext(profile: AppProfile = 'production'): Promise<AppContext> {
  if (activeContext && activeContext.profile === profile) {
    return Promise.resolve(activeContext);
  }
  if (!initPromise) {
    initPromise = bootContext(profile).finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

export async function switchAppProfile(profile: AppProfile): Promise<AppContext> {
  if (activeContext && activeContext.profile === profile) {
    return activeContext;
  }
  if (activeContext) {
    try {
      await activeContext.db?.close();
    } catch {
      // ignore close errors
    }
    activeContext = null;
  }
  return bootContext(profile);
}

/**
 * Deletes the isolated simulation IndexedDB database and switches back to the real store.
 */
export async function deleteSimulationProfile(): Promise<AppContext> {
  if (activeContext && activeContext.profile === 'simulation') {
    try {
      await activeContext.db?.close();
    } catch {
      // ignore close errors
    }
    activeContext = null;
  }
  await deleteSqlJsDatabase(SIMULATION_DB_NAME);
  return bootContext('production');
}
