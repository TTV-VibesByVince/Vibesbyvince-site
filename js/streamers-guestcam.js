// VibesByVince — Streamers Toolbox: Guest Cam (the tab on /streamers)
//
// Makes two links for our self-hosted copy of VDO.Ninja at /guestcam/:
//   1. the guest's link   /guestcam/?push=ID&password=PW...
//   2. the OBS/Meld link  /guestcam/?view=ID&password=PW&cleanoutput
// ID and password are random and made in this browser; nothing is sent or
// saved. The video itself goes peer to peer, using VDO.Ninja's own free
// handshake and TURN servers (we don't run those).

(() => {
  const $ = (id) => document.getElementById(id);
  if (!$('gc-guest')) return;

  const ABC = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (n) => {
    const b = crypto.getRandomValues(new Uint8Array(n));
    return Array.from(b, (x) => ABC[x % ABC.length]).join('');
  };

  let id = rand(12);
  let pw = rand(10);
  const base = location.origin + '/guestcam/';

  function update() {
    const name = $('gc-name').value.trim();
    const q = document.querySelector('[name=gc-quality]:checked').value === '720' ? 1 : 0;
    const guest = new URLSearchParams({ push: id, password: pw, quality: q });
    if (name) guest.set('label', name);
    $('gc-guest').value = base + '?' + guest + '&webcam';
    $('gc-view').value = base + '?' + new URLSearchParams({ view: id, password: pw }) + '&cleanoutput';
    $('gc-test').href = $('gc-guest').value;
  }

  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const field = $(btn.dataset.copy);
      try {
        await navigator.clipboard.writeText(field.value);
      } catch {
        field.select();
        document.execCommand('copy');
      }
      $('gc-copied').textContent = btn.dataset.copy === 'gc-guest'
        ? 'Guest link copied! Send it to your guest.'
        : 'OBS link copied! Paste it into a browser source.';
    });
  });

  $('gc-new').addEventListener('click', () => {
    id = rand(12);
    pw = rand(10);
    update();
    $('gc-copied').textContent = 'New links made. The old ones no longer match.';
  });

  $('gc-name').addEventListener('input', update);
  document.querySelectorAll('[name=gc-quality]').forEach((r) => r.addEventListener('change', update));

  update();
})();
