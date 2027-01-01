import { z } from 'zod';

const BooleanFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    if (!val) return false;
    const norm = val.trim().toLowerCase();
    return norm === 'true' || norm === '1' || norm === 'yes';
  });

const BooleanFromEnvDefaultTrue = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    if (!val) return true;
    const norm = val.trim().toLowerCase();
    return norm !== 'false' && norm !== '0' && norm !== 'no';
  });

const OptionalString = z
  .string()
  .optional()
  .transform((val) => {
    if (!val) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

const CsvOrigins = z
  .string()
  .optional()
  .transform((val) => {
    if (!val) return ['http://localhost:5173', 'http://127.0.0.1:5173'];
    return val
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  });

export const ApiConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8787),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_PATH: z.string().min(1).default('./data/mercadin.sqlite'),
  STATIC_DIR: OptionalString,
  CORS_ORIGINS: CsvOrigins,
  TRUST_PROXY: BooleanFromEnv,
  TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(16).default(1),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_SENSITIVE_MAX: z.coerce.number().int().min(1).default(20),
  API_ADMIN_TOKEN: OptionalString,
  APP_ACCESS_PASSWORD: OptionalString,
  PRODUCTS_API_REQUIRE_AUTH: BooleanFromEnv,
  SERVER_SYNC_ENABLED: BooleanFromEnvDefaultTrue,
  SNAPSHOT_STORAGE: z.enum(['local', 'none', 'gcs', 's3']).default('local'),
  SNAPSHOT_LOCAL_DIR: z.string().min(1).default('./data/snapshots'),
  SNAPSHOT_INTERVAL_MS: z.coerce.number().int().min(0).default(0),
  SNAPSHOT_AUTO_RESTORE: BooleanFromEnv,
  SNAPSHOT_SIGNING_KEY: OptionalString,
  SNAPSHOT_GCS_BUCKET: OptionalString,
  SNAPSHOT_GCS_PREFIX: z.string().default('mercadin/snapshots'),
  SNAPSHOT_S3_BUCKET: OptionalString,
  SNAPSHOT_S3_ENDPOINT: OptionalString,
  SNAPSHOT_S3_REGION: z.string().default('auto'),
  SNAPSHOT_S3_ACCESS_KEY_ID: OptionalString,
  SNAPSHOT_S3_SECRET_ACCESS_KEY: OptionalString,
  GEMINI_API_KEY: OptionalString,
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash-lite'),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(15),
  AI_PROXY_REQUIRE_AUTH: BooleanFromEnv,
  AI_DAILY_QUOTA_MAX: z.coerce.number().int().min(1).default(500),
  GITHUB_ISSUES_TOKEN: OptionalString,
  GITHUB_ISSUES_REPO: OptionalString,
  FEATURE_REQUEST_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
});

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type SnapshotStorageKind = 'local' | 'none' | 'gcs' | 's3';

export interface ApiConfig {
  nodeEnv: 'development' | 'production' | 'test';
  host: string;
  port: number;
  logLevel: LogLevel;
  databasePath: string;
  staticDir: string | null;
  corsOrigins: string[];
  trustProxy: boolean;
  trustProxyHops: number;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  rateLimitSensitiveMax: number;
  apiAdminToken: string | null;
  appAccessPassword: string | null;
  productsApiRequireAuth: boolean;
  serverSyncEnabled: boolean;
  snapshotStorage: SnapshotStorageKind;
  snapshotLocalDir: string;
  snapshotIntervalMs: number;
  snapshotAutoRestore: boolean;
  snapshotSigningKey: string | null;
  snapshotGcsBucket: string | null;
  snapshotGcsPrefix: string;
  snapshotS3Bucket: string | null;
  snapshotS3Endpoint: string | null;
  snapshotS3Region: string;
  snapshotS3AccessKeyId: string | null;
  snapshotS3SecretAccessKey: string | null;
  geminiApiKey: string | null;
  geminiModel: string;
  aiRateLimitMax: number;
  aiProxyRequireAuth: boolean;
  aiDailyQuotaMax: number;
  githubIssuesToken: string | null;
  githubIssuesRepo: string | null;
  featureRequestRateLimitMax: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const parsed = ApiConfigSchema.parse(env);
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    databasePath: parsed.DATABASE_PATH,
    staticDir: parsed.STATIC_DIR,
    corsOrigins: parsed.CORS_ORIGINS,
    trustProxy: parsed.TRUST_PROXY,
    trustProxyHops: parsed.TRUST_PROXY_HOPS,
    rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: parsed.RATE_LIMIT_MAX,
    rateLimitSensitiveMax: parsed.RATE_LIMIT_SENSITIVE_MAX,
    apiAdminToken: parsed.API_ADMIN_TOKEN,
    appAccessPassword: parsed.APP_ACCESS_PASSWORD,
    productsApiRequireAuth: parsed.PRODUCTS_API_REQUIRE_AUTH,
    serverSyncEnabled: parsed.SERVER_SYNC_ENABLED,
    snapshotStorage: parsed.SNAPSHOT_STORAGE,
    snapshotLocalDir: parsed.SNAPSHOT_LOCAL_DIR,
    snapshotIntervalMs: parsed.SNAPSHOT_INTERVAL_MS,
    snapshotAutoRestore: parsed.SNAPSHOT_AUTO_RESTORE,
    snapshotSigningKey: parsed.SNAPSHOT_SIGNING_KEY,
    snapshotGcsBucket: parsed.SNAPSHOT_GCS_BUCKET,
    snapshotGcsPrefix: parsed.SNAPSHOT_GCS_PREFIX,
    snapshotS3Bucket: parsed.SNAPSHOT_S3_BUCKET,
    snapshotS3Endpoint: parsed.SNAPSHOT_S3_ENDPOINT,
    snapshotS3Region: parsed.SNAPSHOT_S3_REGION,
    snapshotS3AccessKeyId: parsed.SNAPSHOT_S3_ACCESS_KEY_ID,
    snapshotS3SecretAccessKey: parsed.SNAPSHOT_S3_SECRET_ACCESS_KEY,
    geminiApiKey: parsed.GEMINI_API_KEY,
    geminiModel: parsed.GEMINI_MODEL,
    aiRateLimitMax: parsed.AI_RATE_LIMIT_MAX,
    aiProxyRequireAuth: parsed.AI_PROXY_REQUIRE_AUTH,
    aiDailyQuotaMax: parsed.AI_DAILY_QUOTA_MAX,
    githubIssuesToken: parsed.GITHUB_ISSUES_TOKEN,
    githubIssuesRepo: parsed.GITHUB_ISSUES_REPO,
    featureRequestRateLimitMax: parsed.FEATURE_REQUEST_RATE_LIMIT_MAX,
  };
}
