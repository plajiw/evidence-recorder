/** @type {import('evidence-recorder').Flow} */
export default {
  title: 'Viewer cannot delete users',
  login: 'viewer',
  network: true,
  async run({ page, step, click, check, net }) {
    await step('Open Users as viewer', async () => {
      await page.goto('/users');
      await page.getByRole('heading', { name: 'Users' }).waitFor();
    });
    const button = page.getByRole('button', { name: 'Delete user' });
    await check('Delete user is hidden for viewers', async () => !(await button.isVisible()));
    await step('Try to delete', () => click(button));
    const res = await net.wait(/\/api\/users\/1$/, (r) => r.method === 'DELETE' && r.status !== null);
    await check('The API refuses the delete (403)', async () => res.status === 403);
  },
};
