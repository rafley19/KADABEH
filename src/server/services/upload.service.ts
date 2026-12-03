import { put } from '@vercel/blob';
import { AppError, ValidationError } from '@/lib/utils/errors';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_INLINE_FALLBACK_BYTES = 350 * 1024; // 350 KB fallback if Blob is disabled/unavailable

export type UploadFolder =
  | 'products'
  | 'transfer-proofs'
  | 'receipt-logos'
  | 'purchase-proofs'
  | 'expense-proofs';

function resolveStaticBlobToken(): string | undefined {
  const direct = (process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  if (direct) return direct;

  for (const [key, val] of Object.entries(process.env)) {
    if (key.endsWith('_READ_WRITE_TOKEN') && val && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function hasVercelBlobConfigured(): boolean {
  if ((process.env.BLOB_STORE_ID || '').trim()) return true;
  return Boolean(resolveStaticBlobToken());
}

export async function uploadImageToBlob(input: {
  file: File;
  folder: UploadFolder;
}): Promise<{ url: string; pathname: string; contentType: string; size: number }> {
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

  if (hasVercelBlobConfigured()) {
    try {
      const staticToken = resolveStaticBlobToken();
      const blob = await put(safeName, input.file, {
        access: 'public',
        contentType: mime,
        addRandomSuffix: true,
        ...(staticToken ? { token: staticToken } : {}),
      });

      return {
        url: blob.url,
        pathname: blob.pathname,
        contentType: mime,
        size: input.file.size,
      };
    } catch (blobErr) {
      // Fall through to inline fallback below if image is compact
      if (input.file.size > MAX_INLINE_FALLBACK_BYTES) {
        const msg =
          blobErr instanceof Error ? blobErr.message : 'Vercel Blob gagal.';
        throw new AppError(
          'BLOB_UPLOAD_FAILED',
          `Upload ke Vercel Blob gagal (${msg}). Gunakan gambar lebih kecil atau pastikan koneksi Blob di Vercel aktif.`,
          502
        );
      }
    }
  }

  if (input.file.size > MAX_INLINE_FALLBACK_BYTES) {
    throw new AppError(
      'BLOB_NOT_CONFIGURED',
      'Penyimpanan foto Vercel Blob belum aktif untuk file besar (>350 KB). Kecilkan ukuran gambar atau aktifkan Vercel Blob.',
      503
    );
  }

  // Compact data-URL fallback so product/logo images still save cleanly without Vercel Blob
  const arrayBuffer = await input.file.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  return {
    url: `data:${mime};base64,${base64}`,
    pathname: safeName,
    contentType: mime,
    size: input.file.size,
  };
}
