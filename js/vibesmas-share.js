// VibesByVince — "Share the excitement" on /vibesmas. Three ready-made
// images (assets/vibesmas). When sign-ups close, the "Watch live" versions
// are used; the section hides once the tournament starts.

(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('share');
  if (Date.now() >= Date.parse('2026-12-12T17:00:00Z')) {
    box.hidden = true;
    const nav = document.querySelector('a[href="#share"]');
    if (nav) nav.hidden = true;
    return;
  }

  const SIZES = {
    square: { w: 1080, h: 1080, hint: 'Best for Instagram and Discord posts.' },
    story: { w: 1080, h: 1920, hint: 'Best for TikTok, Instagram and Snapchat stories.' },
    wide: { w: 1600, h: 900, hint: 'Best for X, YouTube, Twitch and Facebook.' },
  };
  let size = 'square';
  let live = Date.now() > Date.parse('2026-12-06T06:59:59Z');
  let near = false; // the section is close to the screen
  let ready = null; // fetched ahead: phones only allow sharing right after a tap

  const src = () => `/assets/vibesmas/vibesmas-${size}${live ? '-live' : ''}.jpg`;
  const fileName = () => `vibesmas-tournament-${size}.jpg`;
  const caption = () =>
    'The Vibesmas Tournament is Saturday, December 12! Fortnite Zero Build duos, 5 games, $450 in prizes. ' +
    `9 AM PST / 10 AM MST / 11 AM CST / 12 PM EST. ${live ? 'Watch live' : 'Sign up by December 5'}: https://vibesbyvince.com/vibesmas #Vibesmas`;

  const canShare = (() => {
    try {
      return !!navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] });
    } catch {
      return false;
    }
  })();

  async function prepare() {
    const url = src();
    ready = null;
    if (!canShare) return;
    $('share-native').disabled = true;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const blob = await res.blob();
      if (url !== src()) return; // another size was picked meanwhile
      ready = new File([blob], fileName(), { type: 'image/jpeg' });
      $('share-native').disabled = false;
    } catch {
      if (url === src()) $('share-native').hidden = true;
    }
  }

  function update() {
    const s = SIZES[size];
    const img = $('share-img');
    img.width = s.w;
    img.height = s.h;
    img.dataset.size = size;
    img.src = src();
    $('share-hint').textContent = s.hint;
    $('share-save').href = src();
    $('share-save').download = fileName();
    $('share-status').textContent = '';
    $('share-native').hidden = !canShare;
    if (near) prepare();
  }

  // only fetch the share file once the section is close to the screen
  const seen = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near = true;
      seen.disconnect();
      prepare();
    },
    { rootMargin: '300px' },
  );

  box.querySelectorAll('input[name="share-size"]').forEach((r) =>
    r.addEventListener('change', () => {
      size = r.value;
      update();
    }),
  );

  $('share-native').addEventListener('click', async () => {
    if (!ready) return;
    try {
      await navigator.share({ files: [ready], text: caption() });
    } catch (err) {
      if (err.name !== 'AbortError') $('share-status').textContent = "Sharing didn't work here. Use Save image instead.";
    }
  });

  $('share-caption').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(caption());
      $('share-status').textContent = 'Caption copied. Paste it with your post.';
    } catch {
      $('share-status').textContent = caption();
    }
  });

  // called by vibesmas.js when sign-ups are closed or full
  window.vibesmasShare = {
    signupsClosed() {
      if (live) return;
      live = true;
      update();
    },
  };

  // browsers can restore the last picked size on reload
  const checked = box.querySelector('input[name="share-size"]:checked');
  if (checked) size = checked.value;
  update();
  seen.observe(box);
})();
