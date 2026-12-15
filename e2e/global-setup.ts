// Intentionally skips truncation: each e2e test seeds its own user so tests
// can run in parallel.
export { setup as default } from '@/test/db-global-setup';
