const DOWN = 'https://speed.cloudflare.com/__down';
const UP = 'https://speed.cloudflare.com/__up';
const $ = id => document.getElementById(id);
const MAX_GAUGE = 1000; // Mbps at full scale (log-ish scaling below)
document.getElementById('yr').textContent = new Date().getFullYear();

function setGauge(mbps) {
  const frac = Math.min(1, Math.log10(1 + mbps) / Math.log10(1 + MAX_GAUGE));
  $('arc').style.strokeDashoffset = 100 - frac * 100;
  $('needle').style.transform = `rotate(${-90 + frac * 180}deg)`;
  $('speed').textContent = mbps >= 100 ? mbps.toFixed(0) : mbps.toFixed(1);
}
function phase(name, statId) {
  $('phase').textContent = name;
  document.querySelectorAll('.stat').forEach(s => s.classList.remove('active'));
  if (statId) $(statId).closest('.stat').classList.add('active');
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
  const btn = $('go');
  btn.disabled = true; btn.textContent = '…';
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
  btn.disabled = false; btn.textContent = 'GO';
};
