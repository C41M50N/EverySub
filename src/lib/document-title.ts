export function formatDocumentTitle(title: string): string {
  return import.meta.env.DEV ? `(DEV) ${title}` : title;
}
