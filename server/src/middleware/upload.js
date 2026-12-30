import multer from 'multer';

export const MAX_UPLOAD_MB = 50;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

export default upload;
