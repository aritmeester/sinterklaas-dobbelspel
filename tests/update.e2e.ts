import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { expect, test } from '@playwright/test'

const base = '/sinterklaas-dobbelspel/'
const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
}

test('lets a newer service worker wait throughout play and activates it on request after the finale', async ({ page }) => {
  let deployed = false
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname
      if (!path.startsWith(base)) throw new Error('Outside base path')
      const file = path.slice(base.length) || 'index.html'
      const contents = await readFile(new URL(`../dist/${file}`, import.meta.url))
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'text/plain', 'Cache-Control': 'no-store' })
      response.end(file === 'sw.js' && deployed ? Buffer.concat([contents, Buffer.from('\n/* Second release */\n')]) : contents)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing HTTP test server')
    await page.clock.install()
    await page.goto(`http://127.0.0.1:${address.port}${base}`)
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.reload()
    await page.getByRole('spinbutton', { name: 'Finale (min)' }).fill('1')
    await page.getByRole('button', { name: 'Start het spel' }).click()
    deployed = true
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update())
    const waiting = () => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting))
    await expect.poll(waiting).toBe(true)
    await expect(page.getByRole('button', { name: 'Update laden' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Alles uitgedeeld?' }).click()
    await page.getByRole('button', { name: 'Start ronde 2' }).click()
    await page.getByRole('button', { name: 'Alles uitgepakt?' }).click()
    await page.getByRole('button', { name: 'Start ronde 3' }).click()
    await page.clock.fastForward(60_001)
    await expect(page.getByRole('heading', { name: 'Fijne pakjesavond!' })).toBeVisible()
    const update = page.getByRole('button', { name: 'Update laden' })
    await expect(update).toBeVisible()
    await update.click()
    await expect(page.getByRole('heading', { name: 'Bekijk de finale' })).toBeVisible()
    await expect.poll(waiting).toBe(false)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
