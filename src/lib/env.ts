// Safe outside Vite (scheduled jobs, Playwright fixtures) where `import.meta.env` is undefined.
export function isDev(): boolean {
  return typeof import.meta.env !== 'undefined' && Boolean(import.meta.env.DEV);
}
