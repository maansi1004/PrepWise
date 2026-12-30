// In-memory stand-in for src/lib/storage.js (Supabase Storage).
export const files = new Map();
export const calls = { uploads: [], deletes: [], downloads: [] };
export const failures = { upload: false, download: false, delete: false, sign: false };
export const SIGNED_URL_TTL_SECONDS = 3600;

export function resetStorage() {
  files.clear();
  calls.uploads.length = 0;
  calls.deletes.length = 0;
  calls.downloads.length = 0;
  failures.upload = false;
  failures.download = false;
  failures.delete = false;
  failures.sign = false;
}

export async function uploadFile(buffer, key, mimeType) {
  if (failures.upload) throw new Error('simulated storage outage');
  files.set(key, { buffer, mimeType });
  calls.uploads.push(key);
  return key;
}

export async function signUrls(keys) {
  if (failures.sign) throw new Error('simulated signing failure');
  return new Map(keys.map((k) => [k, `https://test.supabase.co/storage/v1/object/sign/resources/${k}?token=signed`]));
}

export async function signUrl(key) {
  return (await signUrls([key])).get(key);
}

export async function deleteFile(key) {
  calls.deletes.push(key);
  if (failures.delete) throw new Error('simulated storage delete failure');
  files.delete(key);
}

export async function downloadFile(key) {
  calls.downloads.push(key);
  if (failures.download || !files.has(key)) throw new Error('not found');
  return files.get(key).buffer;
}
