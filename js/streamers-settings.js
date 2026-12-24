// VibesByVince — Streamers Toolbox: Stream Settings (the tab on /streamers)
//
// A few questions in, OBS settings out. Plain sums in the visitor's
// browser: it doesn't measure anything and sends nothing anywhere.
//
// The numbers come from the platforms' own help pages (December 2026):
//   Twitch   help.twitch.tv "Broadcasting Guidelines" and "Enhanced Broadcasting"
//   YouTube  support.google.com/youtube/answer/2853702
//   Kick     help.kick.com "How to stream on KICK.com"
// Our own rules of thumb: use at most 75% of the upload speed, and don't
// send 1080p at 60 fps from a processor that's also running a game.

const StreamSettings = (() => {
  // the most video (kbps) each one takes or recommends for H.264
  const PLATFORMS = {
    twitch: { label: 'Twitch', max: 6000 },
    youtube: { label: 'YouTube', max: 17000 },
    kick: { label: 'Kick', max: 8000 },
  };
  const AUDIO = 160;
  const SHARE = 0.75;
  // top: more than this adds little at that size (YouTube's recommendations)
  const SIZES = {
    '1080p60': { w: 1920, h: 1080, fps: 60, top: 17000 },
    '1080p30': { w: 1920, h: 1080, fps: 30, top: 14000 },
    '720p60': { w: 1280, h: 720, fps: 60, top: 8000 },
    '720p30': { w: 1280, h: 720, fps: 30, top: 8000 },
    '480p30': { w: 854, h: 480, fps: 30, top: 4000 },
  };
  const ENCODERS = {
    nvidia: { name: 'NVIDIA NVENC H.264', rows: [['Preset', 'P5: Slow (Good Quality)'], ['Tuning', 'High Quality'], ['Multipass Mode', 'Two Passes (Quarter Resolution)'], ['Profile', 'high'], ['B-frames', '2']] },
    amd: { name: 'AMD HW H.264 (AVC)', rows: [['Preset', 'Quality'], ['Profile', 'high']] },
    intel: { name: 'QuickSync H.264', rows: [['Target Usage', 'TU4 (balanced)'], ['Profile', 'high']] },
    mac: { name: 'Apple VT H264 Hardware Encoder', rows: [['Profile', 'high']] },
    cpu: { name: 'x264', rows: [['CPU Usage Preset', 'veryfast'], ['Profile', 'high'], ['Tune', '(none)']] },
  };

  const round = (n) => Math.floor(n / 100) * 100;

  // { upload (Mbps), platforms: [ids], split: a separate stream to each,
  //   encoder, motion: 'fast' | 'calm' } → everything the page shows
  function work({ upload, platforms, split, encoder, motion }) {
    const each = split && platforms.length > 1;
    const count = each ? platforms.length : 1;
    const room = upload * 1000 * SHARE - AUDIO * count; // for all the video together

    // share the upload out: whoever needs less leaves more for the others
    const rate = {};
    if (each) {
      let left = room;
      const order = [...platforms].sort((a, b) => PLATFORMS[a].max - PLATFORMS[b].max);
      order.forEach((p, i) => {
        rate[p] = Math.min(PLATFORMS[p].max, left / (order.length - i));
        left -= rate[p];
      });
    } else {
      const all = Math.min(room, ...platforms.map((p) => PLATFORMS[p].max));
      for (const p of platforms) rate[p] = all;
    }
    const low = Math.min(...Object.values(rate));
    if (low < 1000) return { ok: false, count };

    // the picture has to suit whoever gets the least
    let size = '480p30';
    if (low >= 2500) size = '720p30';
    if (low >= 4400) size = motion === 'fast' ? '720p60' : '1080p30';
    if (low >= 5900) size = '1080p60';
    const eased = encoder === 'cpu' && size === '1080p60';
    if (eased) size = motion === 'fast' ? '720p60' : '1080p30';

    const s = SIZES[size];
    for (const p of platforms) rate[p] = round(Math.min(rate[p], s.top));
    const total = Object.values(rate).slice(0, each ? undefined : 1).reduce((a, b) => a + b + AUDIO, 0);

    const notes = [];
    if (low < 2500) notes.push('This upload speed is low for streaming. A network cable instead of Wi-Fi often helps a lot.');
    if (eased) notes.push('Streaming with your processor is hard work while a game runs, so this keeps the picture lighter. With a strong processor you can try 1080p at 60 fps.');
    if (encoder === 'mac') notes.push('If CBR isn\'t in the list, pick the x264 encoder instead. Kick asks for that on a Mac.');
    if (platforms.includes('twitch') && upload * 1000 * SHARE >= 7700 && !each && platforms.length === 1) {
      notes.push('Your upload can handle more on Twitch. Turn on Enhanced Broadcasting (Settings, then Stream) and Twitch picks the settings for you: up to 7,500 kbps at 1080p, or 9,000 at 1440p for Affiliates and Partners.');
    }
    if (platforms.length === 1 && platforms[0] === 'youtube' && upload * 1000 * SHARE >= 24200 && encoder !== 'cpu') {
      notes.push('Your upload is fast enough for 1440p at 60 fps on YouTube. It recommends 24,000 kbps for that with an HEVC or AV1 encoder.');
    }
    if (!each && platforms.length > 1) {
      const least = [...platforms].sort((a, b) => PLATFORMS[a].max - PLATFORMS[b].max)[0];
      if (low >= PLATFORMS[least].max) notes.push(`One stream for everyone has to stay within ${PLATFORMS[least].label}'s ${PLATFORMS[least].max.toLocaleString('en-US')} kbps.`);
    }
    if (each) notes.push('Sending to each place yourself uses your upload once per place, and may use your encoder more than once.');

    return { ok: true, size, ...s, rate, total, share: total / (upload * 1000), encoder: ENCODERS[encoder], each, notes };
  }

  return { PLATFORMS, ENCODERS, AUDIO, work };
})();

