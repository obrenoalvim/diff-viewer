import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.test';
const CACHE = 'text-diff-viewer-v2';

const href = (key) => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;

function fakeCaches() {
  const stores = new Map();
  const cacheOf = (map) => ({
    match: async (key) => map.get(href(key))?.clone(),
    put: async (key, res) => {
      map.set(href(key), res);
    },
    delete: async (key) => map.delete(href(key)),
    keys: async () => [...map.keys()].map((url) => ({ url })),
  });
  return {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return cacheOf(stores.get(name));
    },
  };
}

function fakeNetwork(routes) {
  const net = { routes, down: false, calls: [] };
  net.fetch = async (input) => {
    const { pathname } = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
    net.calls.push(pathname);
    if (net.down) throw new TypeError('offline');
    const [status, body] = net.routes[pathname] ?? [404, 'not found'];
    return new Response(body, { status });
  };
  return net;
}

function loadWorker(net, caches) {
  const listeners = {};
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(SOURCE, { self, caches, fetch: net.fetch, URL, Response });
  return listeners;
}

function dispatch(listeners, type, request) {
  const work = [];
  const event = {
    request,
    waitUntil: (promise) => work.push(promise),
    respondWith: (promise) => {
      event.response = promise;
    },
  };
  listeners[type](event);
  return { event, work };
}

const get = (path) => ({ url: href(path), method: 'GET', mode: 'no-cors' });
const navigation = { url: href('/'), method: 'GET', mode: 'navigate' };

const page = (files) =>
  `<html><head>${files
    .map((f) => (f.endsWith('.js') ? `<script src="/_next/static/${f}"></script>` : `<link href="/_next/static/${f}">`))
    .join('')}</head></html>`;

async function install(listeners) {
  const { work } = dispatch(listeners, 'install');
  await Promise.all(work);
}

async function pathsOf(caches) {
  const cache = await caches.open(CACHE);
  return (await cache.keys()).map((req) => new URL(req.url).pathname).sort();
}

test('after a deploy the navigation returns the new page and drops the old assets', async () => {
  const net = fakeNetwork({
    '/': [200, page(['old.js'])],
    '/_next/static/old.js': [200, 'old'],
    '/manifest.json': [200, '{}'],
  });
  const caches = fakeCaches();
  const listeners = loadWorker(net, caches);
  await install(listeners);

  net.routes['/'] = [200, page(['new.js'])];
  net.routes['/_next/static/new.js'] = [200, 'new'];
  const { event, work } = dispatch(listeners, 'fetch', navigation);
  const res = await event.response;
  await Promise.all(work);

  assert.equal(await res.text(), page(['new.js']));
  assert.deepEqual(await pathsOf(caches), ['/', '/_next/static/new.js', '/manifest.json']);
});

test('with the network down the navigation returns the stored page and its scripts', async () => {
  const net = fakeNetwork({
    '/': [200, page(['a.js'])],
    '/_next/static/a.js': [200, 'script a'],
  });
  const caches = fakeCaches();
  const listeners = loadWorker(net, caches);
  await install(listeners);

  net.down = true;
  const { event } = dispatch(listeners, 'fetch', navigation);
  assert.equal(await (await event.response).text(), page(['a.js']));

  const asset = dispatch(listeners, 'fetch', get('/_next/static/a.js')).event;
  assert.equal(await (await asset.response).text(), 'script a');
});

test('a 500 from the server is returned and not stored', async () => {
  const net = fakeNetwork({ '/': [200, page(['a.js'])], '/_next/static/a.js': [200, 'a'] });
  const caches = fakeCaches();
  const listeners = loadWorker(net, caches);
  await install(listeners);

  net.routes['/'] = [500, 'boom'];
  const { event } = dispatch(listeners, 'fetch', navigation);
  const res = await event.response;

  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'boom');
  const cache = await caches.open(CACHE);
  assert.equal(await (await cache.match('/')).text(), page(['a.js']));
});

test('opening a text file does not replace the stored page', async () => {
  const net = fakeNetwork({ '/': [200, page([])], '/llms.txt': [200, 'plain text'] });
  const caches = fakeCaches();
  const listeners = loadWorker(net, caches);
  await install(listeners);

  const { event } = dispatch(listeners, 'fetch', { ...navigation, url: href('/llms.txt') });
  assert.equal(await (await event.response).text(), 'plain text');
  const cache = await caches.open(CACHE);
  assert.equal(await (await cache.match('/')).text(), page([]));
});

test('POST and other origins are not handled', async () => {
  const caches = fakeCaches();
  const listeners = loadWorker(fakeNetwork({}), caches);
  const requests = [
    { url: href('/api'), method: 'POST', mode: 'cors' },
    { url: 'https://cdn.test/lib.js', method: 'GET', mode: 'no-cors' },
  ];
  for (const request of requests) {
    assert.equal(dispatch(listeners, 'fetch', request).event.response, undefined);
  }
});

test('install stores the page, its scripts, styles, fonts and the manifest', async () => {
  const net = fakeNetwork({
    '/': [200, page(['a.js', 'b.css', 'f.woff2'])],
    '/_next/static/a.js': [200, 'a'],
    '/_next/static/b.css': [200, 'b'],
    '/_next/static/f.woff2': [200, 'f'],
    '/manifest.json': [200, '{}'],
  });
  const caches = fakeCaches();
  await install(loadWorker(net, caches));

  assert.deepEqual(await pathsOf(caches), [
    '/',
    '/_next/static/a.js',
    '/_next/static/b.css',
    '/_next/static/f.woff2',
    '/manifest.json',
  ]);
});

test('one missing asset does not break the install', async () => {
  const net = fakeNetwork({
    '/': [200, page(['a.js', 'gone.js'])],
    '/_next/static/a.js': [200, 'a'],
  });
  const caches = fakeCaches();
  await install(loadWorker(net, caches));

  assert.ok((await pathsOf(caches)).includes('/_next/static/a.js'));
  assert.ok(!(await pathsOf(caches)).includes('/_next/static/gone.js'));
});

test('a failed page makes the install fail', async () => {
  const net = fakeNetwork({ '/': [500, 'boom'] });
  const { work } = dispatch(loadWorker(net, fakeCaches()), 'install');
  await assert.rejects(Promise.all(work));
});

test('activate removes the v1 cache and keeps caches of other names', async () => {
  const caches = fakeCaches();
  await caches.open('text-diff-viewer-v1');
  await caches.open('other-app');
  await install(loadWorker(fakeNetwork({ '/': [200, page([])] }), caches));

  const { work } = dispatch(loadWorker(fakeNetwork({}), caches), 'activate');
  await Promise.all(work);

  assert.deepEqual((await caches.keys()).sort(), ['other-app', CACHE]);
});
