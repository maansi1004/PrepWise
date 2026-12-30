import { getSupabaseAdmin } from '../lib/supabase.js';

export async function verifyWithSupabase(token) {
  const { data, error } = await getSupabaseAdmin().auth.getUser(token);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email };
}

// `verify(token)` returns { id, email } or null (invalid / expired). Injectable so tests
// don't need Supabase. A thrown error means the auth service itself failed (-> 500).
export function createAuthMiddleware(verify = verifyWithSupabase) {
  return async (req, res, next) => {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      return res.fail(401, 'Not authenticated');
    }
    try {
      const user = await verify(token);
      if (!user) return res.fail(401, 'Invalid or expired token');
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
