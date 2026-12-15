import type { Page } from '@playwright/test';

export function metricCard(page: Page, label: string) {
  return page.locator('[data-slot="card"]', { has: page.getByText(label, { exact: true }) });
}
