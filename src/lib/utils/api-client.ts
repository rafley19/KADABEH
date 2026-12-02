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

  const errorMessage =
    payload?.error?.message ||
    (response.status >= 500
      ? 'Terjadi gangguan pada server. Silakan coba beberapa saat lagi.'
      : 'Permintaan tidak dapat diproses.');

  throw new ApiClientError(
    errorMessage,
    payload?.error?.code || 'REQUEST_FAILED',
    response.status,
    payload?.error?.details
  );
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
  const formData = new FormData();
  formData.append('file', file);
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
