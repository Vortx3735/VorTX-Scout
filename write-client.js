// Browser side of the password-checked write system. Load this as a plain
// <script src="write-client.js"></script> ABOVE the Firebase module script.
//
// It does two things without touching the rest of the app:
//  1. Remembers (in memory only, never stored) any password that
//     /api/check-password confirms as valid.
//  2. Replaces set, push and remove on window._firebase with versions that
//     send the write to /api/write along with the best password the page
//     currently holds. Reads (get, onValue) still go straight to Firebase.
(function () {
  'use strict';

  var passwords = {};          // { scout, admin, superadmin }, memory only
  var checking = [];           // password checks whose result is still being read

  // 1. Capture passwords the server has just accepted.
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var p = realFetch(input, init);
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (url.indexOf('/api/check-password') !== -1 && init && init.body) {
        var sent = JSON.parse(init.body);
        var capture = p.then(function (res) { return res.clone().json(); })
          .then(function (data) {
            if (data && data.valid && sent.type && typeof sent.password === 'string') {
              passwords[sent.type] = sent.password;
            }
          })
          .catch(function () {})
          .then(function () { checking = checking.filter(function (c) { return c !== capture; }); });
        checking.push(capture);
      }
    } catch (e) { /* never break the app's own request */ }
    return p;
  };

  // Highest tier the page is currently entitled to use. The app's own
  // adminUnlocked and superAdminUnlocked flags decide whether an admin
  // password still counts after the user presses Lock.
  function currentAuth() {
    var superOn = typeof superAdminUnlocked !== 'undefined' && superAdminUnlocked;
    var adminOn = typeof adminUnlocked !== 'undefined' && adminUnlocked;
    if (superOn && passwords.superadmin) return { type: 'superadmin', password: passwords.superadmin };
    if (adminOn && passwords.admin) return { type: 'admin', password: passwords.admin };
    if (passwords.scout) return { type: 'scout', password: passwords.scout };
    return null;
  }

  // Firebase ref.toString() is "https://<db-host>/<path>".
  function pathOf(ref) {
    return decodeURIComponent(new URL(ref.toString()).pathname.replace(/^\//, ''));
  }

  async function send(op, ref, value) {
    // The app submits right after its password check returns, which can be
    // before the shim has finished reading the same reply. Wait for it.
    await Promise.all(checking.slice());
    var auth = currentAuth();
    if (!auth) throw new Error('Not signed in: enter the scout password first.');
    var res = await realFetch('/api/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: op, path: pathOf(ref), value: value, auth: auth })
    });
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      var err = new Error(data.error || ('Write failed (' + res.status + ')'));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  var wrapped = {
    set:    function (ref, value) { return send('set', ref, value === undefined ? null : value); },
    push:   function (ref, value) { return send('push', ref, value).then(function (d) { return { key: d.key }; }); },
    remove: function (ref)        { return send('remove', ref); }
  };

  // 2. Patch window._firebase the moment the module script assigns it.
  var current;
  Object.defineProperty(window, '_firebase', {
    configurable: true,
    get: function () { return current; },
    set: function (v) { current = v ? Object.assign({}, v, wrapped) : v; }
  });

  // Exposed for tests only.
  window.__writeClient = { wrapped: wrapped, currentAuth: currentAuth };
})();
