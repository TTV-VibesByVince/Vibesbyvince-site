// VibesByVince — Streamers Toolbox: shared list helpers (Wheel and Raffle)
//
// Fair random numbers, plus reading a list of names from a .txt or .csv
// file. Files are read in the browser and never sent anywhere.

window.ToolboxList = (() => {
  const MAX_FILE_BYTES = 512 * 1024;

  // a random whole number below n, without the small bias of % on bytes
  function randomBelow(n) {
    const max = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do crypto.getRandomValues(buf);
    while (buf[0] >= max);
    return buf[0] % n;
  }

  const cleanName = (s, max) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

  // CSV (from Excel or Google Sheets): the names are the first column.
  // A file that is one long line (a,b,c) uses every cell instead.
  // Handles quotes, and ; or tab separators as well as commas.
  function parseCsv(text) {
    const firstLine = text.split('\n', 1)[0];
    const sep = [',', ';', '\t'].reduce((a, b) => (firstLine.split(b).length > firstLine.split(a).length ? b : a));
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const endRow = () => {
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && !cell.trim()) quoted = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { row.push(cell); cell = ''; endRow(); }
      else cell += ch;
    }
    row.push(cell);
    endRow();
    return rows.length === 1 ? rows[0] : rows.map((r) => r[0] || '');
  }

  // a heading like "Name" or "Viewers" at the top of a sheet isn't a name
  const HEADINGS = /^(names?|options?|entries|entrants?|users?(names?)?|viewers?|items?|choices?|list)$/i;

  // The names in a file. Throws an Error with a message for the visitor
  // when the file can't be used.
  async function readList(file, maxLen) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!['txt', 'csv', 'tsv'].includes(ext)) throw new Error('Use a .txt or .csv file. From Excel or Google Sheets, save or download as CSV.');
    if (file.size > MAX_FILE_BYTES) throw new Error('That file is too big. Lists up to 512 KB work.');
    let text;
    try {
      text = (await file.text()).replace(/^\uFEFF/, '');
    } catch {
      throw new Error("That file couldn't be read. Try again.");
    }
    if (text.includes('\u0000')) throw new Error("That doesn't look like a text file. Use a .txt or .csv file.");
    const items = (ext === 'txt' ? text.split(/\r?\n/) : parseCsv(text)).map((s) => cleanName(s, maxLen)).filter(Boolean);
    if (items.length && HEADINGS.test(items[0])) items.shift();
    if (!items.length) throw new Error('No names found in that file.');
    return items;
  }

  // file picker + dropping a file onto a box
  function bindUpload(input, box, onFile) {
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (file) onFile(file);
      input.value = ''; // so the same file can be picked again
    });
    ['dragenter', 'dragover'].forEach((t) =>
      box.addEventListener(t, (e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        box.classList.add('is-drag');
      })
    );
    ['dragleave', 'drop'].forEach((t) => box.addEventListener(t, () => box.classList.remove('is-drag')));
    box.addEventListener('drop', (e) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      onFile(e.dataTransfer.files[0]);
    });
  }

  return { randomBelow, cleanName, readList, bindUpload };
})();
