// One error shape for the whole API: { error: "human message", code: "MACHINE_CODE" }
const DEFAULT_CODES = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'FILE_TOO_LARGE',
  415: 'UNSUPPORTED_FILE_TYPE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  502: 'UPSTREAM_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

// Adds res.fail(status, message, code?) so controllers never hand-build error bodies.
export function attachFail(req, res, next) {
  res.fail = (status, message, code) =>
    res.status(status).json({ error: message, code: code || DEFAULT_CODES[status] || 'ERROR' });
  next();
}
