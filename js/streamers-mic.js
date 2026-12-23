// VibesByVince — Streamers Toolbox: Mic Test (the tab on /streamers)
//
// A live level meter. The microphone is only asked for when Start is
// pressed, and every track is stopped again on Stop, when another tab is
// opened or when the page is left. The sound goes from the mic to an
// AnalyserNode and nowhere else: not recorded, not played back, not sent.

(() => {
  const $ = (id) => document.getElementById(id);
  const startBtn = $('mt-start');
  if (!startBtn) return;

  const FLOOR = -60; // the left end of the meter, in dB
  const QUIET = -30; // peaks below this are hard to hear on stream
  const LOUD = -9; // where OBS's meter turns red
  const CLIP = -0.5; // as loud as it goes: the sound distorts
  const SILENT = -55;
  const HOLD_MS = 1200; // how long the peak line stays before it drops
  const CLIP_HOLD_MS = 2500;
  const SILENT_AFTER_MS = 2500;
  const JUDGE_MS = 3000; // the verdict looks at the last few seconds

  const VERDICTS = {
    listen: ['Listening…', 'Talk the way you do on stream.'],
    silent: ['No sound', 'Check that the right mic is picked, and that it isn\'t muted.'],
    quiet: ['Too quiet', 'Turn your mic\'s gain up, or move closer to it.'],
    good: ['Sounds good', 'Your voice is at a good level for streaming.'],
    loud: ['A little loud', 'Fine for a shout. If you\'re just talking, turn the gain down a bit.'],
    clip: ['Too loud', 'Your mic is distorting. Turn the gain down, or move back from it.'],
  };

  let stream = null;
  let audio = null;
  let frame = 0;
  let starting = 0; // counts attempts, so a late answer to an old one is dropped

  const now = () => performance.now();
  const toDb = (level) => (level > 0 ? Math.max(FLOOR, 20 * Math.log10(level)) : FLOOR);
  const percent = (db) => Math.min(100, Math.max(0, ((db - FLOOR) / -FLOOR) * 100));

  function say(text) {
    $('mt-msg').textContent = text;
  }

  let shown = null;
  function verdict(name) {
    if (name === shown) return;
    shown = name;
    const [title, tip] = VERDICTS[name] || ['Mic is off', 'Press Start Mic Test, then talk the way you do on stream.'];
    $('mt-box').dataset.level = name;
    $('mt-title').textContent = title;
    $('mt-tip').textContent = tip;
  }

  function idle() {
    verdict('');
    $('mt-fill').style.clipPath = 'inset(0 100% 0 0)';
    $('mt-peak').hidden = true;
    $('mt-db').textContent = '–';
    $('mt-max').textContent = '–';
  }

  function setRunning(on) {
    startBtn.hidden = on;
    startBtn.disabled = false;
    startBtn.textContent = 'Start Mic Test';
    $('mt-stop').hidden = !on;
    $('mt-live').hidden = !on;
    $('mt-pick').hidden = !on;
  }

  const stopTracks = (s) => s.getTracks().forEach((t) => t.stop());

  function stop(message = '') {
    starting++;
    cancelAnimationFrame(frame);
    if (stream) stopTracks(stream);
    if (audio) audio.close();
    stream = null;
    audio = null;
    setRunning(false);
    idle();
    say(message);
  }

  /* ---------- starting ---------- */

  const PROBLEMS = {
    NotAllowedError: 'Your browser blocked the microphone. Click the icon next to the web address, allow the microphone, then try again.',
    NotFoundError: 'No microphone found. Plug one in, then try again.',
    NotReadableError: "Your mic couldn't be opened. Another app may be using it: close that app, then try again.",
  };

  async function start(deviceId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return say("This browser can't use a microphone here. Try the latest Chrome, Edge, Firefox or Safari.");
    }
    const attempt = ++starting;
    say('');
    startBtn.disabled = true;
    startBtn.textContent = 'Waiting for your OK…';
    let got;
    try {
      got = await navigator.mediaDevices.getUserMedia({
        // the browser's own clean-up would change the level, so it's off
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
      });
    } catch (err) {
      if (attempt === starting) stop(PROBLEMS[err.name] || "The microphone couldn't be started. Try again.");
      return;
    }
    if (attempt !== starting) return stopTracks(got); // stopped while waiting

    stream = got;
    stream.getAudioTracks()[0].addEventListener('ended', () => {
      if (stream === got) stop('Your mic was disconnected.');
    });
    audio = new (window.AudioContext || window.webkitAudioContext)();
    audio.resume().catch(() => {});
    // left and right are measured apart and the louder one counts: many
    // audio interfaces put a mic on one side only
    const split = audio.createChannelSplitter(2);
    audio.createMediaStreamSource(stream).connect(split);
    const sides = [0, 1].map((side) => {
      const analyser = audio.createAnalyser();
      analyser.fftSize = 2048;
      split.connect(analyser, side); // and no further
      return analyser;
    });
    setRunning(true);
    $('mt-stop').focus({ preventScroll: true });
    listMics(got);
    meter(sides);
  }

  // names are only available once the mic is allowed
  async function listMics(current) {
    const mics = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput' && d.deviceId);
    if (stream !== current) return;
    const using = current.getAudioTracks()[0].getSettings().deviceId;
    $('mt-mic').replaceChildren(...mics.map((d, i) => new Option(d.label || `Microphone ${i + 1}`, d.deviceId, false, d.deviceId === using)));
    $('mt-pick').hidden = mics.length < 2;
  }

  /* ---------- the meter ---------- */

  function meter(sides) {
    const buf = new Float32Array(sides[0].fftSize);
    const begin = now();
    let last = begin;
    let bar = FLOOR;
    let peak = FLOOR;
    let peakAt = 0;
    let max = FLOOR;
    let clipAt = -Infinity;
    let recent = []; // [time, dB] of the last few seconds
    let numberAt = 0;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const t = now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;

      let top = 0;
      for (const side of sides) {
        side.getFloatTimeDomainData(buf);
        for (const v of buf) top = Math.max(top, Math.abs(v));
      }
      const db = toDb(top);

      // jumps up at once, falls slowly, like the meter in OBS
      bar = Math.max(db, bar - 40 * dt);
      if (db >= peak) {
        peak = db;
        peakAt = t;
      } else if (t - peakAt > HOLD_MS) peak = Math.max(db, peak - 25 * dt);
      max = Math.max(max, db);
      if (db >= CLIP) clipAt = t;

      recent.push([t, db]);
      while (t - recent[0][0] > JUDGE_MS) recent.shift();

      $('mt-fill').style.clipPath = `inset(0 ${100 - percent(bar)}% 0 0)`;
      $('mt-peak').hidden = peak <= FLOOR;
      $('mt-peak').style.left = `${percent(peak)}%`;
      if (t - numberAt > 120) {
        numberAt = t;
        const text = (v) => (v <= FLOOR ? '–' : `${Math.round(v)} dB`);
        $('mt-db').textContent = text(peak);
        $('mt-max').textContent = text(max);
        judge(t);
      }
    };

    function judge(t) {
      if (t - clipAt < CLIP_HOLD_MS) return verdict('clip');
      const top = recent.reduce((m, r) => Math.max(m, r[1]), FLOOR);
      if (top < SILENT) return verdict(t - begin > SILENT_AFTER_MS ? 'silent' : 'listen');
      if (t - begin < 600) return verdict('listen');
      verdict(top < QUIET ? 'quiet' : top < LOUD ? 'good' : 'loud');
    }

    tick();
  }

  /* ---------- buttons ---------- */

  startBtn.addEventListener('click', () => start());
  $('mt-stop').addEventListener('click', () => {
    stop('Your mic is off.');
    startBtn.focus({ preventScroll: true });
  });
  $('mt-mic').addEventListener('change', (e) => {
    const id = e.target.value;
    stop();
    start(id);
  });

  // never leave the mic on by accident
  new MutationObserver(() => {
    if ($('tab-mic').hidden && (stream || startBtn.disabled)) stop();
  }).observe($('tab-mic'), { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('pagehide', () => stop());

  idle();
})();