(() => {
  const $ = (id) => document.getElementById(id);
  const form = $('obs-form');
  if (!form) return;
  const { PLATFORMS, AUDIO, work } = StreamSettings;
  let groups = [];

  const read = () => ({
    upload: parseFloat($('obs-upload').value.replace(',', '.')),
    platforms: [...form.querySelectorAll('[name="obs-where"]:checked')].map((b) => b.value),
    split: form.querySelector('[name="obs-split"]:checked').value === 'each',
    encoder: form.querySelector('[name="obs-encoder"]:checked').value,
    motion: form.querySelector('[name="obs-motion"]:checked').value,
  });

  function build(r, platforms) {
    const same = new Set(platforms.map((p) => r.rate[p])).size === 1;
    const rates = same ? [['Bitrate', `${r.rate[platforms[0]]} Kbps`]] : platforms.map((p) => [`Bitrate for ${PLATFORMS[p].label}`, `${r.rate[p]} Kbps`]);
    return [
      { title: 'Output', where: 'Settings, Output, set Output Mode to Advanced, Streaming tab', rows: [['Video Encoder', r.encoder.name], ['Rate Control', 'CBR'], ...rates, ['Keyframe Interval', '2 s'], ...r.encoder.rows] },
      { title: 'Video', where: 'Settings, Video', rows: [['Base (Canvas) Resolution', "Your screen's size"], ['Output (Scaled) Resolution', `${r.w}x${r.h}`], ['Downscale Filter', 'Lanczos'], ['Common FPS Values', String(r.fps)]] },
      { title: 'Audio', where: 'Settings, Audio, and Output, Audio tab', rows: [['Sample Rate', '48 kHz'], ['Channels', 'Stereo'], ['Audio Bitrate (Track 1)', String(AUDIO)]] },
    ];
  }

  function update() {
    const q = read();
    $('obs-splitbox').hidden = q.platforms.length < 2;
    $('obs-copied').textContent = '';
    const typed = $('obs-upload').value.trim();
    const good = q.upload > 0 && q.upload <= 100000;
    $('obs-msg').textContent = typed && !good ? 'Type a number, like 20.' : '';
    const r = good && q.platforms.length ? work(q) : null;
    $('obs-result').hidden = !r || !r.ok;
    $('obs-wait').hidden = !!r && r.ok;
    if (!r) {
      $('obs-wait').textContent = q.platforms.length ? 'Type your upload speed to see your settings.' : 'Pick at least one place you stream.';
      return;
    }
    if (!r.ok) {
      $('obs-wait').textContent = r.count > 1
        ? 'That upload speed is too low to send a stream to each place. Try "One stream for all", or fewer places.'
        : "That upload speed is too low for a steady stream. Try a network cable, or ask your internet provider about more upload.";
      return;
    }
    $('obs-big').textContent = `${r.h}p at ${r.fps} fps`;
    $('obs-use').textContent = `Uses about ${(r.total / 1000).toFixed(1)} of your ${q.upload} Mbps upload. The rest keeps your stream steady.`;
    $('obs-bar').style.setProperty('--used', `${Math.min(100, r.share * 100)}%`);
    groups = build(r, q.platforms);
    $('obs-groups').replaceChildren(...groups.map((g) => {
      const box = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = g.title;
      const where = document.createElement('p');
      where.className = 'hint';
      where.textContent = `In OBS: ${g.where}`;
      const dl = document.createElement('dl');
      for (const [k, v] of g.rows) {
        const line = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = k;
        dd.textContent = v;
        line.append(dt, dd);
        dl.append(line);
      }
      box.append(h, where, dl);
      return box;
    }));
    $('obs-notes').replaceChildren(...r.notes.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
    $('obs-notes').hidden = !r.notes.length;
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', update);
  $('obs-copy').addEventListener('click', async () => {
    const text = groups.map((g) => `${g.title} (${g.where})\n${g.rows.map(([k, v]) => `  ${k}: ${v}`).join('\n')}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      $('obs-copied').textContent = 'Copied! Paste it somewhere handy while you change OBS.';
    } catch {
      $('obs-copied').textContent = "Your browser didn't allow copying. Select the settings above instead.";
    }
  });
  update();
})();
