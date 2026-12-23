// VibesByVince — Streamers Toolbox (/streamers)
//
// Free tools for any streamer. Unless a tool says otherwise it runs
// entirely in the visitor's browser and sends nothing to the server.

const $ = (id) => document.getElementById(id);

$('year').textContent = new Date().getFullYear();

/* ---------- tool tabs ---------- */
// One tool at a time, same pattern as the Fortnite Hub. The URL hash
// remembers the tab (/streamers#wheel), so a link can open a specific tool.

const TOOL_TABS = [
  'overlay', 'screens', 'chat', 'wheel', 'raffle', 'guest', // On Stream
  'thumbnails', 'schedule', 'panels', 'emotes', 'qr', // Graphics
  'mic', 'settings', 'username', // Setup
];
const tabBar = document.querySelector('.hub-tabs');
const tabList = document.querySelector('.hub-tabs__inner');
const groupBar = document.querySelector('.hub-groups');
const lastInGroup = {}; // the tool each group was left on

function showTab(name, { focus = false, scroll = false } = {}) {
  if (!TOOL_TABS.includes(name)) name = TOOL_TABS[0];
  document.body.dataset.tool = name; // the page takes this tool's color (css/streamers.css)
  const group = $(`tabbtn-${name}`).dataset.group;
  lastInGroup[group] = name;
  for (const btn of groupBar.children) {
    const on = btn.dataset.group === group;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  for (const tab of TOOL_TABS) {
    const on = tab === name;
    const btn = $(`tabbtn-${tab}`);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
    btn.hidden = btn.dataset.group !== group; // only the open group's tools
    $(`tab-${tab}`).hidden = !on;
  }

  const btn = $(`tabbtn-${name}`);
  if (focus) btn.focus({ preventScroll: true });

  // on phones the bar scrolls sideways: keep the open tab in the middle
  tabList.scrollLeft = btn.offsetLeft - (tabList.clientWidth - btn.offsetWidth) / 2;

  // if the page is scrolled down, bring the new tool's top back into view
  if (scroll) {
    const panelTop = $(`tab-${name}`).getBoundingClientRect().top;
    // on phones the group row slides out of view (a negative "top")
    const barHeight = tabBar.offsetHeight + parseFloat(getComputedStyle(tabBar).top);
    if (panelTop < barHeight) {
      window.scrollBy({ top: panelTop - barHeight - 12, behavior: 'smooth' });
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

// a group opens the tool you last used in it, or its first one
groupBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.hub-group');
  if (!btn || btn.classList.contains('is-on')) return;
  const { group } = btn.dataset;
  openTab(lastInGroup[group] || TOOL_TABS.find((t) => $(`tabbtn-${t}`).dataset.group === group), { scroll: true });
});

// arrow keys move between tabs, and on into the next group (standard tab-list keyboard behaviour)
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
