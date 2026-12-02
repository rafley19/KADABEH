import { put } from '@vercel/blob';
import { AppError, ValidationError } from '@/lib/utils/errors';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type UploadFolder =
  | 'products'
  | 'transfer-proofs'
  | 'receipt-logos'
  | 'purchase-proofs'
  | 'expense-proofs';

export async function uploadImageToBlob(input: {
  file: File;
  folder: UploadFolder;
}): Promise<{ url: string; pathname: string; contentType: string; size: number }> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new AppError(
      'BLOB_NOT_CONFIGURED',
      'Penyimpanan foto (Vercel Blob) belum diaktifkan. Aktifkan Blob di Tab Storage Vercel lalu redeploy, atau lanjutkan tanpa foto produk.',
      503
    );
  }

  const mime = (input.file.type || '').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new ValidationError(
      'Format file tidak didukung. Gunakan gambar JPG, PNG, atau WebP.'
    );
  }

  if (input.file.size <= 0 || input.file.size > MAX_FILE_SIZE_BYTES) {
    throw new ValidationError('Ukuran gambar maksimal 5 MB.');
  }

  const ext =
    mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const safeName = `${input.folder}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  const blob = await put(safeName, input.file, {
    access: 'public',
    contentType: mime,
    addRandomSuffix: true,
  });

  return {
    url: blob.url,
    pathname: blob.pathname,
    contentType: mime,
    size: input.file.size,
  };
}
