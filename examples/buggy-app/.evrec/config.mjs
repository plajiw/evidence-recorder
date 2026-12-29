// evrec config for the buggy demo app. Local demo accounts only.
/** @type {import('evidence-recorder').Config} */
export default {
  baseURL: 'http://127.0.0.1:4790', // the tests override it with --base
  loginUrl: '/login',
  defaultUser: 'demo',
  users: {
    demo: { email: 'demo@example.com', password: 'demo-pass' },
    viewer: { email: 'viewer@example.com', password: 'viewer-pass' },
  },
  versionUrl: '/version',
  notes: 'Start with: node server.js --port 4790. Planted bugs: orders save 500, raw i18n key on /users, endless spinner on /settings, exception on /broken, viewer sees Delete user but the API refuses.',
};
