import multer from 'multer';
import { MAX_UPLOAD_MB } from './upload.js';

export function notFound(req, res) {
  res.fail(404, 'Route not found');
}

// Express 5 forwards rejected promises from async handlers here automatically.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.fail(413, `File is too large. Maximum size is ${MAX_UPLOAD_MB}MB.`);
    }
    return res.fail(400, err.message);
  }
  if (err.type === 'entity.parse.failed') return res.fail(400, 'Malformed JSON body');
  if (err.status && err.status < 500) return res.fail(err.status, err.message);

  console.error(err);
  res.fail(500, 'Internal server error');
}
