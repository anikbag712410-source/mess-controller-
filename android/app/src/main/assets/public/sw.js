/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-7e5eb42b'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "81c37ed707d9505cc391b9bf0b226802"
  }, {
    "url": "pwa-512x512.png",
    "revision": "5be9bcc63b4f750d1e9d66564241e0a9"
  }, {
    "url": "pwa-192x192.png",
    "revision": "2204cdd539433f35e0c72bb7b545da65"
  }, {
    "url": "index.html",
    "revision": "8c1eac317b2b085f22bfcee65a2adddb"
  }, {
    "url": "icon.svg",
    "revision": "a9ef61a386b06e90f931dee62670d26f"
  }, {
    "url": "firebase-messaging-sw.js",
    "revision": "9c7a6478a01a4be7042195416499c1b5"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e3e4f7e4a09e20b6445c52d7eb3c5b38"
  }, {
    "url": "assets/web-BxfBnLQO.js",
    "revision": null
  }, {
    "url": "assets/index-DUpyIWkO.css",
    "revision": null
  }, {
    "url": "assets/index-Bt8X2DUk.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e3e4f7e4a09e20b6445c52d7eb3c5b38"
  }, {
    "url": "icon.svg",
    "revision": "a9ef61a386b06e90f931dee62670d26f"
  }, {
    "url": "pwa-192x192.png",
    "revision": "2204cdd539433f35e0c72bb7b545da65"
  }, {
    "url": "pwa-512x512.png",
    "revision": "5be9bcc63b4f750d1e9d66564241e0a9"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "81c37ed707d9505cc391b9bf0b226802"
  }, {
    "url": "manifest.webmanifest",
    "revision": "3b0aa4548341377b741f240134413fbb"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));

}));
