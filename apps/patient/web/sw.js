/* Samba Health patient shell service worker.
 *
 * `__CACHE_VERSION__` is replaced after `flutter build web` by
 * scripts/stamp-pwa.mjs with a hash of the whole web shell (main.dart.js,
 * bootstrap, boot.js and index.html). Keeping the version in the cache name
 * makes a deploy atomic: a new worker builds a complete new cache before it can
 * take over, then deletes older Samba caches.
 */
'use strict';

var CACHE_PREFIX = 'samba-patient-';
var CACHE_VERSION = '__CACHE_VERSION__';
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
var CORE = [
  './',
  'index.html',
  'manifest.json',
  'flutter_bootstrap.js',
  'main.dart.js',
  'version.json',
  'flutter-fallbacks/roboto/v32/KFOmCnqEu92Fr1Me4GZLCzYlKw.woff2',
  'flutter-fallbacks/notosanssymbols/v43/rP2up3q65FkAtHfwd-eIS2brbDN6gxP34F9jRRCe4W3gfQ8gb_VFRkzrbQ.woff2',
  'flutter-fallbacks/notosans/v37/o-0mIpQlx3QUlC5A4PNB6Ryti20_6n1iPHjcz6L1SoM-jCpoiyD9A99Y41P6zHtY.woff2',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(
        CORE.map(function (url) {
          return new Request(url, { cache: 'reload' });
        })
      );
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      var keys = await caches.keys();
      await Promise.all(
        keys
          .filter(function (key) {
            return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
          })
          .map(function (key) {
            return caches.delete(key);
          })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isPrivatePath(url) {
  return (
    url.pathname.indexOf('/v1/') === 0 ||
    url.pathname.indexOf('/health') === 0 ||
    url.pathname.indexOf('/media/') === 0 ||
    url.pathname.indexOf('/provider/') === 0 ||
    url.pathname.indexOf('/fhir/') === 0
  );
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin || isPrivatePath(url)) return;

  // App navigations: try the network so a deploy is picked up, then fall back
  // to the last complete shell when the patient is offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response.ok) {
            var copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put('index.html', copy);
            });
          }
          return response;
        })
        .catch(function () {
          return caches.match('index.html').then(function (cached) {
            return cached || caches.match('./');
          });
        })
    );
    return;
  }

  // Hashed assets and CanvasKit files are immutable for a given shell. Serve
  // the cached copy immediately and refresh it in the background.
  if (
    url.pathname.indexOf('/assets/') !== -1 ||
    url.pathname.indexOf('/canvaskit/') !== -1 ||
    url.pathname.indexOf('/flutter-fallbacks/') !== -1 ||
    url.pathname.endsWith('/main.dart.js') ||
    url.pathname.endsWith('/flutter_bootstrap.js') ||
    url.pathname.endsWith('/manifest.json') ||
    url.pathname.endsWith('/version.json')
  ) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        var network = fetch(request)
          .then(function (response) {
            if (response.ok) {
              var copy = response.clone();
              caches.open(CACHE_NAME).then(function (cache) {
                cache.put(request, copy);
              });
            }
            return response;
          })
          .catch(function () {
            return cached;
          });
        return cached || network;
      })
    );
  }
});
