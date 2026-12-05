import { expect, test } from '@playwright/test';

/*
 * The offline table runs the shared rules engine in the page, so the whole
 * loop (seat, start, spin, see the result) is testable without a server.
 * The socket path is covered by the server's own end-to-end run.
 */

const ROUTE = '/journal/dreidel';

test('plays a round against the house', async ({ page }) => {
	await page.goto(ROUTE);
	await page.getByPlaceholder('e.g. Shane').fill('Tester');
	await page.getByRole('button', { name: 'Spin offline' }).click();

	await expect(page.locator('.player')).toHaveCount(3);
	await expect(page.locator('.player.me .badge', { hasText: 'host' })).toBeVisible();

	await page.getByRole('button', { name: 'Start' }).click();
	await expect(page.locator('.pot .count')).toHaveText('3');
	await expect(page.locator('.player.current.me')).toBeVisible();

	await page.getByRole('button', { name: 'Spin' }).click();
	await expect(page.locator('.result')).toContainText(/You spin (Nun|Gimel|Hey|Shin)/);
	await expect(page.locator('.log li').first()).toContainText(/You spun/);
	// The bots take their turns on their own.
	await expect(page.locator('.result')).toContainText(/Judah spins/, { timeout: 5000 });

	await page.getByRole('button', { name: 'Leave' }).click();
	await expect(page.getByRole('button', { name: 'Open a table' })).toBeVisible();
});

test('refuses to open a table without a name', async ({ page }) => {
	await page.goto(ROUTE);
	await page.getByPlaceholder('e.g. Shane').fill('');
	await page.getByRole('button', { name: 'Open a table' }).click();
	await expect(page.locator('.notice.error')).toContainText('Pick a name');
});
