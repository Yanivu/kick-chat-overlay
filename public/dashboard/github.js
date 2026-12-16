// Uploads reward sounds to the streamer's own GitHub repository, which GitHub
// Pages serves as their website. Dashboard only: the key (a fine-grained GitHub
// token) is kept in this browser and sent to api.github.com, never put in an
// OBS link.
(() => {
  const KO = (globalThis.KO ??= {});

  const API = 'https://api.github.com';
  const SOUNDS_DIR = 'features/reward-sounds/sounds';
  const MAX_BYTES = 10 * 1024 * 1024;
  const AUDIO_EXT = /\.(?:mp3|wav|ogg|oga|opus|m4a|aac|webm|flac)$/i;
  const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
  const RELAY_ENV = 'kick-reward-relay'; // set by .github/workflows/deploy-worker.yml

  class GitHubError extends Error {
    constructor(message, status = 0) {
      super(message);
      this.status = status;
    }
  }

  /** owner/repo of the GitHub Pages site this page is on, or null (opened from disk, other hosts). */
  function repoFromLocation(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(url.hostname)?.[1];
    if (!owner) return null;
    const first = url.pathname.split('/').filter(Boolean)[0];
    // A project site lives at /<repo>/…; a user site (repo <owner>.github.io) at the root.
    if (!first || first === 'public' || /\.html?$/i.test(first)) return `${owner}/${owner}.github.io`;
    return `${owner}/${first}`;
  }

  /** The name a file gets on the website, or null if it isn't a sound file. */
  function safeFileName(name) {
    const n = String(name ?? '').split(/[\\/]/).pop()
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f<>:"|?*#%]+/g, '') // control characters, and ones that break paths or links
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '');
    const ext = AUDIO_EXT.exec(n)?.[0];
    if (!ext) return null;
    const base = n.slice(0, -ext.length).trim().slice(0, 100);
    return base ? base + ext.toLowerCase() : null;
  }

  function toBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function explain(status, data) {
    switch (status) {
      case 401: return "GitHub didn't accept the key. It may have expired: make a new one and paste it under \"Upload to your website\".";
      case 403: return "The key isn't allowed to change this repository. When you make the key, pick this repository and set Contents to \"Read and write\".";
      case 404: return 'GitHub found no repository by that name for this key. Check the repository name, and that the key includes it.';
      default: return `GitHub said: ${data?.message || `error ${status}`}`;
    }
  }

  async function api(token, path, { method = 'GET', body } = {}) {
    const headers = { accept: 'application/vnd.github+json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body) headers['content-type'] = 'application/json';
    let res;
    try {
      res = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    } catch (err) {
      throw new GitHubError(`Could not reach GitHub (${err.message}).`);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new GitHubError(explain(res.status, data), res.status);
    return data;
  }

  function checkRepo(repo) {
    if (!REPO_RE.test(String(repo || ''))) throw new GitHubError('Type the repository as owner/name, e.g. you/kick-chat-overlay.');
  }

  /** The repository's details if the key can see it; throws a GitHubError with a plain explanation if not. */
  async function checkAccess({ token, repo }) {
    checkRepo(repo);
    if (!token) throw new GitHubError('Paste your key first.');
    const info = await api(token, `/repos/${repo}`);
    return { name: info.full_name, branch: info.default_branch };
  }

  /** Files in the sounds folder: [{ name, sha }]. The branch defaults to the repository's main branch. */
  async function listSounds({ token, repo, branch }) {
    checkRepo(repo);
    const ref = branch ? `?ref=${encodeURIComponent(branch)}` : '';
    try {
      const items = await api(token, `/repos/${repo}/contents/${SOUNDS_DIR}${ref}`);
      return (Array.isArray(items) ? items : [])
        .filter((i) => i?.type === 'file' && AUDIO_EXT.test(i.name))
        .map((i) => ({ name: String(i.name), sha: String(i.sha) }));
    } catch (err) {
      if (err.status === 404) return []; // no sounds folder yet
      throw err;
    }
  }

  /**
   * Puts a sound file into the repository's sounds folder (on its main branch,
   * the one GitHub Pages publishes). Resolves to { name, branch }, or null if
   * the file existed and confirmReplace(name) said no.
   */
  async function uploadSound({ token, repo, file, confirmReplace = async () => true }) {
    checkRepo(repo);
    if (!token) throw new GitHubError('Set up uploading first: paste a key under "Upload to your website".');
    const name = safeFileName(file?.name);
    if (!name) throw new GitHubError('Pick a sound file (mp3, wav, ogg, m4a, …).');
    if (file.size > MAX_BYTES) throw new GitHubError('That file is over 10 MB. Reward sounds are usually far smaller: try a shorter clip.');
    const { branch } = await checkAccess({ token, repo });
    const existing = (await listSounds({ token, repo, branch })).find((s) => s.name === name);
    if (existing && !(await confirmReplace(name))) return null;
    const content = toBase64(await file.arrayBuffer());
    await api(token, `/repos/${repo}/contents/${SOUNDS_DIR}/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: { message: `${existing ? 'Replace' : 'Add'} reward sound ${name}`, content, branch, ...(existing ? { sha: existing.sha } : {}) },
    });
    return { name, branch };
  }

  /** Resolves true once url answers (the website published the file), false after timeoutMs. */
  async function waitUntilOnline(url, { timeoutMs = 5 * 60 * 1000, everyMs = 5000 } = {}) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      try {
        const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
        if (res.ok) return true;
      } catch { /* not there yet */ }
      if (Date.now() + everyMs > end) return false;
      await new Promise((r) => setTimeout(r, everyMs));
    }
  }

  /**
   * The Kick API relay's address, as the "Deploy worker" workflow recorded it
   * (a deployment to the kick-reward-relay environment), or null. Anyone can
   * read this for a public repository, so no key is sent: the upload key only
   * has Contents permission and would be refused here.
   */
  async function findRelay({ repo }) {
    checkRepo(repo);
    const deployments = await api('', `/repos/${repo}/deployments?environment=${RELAY_ENV}&per_page=5`);
    for (const d of Array.isArray(deployments) ? deployments : []) {
      if (!Number.isInteger(d?.id)) continue;
      const statuses = await api('', `/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
      const s = Array.isArray(statuses) ? statuses[0] : null;
      if (s?.state !== 'success') continue;
      const m = /^(https:\/\/[A-Za-z0-9.-]+(?::\d+)?)\/?$/.exec(String(s.environment_url || ''));
      if (m) return m[1];
    }
    return null;
  }

  KO.github = { SOUNDS_DIR, MAX_BYTES, RELAY_ENV, GitHubError, repoFromLocation, safeFileName, toBase64, checkAccess, listSounds, uploadSound, waitUntilOnline, findRelay };
})();
