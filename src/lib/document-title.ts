/** Prefixes page titles with `(DEV)` in development so local tabs are never mistaken for production. */
export function formatDocumentTitle(title: string): string {
  return import.meta.env.DEV ? `(DEV) ${title}` : title;
}
