const sides = ['A', 'B'];
const windowSeconds = 6;
const hash = /^[a-f0-9]{64}$/;
let catalogue;

export function prepareEcg(data, take, participants, reference, duration) {
  const { version, replayId, trial, referenceSha256, videoDuration, conditionStart, conditionEnd, traces } = data;
  const linked = take.motion
    ? hash.test(data.motionSha256) && data.motionSha256 === take.motion.sha256 &&
      hash.test(data.eegSha256) && data.eegSha256 === take.motion.eeg?.sha256 &&
      data.conditionBasis === 'native_start_stop' && conditionStart === 0 && conditionEnd === duration
    : hash.test(data.replaySha256) && take.path.endsWith('?v=' + data.replaySha256.slice(0, 12)) &&
      referenceSha256 === reference?.sha256;
  if (version !== 1 || replayId !== take.key || trial !== take.trial || data.condition !== take.condition ||
      !linked || ![videoDuration, conditionStart, conditionEnd].every(Number.isFinite) ||
      Math.abs(duration - videoDuration) > .00002 || conditionStart >= Math.min(videoDuration, conditionEnd) ||
      conditionEnd <= 0 || !Array.isArray(traces) || !traces.length || traces.length > 2 ||
      !['native_start_stop', 'native_start_visual_stop'].includes(data.conditionBasis) ||
      new Set(traces.map(t => t.side)).size !== traces.length) {
    throw new Error('ECG preview does not match the replay clock.');
  }
  for (const t of traces) {
    if (!sides.includes(t.side) || participants[t.side] !== t.participant ||
        !['waveform', 'group_range'].includes(t.kind) || typeof t.inferredWearer !== 'boolean' ||
        !Number.isFinite(t.scale) || t.scale <= 0 ||
        !Array.isArray(t.times) || !t.times.length || t.times.length > 200000 ||
        !Array.isArray(t.values) || t.values.length !== t.times.length ||
        (t.kind === 'group_range' && (!Array.isArray(t.lows) || t.lows.length !== t.times.length)) ||
        !t.times.every((time, i) => Number.isFinite(time) &&
          time >= Math.max(0, conditionStart) - .00005 && time <= Math.min(videoDuration, conditionEnd) + .00005 &&
          (!i || time > t.times[i - 1]) && Number.isFinite(t.values[i]) &&
          (t.kind === 'waveform' || (Number.isFinite(t.lows[i]) && t.lows[i] <= t.values[i])))) {
      throw new Error('Invalid ECG samples or wearer assignment.');
    }
  }
  return data;
}

