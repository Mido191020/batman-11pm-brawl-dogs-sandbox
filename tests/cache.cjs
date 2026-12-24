const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const scope = 'https://example.test/brawl/';
const index = scope + 'index.html';
const handlers = {}, entries = new Map(), deleted = [];
let network, claimed = false, quota = false;
const cache = {
  async addAll(requests) {
    for (const r of requests) entries.set(r.url, new Response('installed'));
  },
  async put(key, value) {
    if (quota) throw Error('storage full');
    entries.set(key, value);
  },
  async match(key) { return entries.get(key)?.clone(); }
};
vm.runInNewContext(fs.readFileSync('sw.js', 'utf8'), {
  URL, Request, Response,
  self: {
    registration: { scope },
    addEventListener(name, fn) { handlers[name] = fn; },
    skipWaiting() {}, clients: { claim() { claimed = true; } }
  },
  caches: { async open() { return cache; }, async delete(key) { deleted.push(key); } },
  fetch: (req, opts) => network(req, opts)
});

function dispatch(name, request) {
  let result;
  const save = p => { result = p; };
  handlers[name]({ request, waitUntil: save, respondWith: save });
  return result;
}
const get = (url, method = 'GET') => dispatch('fetch', new Request(url, { method }));
const offline = async () => { throw Error('disconnected'); };
(async () => {
  await dispatch('install');
  await dispatch('activate');
  assert(claimed);
  assert.deepEqual(deleted, ['batman-11pm-v1']);
  assert.deepEqual([...entries.keys()].sort(), [index, scope + 'manifest.json']);
  network = offline;
  assert.equal(await (await get(scope)).text(), 'installed');
  const invite = scope + '?room=TEST';
  let seen;
  network = async (request, options) => {
    seen = [request.url, options.cache];
    return new Response('fresh');
  };
  assert.equal(await (await get(invite)).text(), 'fresh');
  assert.deepEqual(seen, [invite, 'no-cache']);
  assert.equal(entries.size, 2);
  network = offline;
  assert.equal(await (await get(index + '?v=2')).text(), 'fresh');
  assert.equal(await (await get(scope + 'manifest.json')).text(), 'installed');
  network = async () => new Response(null, { status: 502 });
  assert.equal(await (await get(scope)).text(), 'fresh');
  network = async () => new Response(null, { status: 404 });
  assert.equal((await get(index)).status, 404);
  quota = true;
  network = async () => new Response('live');
  assert.equal(await (await get(index)).text(), 'live');
  network = offline;
  assert.equal(await (await get(scope)).text(), 'fresh');
  entries.clear();
  assert.equal((await get(scope)).status, 503);
  assert.equal(get(scope, 'POST'), undefined);
  for (const url of ['https://other.test/brawl/', scope + 'api', scope + '../index.html']) {
    assert.equal(get(url), undefined);
  }
  console.log('Cache passed: live refresh, shared offline shell, cache isolation, errors and quota');
})().catch(error => { console.error(error); process.exitCode = 1; });
