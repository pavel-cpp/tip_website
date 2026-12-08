import { adminCreds, uniq } from '../support/api'
import { expect, test } from '../support/test'
import { WorkspacePage } from '../support/workspace'

test('statistics show how many tickets are filled and by whom', async ({ admin, signedIn }) => {
  const project = await admin.createProject(uniq('Stats '))
  await admin.uploadImage(project.id)
  await admin.addParticipants(project.id, [
    { name: 'One', phone: '+998901000001' },
    { name: 'Two', phone: '' },
    { name: '', phone: '' },
    { name: '', phone: '' },
  ])
  const page = await signedIn(adminCreds())
  const ws = new WorkspacePage(page)
  await ws.open(project.id)
  await expect(page.getByText(/Заполнено: 2 из 4/)).toBeVisible()

  const phone = (page.viewportSize()?.width ?? 0) < 700
  if (phone) {
    await page.getByRole('button', { name: 'Ещё', exact: false }).last().click()
    await page.getByRole('menuitem', { name: 'Статистика проекта' }).click()
  } else await page.getByRole('button', { name: 'Статистика проекта' }).click()

  const dialog = page.getByRole('dialog', { name: 'Статистика' })
  await expect(dialog.getByRole('img', { name: 'Заполнено 2 из 4' })).toBeVisible()
  await expect(dialog.getByText('50 %').or(dialog.getByText('50%'))).toBeVisible()
  // Nothing is recorded yet: the running day alone already adds up to the filled number.
  await expect(dialog.locator('.stats-col[data-open] b')).toHaveText('2')
  await expect(dialog.locator('.stats-users li')).toHaveCount(1)
  await expect(dialog.locator('.stats-users li b')).toHaveText('2')
})
