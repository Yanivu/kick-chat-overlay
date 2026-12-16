// Uploading reward sounds to the streamer's GitHub repository (public/dashboard/github.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/dashboard/github.js';

const gh = globalThis.KO.github;

/** Fake fetch: answers by "METHOD path" and records every call. */
function fakeGitHub(routes) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${String(url).replace('https://api.github.com', '')}`;
    calls.push({ key, opts });
    const route = routes[key] ?? routes[key.replace(/\?.*$/, '')];
    const [status, body] = typeof route === 'function' ? route(opts) : route || [404, { message: 'Not Found' }];
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { calls, restore: () => { globalThis.fetch = realFetch; } };
}

const file = (name, bytes = [1, 2, 3]) => new File([new Uint8Array(bytes)], name, { type: 'audio/mpeg' });

test('github: finds the repository from the website address', () => {
  assert.equal(gh.repoFromLocation('https://yanivu.github.io/kick-chat-overlay/public/dashboard/index.html'), 'yanivu/kick-chat-overlay');
  assert.equal(gh.repoFromLocation('https://me.github.io/public/dashboard/index.html'), 'me/me.github.io');
  assert.equal(gh.repoFromLocation('file:///C:/overlay/public/dashboard/index.html'), null);
  assert.equal(gh.repoFromLocation('https://example.com/kick/public/dashboard/'), null);
});

test('github: uploaded files get safe names', () => {
  assert.equal(gh.safeFileName('C:\\fakepath\\Air Horn.MP3'), 'Air Horn.mp3');
  assert.equal(gh.safeFileName('צפצוף #1?.wav'), 'צפצוף 1.wav');
  assert.equal(gh.safeFileName('../../.evil.mp3'), 'evil.mp3');
  assert.equal(gh.safeFileName('notes.txt'), null);
  assert.equal(gh.safeFileName('.mp3'), null);
});

test('github: base64 matches Node', () => {
  const bytes = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) % 256);
  assert.equal(gh.toBase64(bytes.buffer), Buffer.from(bytes).toString('base64'));
});

test('github: uploads a new sound to the main branch', async () => {
  const api = fakeGitHub({
    'GET /repos/me/overlay': [200, { full_name: 'me/overlay', default_branch: 'main' }],
    'GET /repos/me/overlay/contents/features/reward-sounds/sounds': [200, [{ type: 'file', name: 'ding.wav', sha: 'aaa' }, { type: 'file', name: 'README.txt', sha: 'bbb' }]],
    'PUT /repos/me/overlay/contents/features/reward-sounds/sounds/Air%20Horn.mp3': [201, {}],
  });
  try {
    const done = await gh.uploadSound({ token: 'tok', repo: 'me/overlay', file: file('Air Horn.mp3') });
    assert.deepEqual(done, { name: 'Air Horn.mp3', branch: 'main' });
    const put = api.calls.at(-1);
    assert.equal(put.opts.headers.authorization, 'Bearer tok');
    assert.deepEqual(JSON.parse(put.opts.body), { message: 'Add reward sound Air Horn.mp3', content: 'AQID', branch: 'main' });
  } finally {
    api.restore();
  }
});

test('github: replacing a sound asks first and sends its sha', async () => {
  const routes = {
    'GET /repos/me/overlay': [200, { full_name: 'me/overlay', default_branch: 'live' }],
    'GET /repos/me/overlay/contents/features/reward-sounds/sounds': [200, [{ type: 'file', name: 'ding.wav', sha: 'old' }]],
    'PUT /repos/me/overlay/contents/features/reward-sounds/sounds/ding.wav': [200, {}],
  };
  let api = fakeGitHub(routes);
  try {
    assert.equal(await gh.uploadSound({ token: 't', repo: 'me/overlay', file: file('ding.wav'), confirmReplace: async () => false }), null);
    assert.ok(!api.calls.some((c) => c.key.startsWith('PUT')), 'kept the old one');
  } finally {
    api.restore();
  }
  api = fakeGitHub(routes);
  try {
    await gh.uploadSound({ token: 't', repo: 'me/overlay', file: file('ding.wav'), confirmReplace: async () => true });
    const body = JSON.parse(api.calls.at(-1).opts.body);
    assert.equal(body.sha, 'old');
    assert.equal(body.branch, 'live');
    assert.match(body.message, /^Replace/);
  } finally {
    api.restore();
  }
});

test('github: problems come back as plain explanations', async () => {
  const api = fakeGitHub({ 'GET /repos/me/overlay': [401, { message: 'Bad credentials' }] });
  try {
    await assert.rejects(gh.uploadSound({ token: 'old', repo: 'me/overlay', file: file('a.mp3') }), /expired/);
    await assert.rejects(gh.uploadSound({ token: 't', repo: 'not a repo', file: file('a.mp3') }), /owner\/name/);
    await assert.rejects(gh.uploadSound({ token: '', repo: 'me/overlay', file: file('a.mp3') }), /paste a key/);
    await assert.rejects(gh.uploadSound({ token: 't', repo: 'me/overlay', file: file('a.txt') }), /sound file/);
    await assert.rejects(gh.uploadSound({ token: 't', repo: 'me/overlay', file: { name: 'big.mp3', size: gh.MAX_BYTES + 1 } }), /over 10 MB/);
  } finally {
    api.restore();
  }
});

test('github: lists only sound files, and an empty list without a sounds folder', async () => {
  let api = fakeGitHub({ 'GET /repos/me/overlay/contents/features/reward-sounds/sounds': [200, [{ type: 'file', name: 'a.mp3', sha: '1' }, { type: 'dir', name: 'x.mp3', sha: '2' }, { type: 'file', name: 'README.txt', sha: '3' }]] });
  try {
    assert.deepEqual(await gh.listSounds({ token: '', repo: 'me/overlay' }), [{ name: 'a.mp3', sha: '1' }]);
    assert.equal(api.calls[0].opts.headers.authorization, undefined, 'no key needed to read a public repository');
  } finally {
    api.restore();
  }
  api = fakeGitHub({});
  try {
    assert.deepEqual(await gh.listSounds({ token: 't', repo: 'me/overlay' }), []);
  } finally {
    api.restore();
  }
});

test('github: waits until the website serves the new file', async () => {
  let tries = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    assert.equal(opts.method, 'HEAD');
    assert.match(url, /\?v=\d+$/, 'skips cached "not found" answers');
    return { ok: ++tries >= 3 };
  };
  try {
    assert.equal(await gh.waitUntilOnline('https://me.github.io/o/a.mp3', { everyMs: 1, timeoutMs: 1000 }), true);
    assert.equal(tries, 3);
    tries = -1000;
    assert.equal(await gh.waitUntilOnline('https://me.github.io/o/a.mp3', { everyMs: 5, timeoutMs: 20 }), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("github: finds the Kick API relay's address from the deploy workflow, without a key", async () => {
  const list = '/repos/me/overlay/deployments?environment=kick-reward-relay&per_page=5';
  const api = fakeGitHub({
    [`GET ${list}`]: [200, [{ id: 3 }, { id: 2 }, { id: 1 }]],
    'GET /repos/me/overlay/deployments/3/statuses?per_page=1': [200, [{ state: 'failure', environment_url: 'https://broken.me.workers.dev' }]],
    'GET /repos/me/overlay/deployments/2/statuses?per_page=1': [200, [{ state: 'success', environment_url: 'https://kick-reward-relay.me.workers.dev/' }]],
  });
  try {
    assert.equal(await gh.findRelay({ repo: 'me/overlay' }), 'https://kick-reward-relay.me.workers.dev');
    assert.deepEqual(api.calls.map((c) => c.key), [
      `GET ${list}`,
      'GET /repos/me/overlay/deployments/3/statuses?per_page=1',
      'GET /repos/me/overlay/deployments/2/statuses?per_page=1',
    ]);
    assert.ok(api.calls.every((c) => !c.opts.headers?.authorization), 'no key is sent');
  } finally {
    api.restore();
  }
});

test('github: no usable relay address means null', async () => {
  const cases = [
    [],
    [{ state: 'in_progress', environment_url: 'https://a.workers.dev' }],
    [{ state: 'success', environment_url: '' }],
    [{ state: 'success', environment_url: 'http://a.workers.dev' }],
    [{ state: 'success', environment_url: 'https://a.workers.dev/some/path' }],
    [{ state: 'success', environment_url: 'javascript:alert(1)' }],
  ];
  for (const statuses of cases) {
    const api = fakeGitHub({
      'GET /repos/me/overlay/deployments': [200, [{ id: 1 }]],
      'GET /repos/me/overlay/deployments/1/statuses': [200, statuses],
    });
    try {
      assert.equal(await gh.findRelay({ repo: 'me/overlay' }), null, JSON.stringify(statuses));
    } finally {
      api.restore();
    }
  }
  const none = fakeGitHub({ 'GET /repos/me/overlay/deployments': [200, []] });
  try {
    assert.equal(await gh.findRelay({ repo: 'me/overlay' }), null);
  } finally {
    none.restore();
  }
  await assert.rejects(gh.findRelay({ repo: 'not a repo' }), gh.GitHubError);
});
