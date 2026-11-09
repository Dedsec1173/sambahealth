(function () {
  'use strict';

  window.addEventListener('flutter-first-frame', function () {
    var el = document.getElementById('loading');
    if (el) el.remove();
  });

  function loadFlutter() {
    var script = document.createElement('script');
    script.src = 'flutter_bootstrap.js';
    script.async = true;
    document.body.appendChild(script);
  }

  // Start the app immediately. The service worker is an enhancement, not a
  // gate: a stale or broken worker must never hold up the current bundle.
  loadFlutter();

  if (!('serviceWorker' in navigator)) return;

  var updateButton = document.getElementById('update');
  var reloading = false;

  function offerUpdate(worker) {
    if (!updateButton || !worker || !navigator.serviceWorker.controller) return;
    updateButton.classList.add('show');
    updateButton.onclick = function () {
      updateButton.classList.remove('show');
      worker.postMessage({ type: 'SKIP_WAITING' });
    };
  }

  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', function () {
    navigator.serviceWorker
      .register('sw.js', { updateViaCache: 'none' })
      .then(function (registration) {
        if (registration.waiting) offerUpdate(registration.waiting);
        registration.addEventListener('updatefound', function () {
          var worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', function () {
            if (worker.state === 'installed') offerUpdate(worker);
          });
        });
        // Check for a new shell on every foreground return, but let the worker
        // decide whether the bytes actually changed.
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') registration.update();
        });
      })
      .catch(function () {
        // Offline first load, private mode or an unsupported browser: the app
        // still runs without the cache.
      });
  });
})();
