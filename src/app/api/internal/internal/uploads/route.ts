import { requireAuthSession } from '@/lib/permissions/rbac';
import { ForbiddenError, ValidationError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  uploadImageToBlob,
  type UploadFolder,
} from '@/server/services/upload.service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const session = await requireAuthSession();
    const formData = await request.formData();
    const file = formData.get('file');
    const folderRaw = String(formData.get('folder') || 'products');

    if (!(file instanceof File)) {
      throw new ValidationError('File gambar wajib dipilih.');
    }

    let folder: UploadFolder;
    if (folderRaw === 'transfer-proofs') {
      folder = 'transfer-proofs';
    } else if (
      folderRaw === 'products' ||
      folderRaw === 'receipt-logos' ||
      folderRaw === 'purchase-proofs' ||
      folderRaw === 'expense-proofs'
    ) {
      if (session.sessionKind !== 'owner_full') {
        throw new ForbiddenError(
          'Hanya Owner yang dapat mengunggah dokumen manajemen atau foto produk.'
        );
      }
      folder = folderRaw;
    } else {
      throw new ValidationError('Folder upload tidak valid.');
    }

    const uploaded = await uploadImageToBlob({ file, folder });
    return okResponse(uploaded, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
