const DOWN = 'https://speed.cloudflare.com/__down';
const UP = 'https://speed.cloudflare.com/__up';
const $ = id => document.getElementById(id);
const MAX_GAUGE = 1000; // Mbps at full scale (log scaling)
const CX = 150, CY = 150, R = 115, SWEEP = 120; // degrees each side of straight up
$('yr').textContent = new Date().getFullYear();

const pt = (deg, r) => { const a = deg * Math.PI / 180; return [CX + r * Math.sin(a), CY - r * Math.cos(a)]; };
const frac = m => Math.min(1, Math.log10(1 + m) / Math.log10(1 + MAX_GAUGE));
(function buildGauge() {
  $('arc').classList.add('zero'); $('glowArc').classList.add('zero');
  const [x1, y1] = pt(-SWEEP, R), [x2, y2] = pt(SWEEP, R);
  const d = `M ${x1} ${y1} A ${R} ${R} 0 1 1 ${x2} ${y2}`;
  ['track', 'arc', 'glowArc'].forEach(id => { const p = $(id); p.setAttribute('d', d); p.setAttribute('pathLength', 100); });
  const ns = 'http://www.w3.org/2000/svg';
  [0, 1, 5, 10, 50, 100, 500, 1000].forEach(v => {
    const deg = -SWEEP + frac(v) * SWEEP * 2;
    const [a, b] = pt(deg, R - 18), [c, e] = pt(deg, R - 26), [tx, ty] = pt(deg, R - 40);
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', a); l.setAttribute('y1', b); l.setAttribute('x2', c); l.setAttribute('y2', e);
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', tx); t.setAttribute('y', ty); t.textContent = v;
    $('ticks').append(l, t);
  });
})();

function setGauge(mbps) {
  const off = 100 - frac(mbps) * 100;
  $('arc').style.strokeDashoffset = off;
  $('glowArc').style.strokeDashoffset = off;
  $('arc').classList.toggle('zero', mbps <= 0); $('glowArc').classList.toggle('zero', mbps <= 0);
  $('speed').textContent = mbps >= 100 ? mbps.toFixed(0) : mbps.toFixed(1);
}
function phase(name, statId) {
  $('phase').textContent = name;
  document.querySelectorAll('.stat').forEach(s => s.classList.remove('active'));
  if (statId) $(statId).closest('.stat').classList.add('active');
}
function running(on) {
  $('go').classList.toggle('hidden', on);
  $('live').classList.toggle('hidden', !on);
}

async function measurePing(n = 10) {
  const times = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    await fetch(`${DOWN}?bytes=0&r=${Math.random()}`, { cache: 'no-store' });
    times.push(performance.now() - t);
  }
  times.shift(); // drop connection setup
  const ping = Math.min(...times);
  const jitter = times.slice(1).reduce((a, v, i) => a + Math.abs(v - times[i]), 0) / (times.length - 1);
  return { ping, jitter };
}

async function measureDown(duration = 8000, streams = 4) {
  const start = performance.now();
  let bytes = 0, stop = false;
  const ctrl = new AbortController();
  const tick = setInterval(() => {
    const s = (performance.now() - start) / 1000;
    if (s > 0.5) { const m = bytes * 8 / s / 1e6; setGauge(m); $('down').textContent = m.toFixed(1); }
  }, 200);
  setTimeout(() => { stop = true; ctrl.abort(); }, duration);
  const worker = async () => {
    while (!stop) {
      try {
        const r = await fetch(`${DOWN}?bytes=25000000&r=${Math.random()}`, { cache: 'no-store', signal: ctrl.signal });
        const rd = r.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; bytes += value.length; }
      } catch (e) { if (stop) break; throw e; }
    }
  };
  await Promise.all(Array.from({ length: streams }, worker));
  clearInterval(tick);
  const s = (performance.now() - start) / 1000;
  return bytes * 8 / s / 1e6;
}

async function measureUp(duration = 8000, streams = 3) {
  const chunk = new Uint8Array(2_000_000);
  for (let i = 0; i < chunk.length; i += 65536) crypto.getRandomValues(chunk.subarray(i, Math.min(i + 65536, chunk.length)));
  const start = performance.now();
  let bytes = 0, stop = false;
  const tick = setInterval(() => {
    const s = (performance.now() - start) / 1000;
    if (s > 0.5 && bytes) { const m = bytes * 8 / s / 1e6; setGauge(m); $('up').textContent = m.toFixed(1); }
  }, 200);
  setTimeout(() => { stop = true; }, duration);
  const worker = async () => {
    while (!stop) {
      await fetch(UP, { method: 'POST', body: chunk, cache: 'no-store' });
      bytes += chunk.length;
    }
  };
  await Promise.all(Array.from({ length: streams }, worker));
  clearInterval(tick);
  const s = (performance.now() - start) / 1000;
  return bytes * 8 / s / 1e6;
}

$('go').onclick = async () => {
  running(true);
  ['ping', 'jitter', 'down', 'up'].forEach(i => $(i).textContent = '--');
  setGauge(0);
  try {
    phase('Testing ping', 'ping');
    const { ping, jitter } = await measurePing();
    $('ping').textContent = ping.toFixed(0); $('jitter').textContent = jitter.toFixed(1);
    phase('Download', 'down');
    const d = await measureDown();
    $('down').textContent = d.toFixed(1); setGauge(d);
    phase('Upload', 'up');
    setGauge(0);
    const u = await measureUp();
    $('up').textContent = u.toFixed(1); setGauge(u);
    phase('Complete'); 
    $('note').textContent = 'Test complete. Run it again anytime.';
  } catch (e) {
    phase('Error');
    $('note').textContent = 'Test failed – check your connection or ad blocker and try again.';
  }
  document.querySelectorAll('.stat').forEach(s => s.classList.remove('active'));
  running(false); $('go').firstElementChild.textContent = 'AGAIN';
};
