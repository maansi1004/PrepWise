import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Null when env vars are missing so the app can show a setup message instead of a blank page.
export const supabase = url && key ? createClient(url, key) : null;
export const supabaseConfigured = Boolean(supabase);
