process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/prepall_test';
process.env.GEMINI_API_KEY = 'test-key';
process.env.SUPABASE_BUCKET = 'resources';
