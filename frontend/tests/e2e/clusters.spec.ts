import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// These tests assume a running dev stack (backend + frontend + Proxmox mock)
// Run with: npm run test:e2e

test.describe('Cluster management', () => {
  test.beforeEach(async ({ page }) => {
    // Log in before each test
    await page.goto('/login');
    await page.fill('#username', 'admin');
    await page.fill('#password', 'admin-password');
    await page.click('button[type="submit"]');
    await page.waitForURL('/clusters');
  });

  test('shows clusters list page', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Clusters' })).toBeVisible();
    await expect(page.getByText('Add Cluster')).toBeVisible();
  });

  test('can open add cluster dialog', async ({ page }) => {
    await page.click('text=Add Cluster');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Add Proxmox Cluster')).toBeVisible();
  });

  test('add cluster form validates required fields', async ({ page }) => {
    await page.click('text=Add Cluster');
    // Click submit without filling
    await page.click('button:has-text("Add Cluster")');
    await expect(page.getByText('Name required')).toBeVisible();
  });

  test('cluster detail page shows tabs', async ({ page }) => {
    // Navigate directly if cluster exists
    const response = await page.request.get('/api/v1/clusters');
    const json = await response.json();
    if (json.data.length === 0) test.skip();

    const clusterId = json.data[0].id;
    await page.goto(`/clusters/${clusterId}`);
    await expect(page.getByRole('button', { name: 'overview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'nodes' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'vms' })).toBeVisible();
  });

  test('navigating to nodes tab shows node table', async ({ page }) => {
    const response = await page.request.get('/api/v1/clusters');
    const json = await response.json();
    if (json.data.length === 0) test.skip();

    const clusterId = json.data[0].id;
    await page.goto(`/clusters/${clusterId}?tab=nodes`);
    await expect(page.getByText('Node')).toBeVisible();
    await expect(page.getByText('Status')).toBeVisible();
  });

  test('page has no accessibility violations', async ({ page }) => {
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
