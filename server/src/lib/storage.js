import { getSupabaseAdmin } from './supabase.js';

// The bucket must be PRIVATE. Files are only reachable through signed URLs that this API
// issues after checking ownership.
const bucket = () => process.env.SUPABASE_BUCKET || 'resources';
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

export async function uploadFile(buffer, key, mimeType) {
  const { error } = await getSupabaseAdmin().storage
    .from(bucket())
    .upload(key, buffer, { contentType: mimeType, upsert: false });
  if (error) throw error;
  return key;
}

export async function deleteFile(key) {
  if (!key) return;
  const { error } = await getSupabaseAdmin().storage.from(bucket()).remove([key]);
  if (error) throw error;
}

export async function downloadFile(key) {
  const { data, error } = await getSupabaseAdmin().storage.from(bucket()).download(key);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
}

// Batch-sign many keys with one request. Returns Map<key, url>.
export async function signUrls(keys, expiresIn = SIGNED_URL_TTL_SECONDS) {
  if (!keys.length) return new Map();
  const { data, error } = await getSupabaseAdmin().storage.from(bucket()).createSignedUrls(keys, expiresIn);
  if (error) throw error;
  return new Map(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

export async function signUrl(key, expiresIn = SIGNED_URL_TTL_SECONDS) {
  return (await signUrls([key], expiresIn)).get(key) ?? null;
}
