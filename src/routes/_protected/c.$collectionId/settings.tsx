import { createFileRoute, redirect } from '@tanstack/react-router';

import { validateCollectionSettingsSearch } from '@/features/onboarding/search';

export const Route = createFileRoute('/_protected/c/$collectionId/settings')({
  validateSearch: validateCollectionSettingsSearch,
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: '/settings/collections/$collectionId',
      params: { collectionId: params.collectionId },
      search,
      replace: true,
    });
  },
});
