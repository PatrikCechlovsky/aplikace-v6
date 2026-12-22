const {test, expect} = require('@playwright/test')

test.beforeEach(async ({context,baseURL}) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
})

test('Přímá cesta modulu bez relace zobrazí přihlášení', async ({page}) => {
  await page.goto('/040-nemovitost')
  await expect(page.locator('.login-panel input[type=email]')).toBeVisible()
  await expect(page.locator('.login-panel input[type=password]')).toHaveCount(1)
})

test('Registrace a reset ověří povinná pole bez odeslání', async ({page}) => {
  await page.goto('/')
  const panel = page.locator('.login-panel')
  await panel.getByText('Registrace',{exact:true}).click()
  await expect(panel.locator('input[type=password]')).toHaveCount(2)
  await panel.locator('button[type=submit]').click()
  await expect(panel.locator('.login-panel__error')).toContainText('povinná pole')
  await panel.getByText('Zapomenuté heslo',{exact:true}).click()
  await expect(panel.locator('input[type=password]')).toHaveCount(0)
  await panel.locator('button[type=submit]').click()
  await expect(panel.locator('.login-panel__error')).toContainText('Zadej e-mail')
})

test('SEC-11.1 odmítnuté přihlášení zachová formulář', async ({page}) => {
  let checked = false
  await page.route('https://test.invalid/auth/v1/token**', async route => {
    checked = route.request().method()==='POST' &&
      route.request().headers().apikey===process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    await route.fulfill({status:400,json:{error:'invalid_grant',error_description:'Invalid login credentials'}})
  })
  await page.goto('/')
  const panel = page.locator('.login-panel')
  await panel.locator('input[type=email]').fill('user@example.invalid')
  await panel.locator('input[type=password]').fill('synthetic-only')
  await panel.locator('button[type=submit]').click()
  await expect(panel.locator('.login-panel__error')).toBeVisible()
  expect(checked).toBe(true)
  await expect(panel.locator('button[type=submit]')).toBeEnabled()
})

test('Čtyři API odmítnou anonymní POST bez přístupu k datům', async ({request}) => {
  for (const [path,data] of [['ares',{ico:'00000000'}],['address-search',{q:'test'}],
    ['place-details',{place_id:'test'}],['subjects/check-duplicates',{ic:'00000001'}]]) {
    const response = await request.post('/api/'+path,{data,maxRedirects:0})
    expect(response.status()).toBe(401)
    expect(response.headers()['cache-control']).toContain('no-store')
  }
})
