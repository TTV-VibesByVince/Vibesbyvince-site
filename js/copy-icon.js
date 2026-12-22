// VibesByVince — morphing copy icon for copy buttons.
//
// Any button with a data-copy-icon attribute gets a small "copy" icon that
// morphs into a checkmark when clicked, then back again. The button's own
// click handler still does the copying; this only adds the icon.
// Uses morphicons (assets/vendor/morphicons, MIT).

import { defineMorphIcon } from '/assets/vendor/morphicons/element.js';

defineMorphIcon();

// two overlapping rounded squares (copy) and a tick (check), 24 x 24
const COPY = 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2';
const CHECK = 'M20 6 9 17l-5-5';
const BACK_AFTER = 1800; // ms

function setUp(btn) {
  if (btn.dataset.copyIconReady) return;
  btn.dataset.copyIconReady = '1';

  const icon = document.createElement('morph-icon');
  icon.className = 'copy-icon';
  icon.setAttribute('icon', COPY);
  icon.setAttribute('size', '18');
  icon.setAttribute('stroke-width', '2.25');
  icon.setAttribute('reduced-motion', 'user');
  btn.prepend(icon);

  // some buttons rewrite their own text ("Copied!"), which would remove the
  // icon: put it back whenever that happens
  new MutationObserver(() => {
    if (!btn.contains(icon)) btn.prepend(icon);
  }).observe(btn, { childList: true });

  let timer = 0;
  btn.addEventListener('click', () => {
    icon.setAttribute('icon', CHECK);
    clearTimeout(timer);
    timer = setTimeout(() => icon.setAttribute('icon', COPY), BACK_AFTER);
  });
}

function scan(root = document) {
  root.querySelectorAll('[data-copy-icon]').forEach(setUp);
}

scan();
// buttons added later (e.g. the Screens link rows) get the icon too
new MutationObserver((list) => {
  for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) {
    if (n.matches('[data-copy-icon]')) setUp(n);
    scan(n);
  }
}).observe(document.body, { childList: true, subtree: true });
