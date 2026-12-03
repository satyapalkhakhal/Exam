// infrastructure/storage/storageConfig.ts
// Object-store settings, read from the environment (never system_configs: the
// key can read every resume and project zip). Ported from the CRM, trimmed:
// one private bucket, no local-disk fallback, no public bucket.
//
// STORAGE_ENDPOINT unset → null: storage is not configured, the app still boots
// and the upload/download routes answer 503 STORAGE_NOT_CONFIGURED. Endpoint
// set but anything else missing → refuse to start, naming every missing var.

export interface StorageConfig {
  /** No trailing slash. */
  endpoint: string;
  /** RustFS ignores it; the SigV4 signer requires one. */
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Self-hosted endpoints have no per-bucket DNS, so path style by default. */
  forcePathStyle: boolean;
}

const REQUIRED = ['STORAGE_BUCKET', 'STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY'] as const;

export function resolveStorageConfig(env: Record<string, string | undefined>): StorageConfig | null {
  const endpoint = env.STORAGE_ENDPOINT?.trim().replace(/\/+$/, '') ?? '';
  if (endpoint === '') return null;

  const missing = REQUIRED.filter((k) => (env[k] ?? '').trim() === '');
  if (missing.length > 0) {
    throw new Error(`STORAGE_ENDPOINT is set but these are not: ${missing.join(', ')}.`);
  }
  return {
    endpoint,
    region: env.STORAGE_REGION?.trim() || 'us-east-1',
    bucket: env.STORAGE_BUCKET!.trim(),
    accessKeyId: env.STORAGE_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY!.trim(),
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE?.trim() !== 'false',
  };
}
