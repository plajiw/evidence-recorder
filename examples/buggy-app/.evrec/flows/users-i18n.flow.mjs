/** @type {import('evidence-recorder').Flow} */
export default {
  title: 'Users screen text',
  async run({ page, step, check }) {
    await step('Open Users', async () => {
      await page.goto('/users');
      await page.getByRole('heading', { name: 'Users' }).waitFor();
    });
    await step('Read the table', () => page.getByRole('table').waitFor());
    await check('The users table is visible', page.getByRole('table'));
  },
};
