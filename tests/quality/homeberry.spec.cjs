const { test, expect } = require('@playwright/test')
test('Homeberry • veřejný web a ověření dokumentu bez účtu', async ({ page, request }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/homeberry')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText('Přihlásit se →')).toHaveAttribute('href', 'https://aplikace-v6.vercel.app/')
    expect(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.getByText('Jak ověřím PDF?').click()
    await expect(page.getByText(/Vyberte původní PDF/)).toBeVisible()
  }
  await page.getByRole('link', { name: /Ověřit dokument/ }).click()
  await expect(page).toHaveURL(/\/overeni$/)
  await expect(page.getByText(/Naskenujte QR/)).toBeVisible()
  for (const host of ['homeberry.cz', 'www.homeberry.cz']) {
    const response = await request.get('/', { headers: { host } })
    expect(await response.text()).toContain('Jak ověřím PDF?')
  }
})
