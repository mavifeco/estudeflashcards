// public/register-sw.js
// Registro do Service Worker fora do HTML (compatível com CSP sem inline script).
// Em localhost, remove registros e caches antigos para evitar conteúdo obsoleto no dev.

/* global navigator, location, window, caches */

(function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;

  var isLocalhost = location.hostname === "localhost" || location.hostname === "127.0.0.1";

  if (isLocalhost) {
    navigator.serviceWorker.getRegistrations().then(function (registrations) {
      registrations.forEach(function (registration) {
        registration.unregister();
      });
    }).catch(function () {});

    if (window.caches) {
      caches.keys().then(function (keys) {
        keys.forEach(function (key) {
          caches.delete(key);
        });
      }).catch(function () {});
    }
    return;
  }

  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  });
})();