export async function loadEcgReplay(take, participants, reference, duration, signal) {
  try {
    if (!take.motion && !catalogue) {
      const response = await fetch(new URL('./ecg/index.json', import.meta.url), { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('ECG index unavailable.');
      catalogue = await response.json();
    }
    if (!take.motion && catalogue.version !== 1) throw new Error('Invalid ECG index.');
    const key = take.motion ? take.motion.ecg : catalogue.replays[take.key];
    if (key === undefined) return { state: 'absent' };
    if (!hash.test(key)) throw new Error('Invalid ECG asset name.');
    const folder = take.motion ? 'motion/ecg' : 'ecg';
    const response = await fetch(new URL(`./${folder}/${key}.json.gz`, import.meta.url), { signal });
    if (!response.ok || !response.body) throw new Error('ECG preview unavailable.');
    const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') !== key) {
      throw new Error('ECG checksum mismatch.');
    }
    const data = prepareEcg(JSON.parse(new TextDecoder().decode(bytes)), take, participants, reference, duration);
    return { state: 'ready', data };
  } catch (error) {
    if (!signal.aborted) console.warn('ECG preview could not be loaded.', error);
    return { state: 'unavailable' };
  }
}

function firstSample(times, value) {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function createEcgReplay() {
  const visible = new Set();
  const panels = sides.map(side => {
    const panel = document.getElementById(`ecg-${side.toLowerCase()}`);
    const canvas = panel.querySelector('canvas');
    return { side, panel, canvas, ctx: canvas.getContext('2d'),
      detail: panel.querySelector('.ecg-detail'), status: panel.querySelector('.ecg-status') };
  });
  let data;
  let time = 0;

  function draw() {
    if (!data) return;
    const start = Math.max(0, Math.min(time - windowSeconds / 2, data.videoDuration - windowSeconds));
    const stop = Math.min(data.videoDuration, start + windowSeconds);
    for (const { side, canvas, ctx } of panels) {
      if (canvas.hidden || !visible.has(canvas) || !canvas.clientWidth) continue;
      const trace = data.traces.find(t => t.side === side);
      const ratio = Math.min(devicePixelRatio, 2);
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const x = t => (t - start) / (stop - start) * (w - 1);
      const y = v => h * (.5 - .43 * Math.max(-1, Math.min(1, v / trace.scale)));
      const left = Math.max(0, x(data.conditionStart));
      const right = Math.min(w, x(data.conditionEnd));
      ctx.clearRect(0, 0, w, h);
      if (right > left) {
        ctx.fillStyle = '#f2f5ef';
        ctx.fillRect(left, 0, right - left, h);
      }
      ctx.strokeStyle = '#d7dfd6';
      ctx.lineWidth = ratio;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      for (let second = Math.ceil(start); second < stop; second++) {
        ctx.moveTo(x(second), 0);
        ctx.lineTo(x(second), h);
      }
      ctx.stroke();
      ctx.fillStyle = '#778e80';
      for (const edge of [data.conditionStart, data.conditionEnd]) {
        if (edge >= start && edge <= stop) ctx.fillRect(x(edge), 0, 2 * ratio, h);
      }

      const { times, values, lows, kind } = trace;
      const first = Math.max(0, firstSample(times, start) - 1);
      const last = Math.min(times.length, firstSample(times, stop) + 1);
      ctx.strokeStyle = side === 'A' ? '#285d43' : '#96353c';
      ctx.beginPath();
      for (let i = first; i < last; i++) {
        const pos = x(times[i]);
        if (kind === 'group_range') {
          ctx.moveTo(pos, y(lows[i]));
          ctx.lineTo(pos, y(values[i]));
        } else if (i > first && times[i] - times[i-1] <= .025) {
          ctx.lineTo(pos, y(values[i]));
        } else {
          ctx.moveTo(pos, y(values[i]));
        }
      }
      ctx.stroke();
      const cursor = Math.min(w - .5, Math.max(.5, Math.round(x(time)) + .5));
      ctx.strokeStyle = '#172d38';
      ctx.lineWidth = 1.5 * ratio;
      ctx.beginPath();
      ctx.moveTo(cursor, 0);
      ctx.lineTo(cursor, h);
      ctx.stroke();
      canvas.dataset.cursorTime = String(time);
    }
  }

  const size = new ResizeObserver(draw);
  const visibility = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
    }
    if (entries.some(e => e.isIntersecting)) draw();
  });
  for (const { canvas } of panels) {
    size.observe(canvas);
    visibility.observe(canvas);
  }
  return {
    load(result, recorded) {
      data = result?.data;
      if (result?.state === 'loading') time = 0;
      for (const { side, panel, canvas, detail, status } of panels) {
        const trace = data?.traces.find(t => t.side === side);
        panel.hidden = !recorded;
        canvas.hidden = !trace;
        delete canvas.dataset.cursorTime;
        detail.textContent = trace
          ? `${trace.kind === 'group_range' ? 'Recorded LSL group times'
            : trace.inferredWearer ? 'Waveform-matched clock and wearer' : 'Estimated waveform clock'} · Scale varies by trace`
          : '';
        if (!trace) {
          status.textContent = result?.state === 'loading' ? 'Loading the ECG preview…'
            : result?.state === 'unavailable' ? 'The ECG preview could not load.'
            : 'No aligned ECG waveform for this condition.';
        } else {
          const method = trace.kind === 'group_range' ? 'Vertical marks show the range of each recorded group.'
            : 'Gaps mark missing samples or unsupported timing.';
          const camera = data.cameraEstimated ? ' Camera timing is estimated.' : '';
          const stop = data.conditionBasis === 'native_start_visual_stop' ? ' Condition end reviewed on video.' : '';
          status.textContent = method + camera + stop;
        }
      }
      draw();
    },
    show(value) {
      time = value;
      draw();
    },
  };
}
