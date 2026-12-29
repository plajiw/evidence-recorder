/** @type {import('evidence-recorder').Flow} */
export default {
  title: 'Save a new order',
  network: true,
  async run({ page, step, click, type, check, highlight, net }) {
    await step('Open Orders', async () => {
      await page.goto('/orders');
      await page.getByRole('heading', { name: 'Orders' }).waitFor();
    });
    await step('Fill in the customer', () => type(page.getByPlaceholder('Customer name'), 'Initech'));
    await step('Save the order', () => click(page.getByRole('button', { name: 'Save' })));
    const res = await net.wait(/\/api\/orders$/, (r) => r.method === 'POST' && r.status !== null);
    if (res.status >= 500) await highlight(page.getByRole('status'), `API answered ${res.status}`, { tone: 'error', when: async () => res.status >= 500 });
    await check('The API creates the order (201)', async () => res.status === 201);
  },
};
