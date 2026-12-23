// VibesByVince — Streamers Toolbox (/streamers)
//
// Free tools for any streamer. Unless a tool says otherwise it runs
// entirely in the visitor's browser and sends nothing to the server.

const $ = (id) => document.getElementById(id);

$('year').textContent = new Date().getFullYear();

/* ---------- tool tabs ---------- */
// One tool at a time, same pattern as the Fortnite Hub. The URL hash
// remembers the tab (/streamers#wheel), so a link can open a specific tool.

const TOOL_TABS = ['overlay', 'screens', 'thumbnails', 'schedule', 'wheel', 'raffle', 'mic', 'qr', 'guest', 'username'];
const tabBar = document.querySelector('.hub-tabs');
const tabList = document.querySelector('.hub-tabs__inner');

function showTab(name, { focus = false, scroll = false } = {}) {
  if (!TOOL_TABS.includes(name)) name = TOOL_TABS[0];
  document.body.dataset.tool = name; // the page takes this tool's color (css/streamers.css)
  for (const tab of TOOL_TABS) {
    const on = tab === name;
    const btn = $(`tabbtn-${tab}`);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
    $(`tab-${tab}`).hidden = !on;
  }

  const btn = $(`tabbtn-${name}`);
  if (focus) btn.focus({ preventScroll: true });

  // on phones the bar scrolls sideways: keep the open tab in the middle
  tabList.scrollLeft = btn.offsetLeft - (tabList.clientWidth - btn.offsetWidth) / 2;

  // if the page is scrolled down, bring the new tool's top back into view
  if (scroll) {
    const panelTop = $(`tab-${name}`).getBoundingClientRect().top;
    if (panelTop < tabBar.offsetHeight) {
      window.scrollBy({ top: panelTop - tabBar.offsetHeight - 12, behavior: 'smooth' });
    }
  }
}

function openTab(name, options) {
  history.replaceState(null, '', name === TOOL_TABS[0] ? location.pathname : `#${name}`);
  showTab(name, options);
}

tabList.addEventListener('click', (e) => {
  const btn = e.target.closest('.hub-tab');
  if (btn) openTab(btn.dataset.tab, { scroll: true });
});

// arrow keys move between tabs (standard tab-list keyboard behaviour)
tabList.addEventListener('keydown', (e) => {
  const current = TOOL_TABS.indexOf(document.activeElement && document.activeElement.dataset.tab);
  if (current === -1) return;
  let next = null;
  if (e.key === 'ArrowRight') next = (current + 1) % TOOL_TABS.length;
  if (e.key === 'ArrowLeft') next = (current - 1 + TOOL_TABS.length) % TOOL_TABS.length;
  if (e.key === 'Home') next = 0;
  if (e.key === 'End') next = TOOL_TABS.length - 1;
  if (next === null) return;
  e.preventDefault();
  openTab(TOOL_TABS[next], { focus: true });
});

window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));
showTab(location.hash.slice(1));
