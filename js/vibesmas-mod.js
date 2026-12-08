// VibesByVince — Vibesmas mod page (/vibesmas/mod). Mods sign in with the
// code Vince gave them and can only enter scores. The code is remembered on
// this device until they log out.

(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = 'vbv-vibesmas-mod';
  const ERRORS = {
    bad_code: "That code doesn't work. Check it, or ask Vince for a new one.",
    too_many_tries: 'Too many wrong codes. Wait 15 minutes and try again.',
    codes_ended: 'The tournament is over, so mod codes are switched off. Thanks for helping!',
    final: 'Results are final, so scores are locked.',
    duplicate_placement: 'Two duos have the same place. Fix it before publishing.',
    too_many_winners: 'More duos are in 1st than this game has storm circles. Fix the places or change Storm circles.',
    bad_circles: 'Storm circles must be 1 to 4.',
    no_scores: "This game doesn't have any scores yet.",
    duo_gone: "This duo isn't in the tournament anymore.",
    bad_origin: 'That request was blocked. Reload the page and try again.',
  };
  let code = null;
  let editor = null;
  const remember = (v) => {
    try {
      if (v) localStorage.setItem(KEY, v);
      else localStorage.removeItem(KEY);
    } catch {}
  };

  async function api(path, body) {
    const res = await fetch(`/api/vibesmas/mod/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-mod-code': code, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (data.error === 'bad_code' || data.error === 'codes_ended') showLogin(ERRORS[data.error]);
    const err = new Error(ERRORS[data.error] || 'Something went wrong. Try again.');
    err.code = data.error;
    err.data = data;
    throw err;
  }

  function showLogin(message) {
    if (editor) editor.stop();
    remember(null);
    $('login').hidden = false;
    $('scores').hidden = true;
    $('logout').hidden = true;
    $('who').textContent = '';
    $('login-error').textContent = message || '';
    $('login-error').hidden = !message;
  }

  async function login(value) {
    code = value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    $('login-btn').disabled = true;
    try {
      const me = await api('login', {});
      remember(code);
      $('code').value = '';
      $('login').hidden = true;
      $('scores').hidden = false;
      $('logout').hidden = false;
      $('who').textContent = `Signed in as ${me.name}`;
      if (!editor) editor = window.vibesmasScores($('scores'), api);
      editor.start();
    } catch (err) {
      $('login').hidden = false;
      $('login-error').textContent = err.code ? err.message : 'No connection. Try again.';
      $('login-error').hidden = false;
    }
    $('login-btn').disabled = false;
  }

  $('login').addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('code').value.trim()) login($('code').value);
  });
  $('logout').addEventListener('click', () => {
    // make sure nothing half-typed is kept on screen for the next person
    remember(null);
    location.reload();
  });

  // a link from Vince carries the code after the #, which isn't sent to the server
  const m = /^#code=([A-Za-z0-9-]+)$/.exec(location.hash);
  let saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {}
  if (m) history.replaceState(null, '', location.pathname);
  if (m || saved) login(m ? m[1] : saved);
  else $('login').hidden = false;
})();
