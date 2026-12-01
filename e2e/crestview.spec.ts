import { expect, test, type Page } from '@playwright/test';

const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'CrestviewDemo!2026';

async function signInAs(page: Page, email: string) {
  await page.goto('/login');
  await page.getByRole('button', { name: new RegExp(email, 'i') }).click();
  await expect(page.getByLabel('Work Email')).toHaveValue(email);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/triage-board/);
}

test.describe('Crestview Underwriting Desk E2E', () => {
  test('1. Underwriter verifies CV-2026-4104, releases to batch queue, and confirms in Action Queue', async ({
    page,
  }) => {
    await signInAs(page, 'underwriter@crestviewlife.in');

    // Open CV-2026-4104 from Triage Board
    await page.getByRole('button', { name: /CV-2026-4104/ }).click();
    const drawer = page.getByRole('dialog', { name: /Case Drawer CV-2026-4104/i });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Diagnostic Lab PDF (Apollo)')).toBeVisible();
    await expect(drawer.getByText(/HbA1c Value/)).toBeVisible();
    await expect(
      drawer.getByText('Assistive use only. A qualified human underwriter makes every policy decision.'),
    ).toBeVisible();

    // Desk Assistant helps with the open case
    await page.getByRole('button', { name: 'Desk Assistant' }).click();
    const assistant = page.getByRole('region', { name: 'Desk Assistant' });
    await expect(assistant).toBeVisible();
    await expect(assistant.getByText('Context: CV-2026-4104')).toBeVisible();
    await assistant.getByLabel('Ask Desk Assistant').fill('Why is this blocked?');
    await assistant.getByRole('button', { name: 'Ask' }).click();
    await expect(assistant.getByText(/HbA1c.*Page 1, Line 7/)).toBeVisible();
    await assistant.getByRole('button', { name: 'Close' }).click();

    // Open Verification Gate
    await drawer.getByRole('button', { name: 'Open Verification Gate' }).click();
    const gate = page.getByRole('dialog', { name: 'Verification & Action Gate' });
    await expect(gate).toBeVisible();
    await expect(gate.getByText('Extraction Pass 1 of 3')).toBeVisible();
    await expect(gate.getByText('Unverified — Manual Check Required')).toBeVisible();

    // Step 2: Correct HbA1c against synthetic PDF (5.6) and re-verify
    await gate.getByRole('button', { name: '2. Refine / Nudge' }).click();
    const hba1cRow = gate.getByTestId('lab-edit-row-HbA1c');
    await hba1cRow.getByLabel('Edit HbA1c').fill('5.6');
    await hba1cRow.getByRole('button', { name: /Save & Re-verify/ }).click();

    await expect(gate.getByText(/Re-running checks complete/)).toBeVisible();

    // Step 3: Release to Batch Queue
    await gate.getByRole('button', { name: '3. Release' }).click();
    const releaseBtn = gate.getByRole('button', { name: 'Release to Batch Queue' });
    await expect(releaseBtn).toBeEnabled();
    await releaseBtn.click();

    const confirmDialog = page.getByRole('dialog', { name: 'Confirm Release' });
    await expect(
      confirmDialog.getByText(
        /This queues the action for the nightly Policy Admin batch or the approved messaging vendor/,
      ),
    ).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Confirm Release' }).click();

    await expect(gate.getByText('Action queued for batch processing.')).toBeVisible();
    await gate.getByRole('button', { name: 'Close' }).click();

    // Navigate to Action Queue and verify CV-2026-4104 appears
    await page.getByRole('link', { name: 'Action Queue' }).click();
    await expect(page).toHaveURL(/\/action-queue/);
    await expect(page.getByRole('cell', { name: /CV-2026-4104/ })).toBeVisible();
    await expect(page.getByText('Queued for Nightly Policy Batch').first()).toBeVisible();
  });

  test('2. CUO sees Case Drawer read-only and Verification Gate unavailable', async ({ page }) => {
    await signInAs(page, 'cuo@crestviewlife.in');

    // Action Queue, Rule Lab, Health Desk tabs must not be rendered for CUO
    await expect(page.getByRole('link', { name: 'Action Queue' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Rule Lab' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Audit Ledger' })).toBeVisible();

    await page.getByRole('button', { name: /CV-2026-4101/ }).click();
    const drawer = page.getByRole('dialog', { name: /Case Drawer CV-2026-4101/i });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('View only for your role.')).toBeVisible();
    await expect(drawer.getByText('Verification Gate: Not available for your role')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Open Verification Gate' })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Close' }).first().click();

    // Direct URL to forbidden screen shows "Not available for your role"
    await page.goto('/rule-lab');
    await expect(page.getByText('Not available for your role')).toBeVisible();

    // Sign out cleanly returns to /login without showing "Authentication required"
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText('Sign in')).toBeVisible();
    await expect(page.getByText('Authentication required')).toHaveCount(0);
  });

  test('3. Admin sees Rule Lab save disabled before back-test and outage switch requires confirmation', async ({
    page,
  }) => {
    await signInAs(page, 'admin@crestviewlife.in');

    await page.getByRole('link', { name: 'Rule Lab' }).click();
    await expect(page).toHaveURL(/\/rule-lab/);

    const saveBtn = page.getByRole('button', { name: 'Save version' });
    await expect(saveBtn).toBeDisabled();

    await page.getByRole('button', { name: 'Run back-test set' }).click();
    await expect(page.getByText(/Back-test PASS/)).toBeVisible();
    await expect(saveBtn).toBeEnabled();

    // Health Desk: outage switch requires confirmation dialog
    await page.getByRole('link', { name: 'Health Desk' }).click();
    await expect(page).toHaveURL(/\/health-desk/);
    await expect(page.getByText('Blocked until DPIA approved')).toBeVisible();

    await page.getByRole('button', { name: 'Simulate endpoint outage' }).click();
    const confirmModal = page.getByRole('dialog', { name: 'Confirm Outage Simulation' });
    await expect(confirmModal).toBeVisible();
    await confirmModal.getByRole('button', { name: 'Confirm' }).click();

    await expect(page.getByText(/Fallback to manual PDF queue/)).toBeVisible();
    await expect(page.getByText('Unavailable').first()).toBeVisible();
  });
});
