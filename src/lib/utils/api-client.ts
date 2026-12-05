export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(
    message: string,
    code = 'API_ERROR',
    status = 400,
    details?: unknown
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    credentials: 'same-origin',
  });

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }

  if (payload && payload.success === true && payload.data !== undefined) {
    return payload.data;
  }

  let errorMessage =
    payload?.error?.message ||
    (response.status >= 500
      ? 'Terjadi gangguan pada server. Silakan coba beberapa saat lagi.'
      : 'Permintaan tidak dapat diproses.');

  if (Array.isArray(payload?.error?.details) && payload.error.details.length > 0) {
    const firstIssue = payload.error.details[0] as {
      field?: string;
      message?: string;
    };
    if (firstIssue?.message) {
      errorMessage = firstIssue.field
        ? `${errorMessage} (${firstIssue.field}: ${firstIssue.message})`
        : `${errorMessage} (${firstIssue.message})`;
    }
  }

  throw new ApiClientError(
    errorMessage,
    payload?.error?.code || 'REQUEST_FAILED',
    response.status,
    payload?.error?.details
  );
}

async function compressImageIfNeeded(file: File): Promise<File> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    file.size <= 140 * 1024
  ) {
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar.'));
      el.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.8)
    );
    if (!blob || blob.size >= file.size) return file;

    return new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), {
      type: 'image/webp',
    });
  } catch {
    return file;
  }
}

export async function apiUploadImage(
  file: File,
  folder:
    | 'products'
    | 'transfer-proofs'
    | 'receipt-logos'
    | 'purchase-proofs'
    | 'expense-proofs'
): Promise<{ url: string; pathname: string; contentType: string; size: number }> {
  const preparedFile = await compressImageIfNeeded(file);
  const formData = new FormData();
  formData.append('file', preparedFile);
  formData.append('folder', folder);

  const response = await fetch('/api/internal/uploads', {
    method: 'POST',
    body: formData,
    credentials: 'same-origin',
  });

  let payload: ApiEnvelope<{
    url: string;
    pathname: string;
    contentType: string;
    size: number;
  }> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<{
      url: string;
      pathname: string;
      contentType: string;
      size: number;
    }>;
  } catch {
    payload = null;
  }

  if (payload && payload.success === true && payload.data) {
    return payload.data;
  }

  throw new ApiClientError(
    payload?.error?.message || 'Gagal mengunggah foto.',
    payload?.error?.code || 'UPLOAD_FAILED',
    response.status
  );
}
