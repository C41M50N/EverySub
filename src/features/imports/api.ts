import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';

import { requireAuthMiddleware } from '@/features/auth/middleware';
import { getMySmartImportStatus, runMySmartImport, type SmartImportResponse } from '@/features/imports/server';
import { withUserFacingErrors } from '@/lib/errors';

function parseSmartImportFormData(data: FormData) {
  if (!(data instanceof FormData)) {
    throw new Error('Expected form data');
  }

  const collectionId = data.get('collectionId');
  const files = data.getAll('files');

  if (typeof collectionId !== 'string' || collectionId === '') {
    throw new Error('Collection is required');
  }

  if (!files.every((file): file is File => file instanceof File)) {
    throw new Error('Expected files');
  }

  return { collectionId, files };
}

export const getSmartImportStatus = createServerFn({ method: 'GET' })
  .middleware([requireAuthMiddleware])
  .handler(async ({ context: { auth } }) => getMySmartImportStatus(auth.userId));

// Return expected failures as data rather than throwing so the client can distinguish server messages from proxy or platform error pages.
export const smartImport = createServerFn({ method: 'POST' })
  .middleware([requireAuthMiddleware])
  .validator(parseSmartImportFormData)
  .handler(async ({ context: { auth }, data }): Promise<SmartImportResponse> => {
    const { signal } = getRequest();

    try {
      const { candidates } = await withUserFacingErrors('Smart import failed. Try again.', () =>
        runMySmartImport({
          userId: auth.userId,
          collectionId: data.collectionId,
          files: data.files,
          abortSignal: signal,
        }),
      );

      return { status: 'succeeded', candidates };
    } catch (error) {
      return { status: 'failed', message: error instanceof Error ? error.message : 'Smart import failed. Try again.' };
    }
  });
