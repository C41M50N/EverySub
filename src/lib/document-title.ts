import { isDev } from '@/lib/env';

export function formatDocumentTitle(title: string): string {
  return isDev() ? `(DEV) ${title}` : title;
}
