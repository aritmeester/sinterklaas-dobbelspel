import AxeBuilder from '@axe-core/playwright'
import { devices, expect, test, type Page } from '@playwright/test'

const start = (page: Page) => page.getByRole('button', { name: 'Start het spel' }).click()

test('installs its offline application shell and restores play under the Pages base path', async ({ page, context }) => {
  await page.goto('./')
  await start(page)
  await page.getByRole('button', { name: 'Gooi de dobbelsteen' }).click()
  await expect(page.getByText(/GEGOOID · [1-6]/)).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  const manifest = await page.request.get('manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  expect(await manifest.json()).toMatchObject({
    display: 'standalone', scope: '/sinterklaas-dobbelspel/', start_url: '/sinterklaas-dobbelspel/',
    icons: expect.arrayContaining([expect.objectContaining({ purpose: 'maskable' })]),
  })
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Spel hervatten' }).click()
  await expect(page.getByText(/GEGOOID · [1-6]/)).toBeVisible()
  await page.getByRole('button', { name: 'App installeren' }).click()
  await expect(page.getByText('iPhone of iPad:', { exact: true })).toBeVisible()
})

test('handles unavailable screen and speech APIs without blocking gameplay', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', { value: undefined })
    Object.defineProperty(window, 'speechSynthesis', { value: undefined })
  })
  await page.goto('./')
  await start(page)
  await expect(page.getByText('Schermbeveiliging niet beschikbaar')).toBeVisible()
  await page.getByRole('button', { name: 'Lees instructie voor' }).click()
  await expect(page.getByText('Voorlezen is niet beschikbaar', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Instellingen' }).click()
  await page.getByRole('checkbox', { name: 'Scherm aanhouden' }).uncheck()
  await page.getByRole('button', { name: 'Sluiten' }).click()
  await expect(page.getByText('Scherm aanhouden uitgeschakeld')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gooi de dobbelsteen' })).toBeEnabled()
})

test('reports wake-lock acquisition, retains it during pause, reacquires on return and releases at the finale', async ({ page }) => {
  await page.addInitScript(() => {
    let count = 0
    let releases = 0
    Object.defineProperty(window, 'testLocks', { get: () => ({ count, releases }) })
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => {
      count++
      return Object.assign(new EventTarget(), { released: false, release: async () => { releases++ } })
    } } })
  })
  await page.clock.install()
  await page.goto('./')
  await page.getByRole('spinbutton', { name: 'Finale (min)' }).fill('1')
  await start(page)
  await expect(page.getByText('Scherm blijft aan')).toBeVisible()
  const stats = () => page.evaluate(() => Reflect.get(window, 'testLocks'))
  expect(await stats()).toEqual({ count: 1, releases: 0 })
  await page.getByRole('button', { name: 'Alles uitgedeeld?' }).click()
  await page.getByRole('button', { name: 'Start ronde 2' }).click()
  await page.getByRole('button', { name: 'Alles uitgepakt?' }).click()
  await page.getByRole('button', { name: 'Start ronde 3' }).click()
  await page.getByRole('button', { name: 'Pauzeren' }).click()
  await expect(page.getByText('Scherm blijft aan')).toBeVisible()
  expect(await stats()).toEqual({ count: 1, releases: 0 })
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect(page.getByText('Schermbeveiliging niet beschikbaar')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect(page.getByText('Scherm blijft aan')).toBeVisible()
  expect(await stats()).toEqual({ count: 2, releases: 1 })
  await page.getByRole('button', { name: 'Spel hervatten' }).last().click()
  await page.clock.fastForward(60_001)
  await expect(page.getByRole('heading', { name: 'Fijne pakjesavond!' })).toBeVisible()
  await expect.poll(stats).toEqual({ count: 2, releases: 2 })
})

for (const [label, viewport] of Object.entries({
  'smalle telefoon': { width: 320, height: 730 },
  'telefoon liggend': { width: 844, height: 390 },
  'tablet staand': devices['iPad Mini'].viewport,
  'tablet liggend': { width: 1024, height: 768 },
})) {
  test(`supports ${label} without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('./')
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
    await expect(page.getByRole('heading', { name: 'Klaar voor pakjesavond?' })).toBeVisible()
    await fits()
    await page.getByText('Dobbelsteen en spelopties').click()
    await page.getByRole('radio', { name: 'Fysiek' }).check()
    await start(page)
    const die = page.getByRole('button', { name: '6 ogen' })
    const bounds = await die.boundingBox()
    expect(bounds?.height).toBeGreaterThanOrEqual(44)
    expect(bounds?.width).toBeGreaterThanOrEqual(44)
    await die.click()
    await fits()
    await expect(page.getByRole('button', { name: 'Uitgevoerd' })).toBeVisible()
  })
}

test('passes automated accessibility checks for setup and a targeted instruction', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  const analyze = async () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect((await analyze()).violations).toEqual([])
  await page.getByText('Dobbelsteen en spelopties').click()
  await page.getByRole('radio', { name: 'Fysiek' }).check()
  await start(page)
  await page.getByRole('button', { name: '2 ogen' }).click()
  expect((await analyze()).violations).toEqual([])
})
