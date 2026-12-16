const windowSeconds = 6;
const gapSeconds = .08;
const sides = ['A', 'B'];
const sampleRate = 125;

export function decodeEegChannels(eeg, take, participants, entry, channels, bytes) {
  const first = Math.ceil(Math.max(0, entry.conditionStart) * sampleRate);
  const last = Math.floor(Math.min(entry.videoDuration, entry.conditionEnd) * sampleRate);
  const count = last - first + 1;
  const wearers = eeg.traces.filter(t => t.times.length).map(t => t.wearer);
  if (entry.key !== take.key || entry.trial !== take.trial || entry.condition !== take.condition ||
      entry.referenceSha256 !== eeg.referenceSha256 || sides.some(s => entry.participants[s] !== participants[s]) ||
      !['native_start_stop', 'native_start_visual_stop'].includes(entry.basis) ||
      ![entry.videoDuration, entry.conditionStart, entry.conditionEnd].every(Number.isFinite) ||
      Math.abs(entry.videoDuration - eeg.videoDuration) > .00001 ||
      Math.abs(entry.conditionStart - eeg.conditionStart) > .00001 ||
      Math.abs(entry.conditionEnd - eeg.conditionEnd) > .00001 ||
      entry.wearers.join() !== wearers.join() || count <= 0 ||
      bytes.length !== count * 24 * wearers.length) {
    throw new Error('EEG channels do not match this trial, clock or wearer.');
  }
  const times = Array.from({ length: count }, (_, i) => (first + i) / sampleRate);
  let offset = 0;
  const traces = eeg.traces.map(trace => {
    if (!trace.times.length) return trace;
    const names = entry.sources?.[trace.wearer]?.channels ?? channels;
    if (names.length !== 24 || new Set(names).size !== 24 || !names.includes('Cz') ||
        !names.every(name => /^[A-Za-z0-9]{1,6}$/.test(name))) {
      throw new Error('Invalid EEG channel labels.');
    }
    const flatCz = entry.sources?.[trace.wearer]?.czCorrelation === null;
    return { wearer: trace.wearer, times, flatCz, channels: names.map(name => {
      const samples = bytes.subarray(offset, offset + count);
      offset += count;
      return { name, values: Array.from(samples, value => value === -128 ? null : value / 4) };
    }) };
  });
  return { ...eeg, traces, scale: 25, basis: entry.basis, filter: '1–40 Hz' };
}

let catalogue;
export async function loadEegChannels(eeg, take, participants, signal) {
  try {
    if (!catalogue) {
      const response = await fetch(new URL('./eeg/index.json', import.meta.url), { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('EEG index unavailable.');
      catalogue = await response.json();
    }
    const entry = catalogue.replays[take.key];
    if (catalogue.version !== 1 || catalogue.sampleRate !== sampleRate || !entry ||
        !/^[a-f0-9]{64}$/.test(entry.sha256) || !take.path.endsWith('?v=' + entry.replaySha256.slice(0, 12))) {
      throw new Error('No matching EEG preview.');
    }
    const response = await fetch(new URL(`./eeg/${entry.sha256}.bin.gz`, import.meta.url), { signal });
    if (!response.ok) throw new Error('EEG file unavailable.');
    const decoded = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = new Int8Array(await new Response(decoded).arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') !== entry.sha256) {
      throw new Error('EEG checksum mismatch.');
    }
    return decodeEegChannels(eeg, take, participants, entry, catalogue.channels, bytes);
  } catch (error) {
    if (!signal.aborted) console.warn('Using the matched Cz preview.', error);
    return eeg;
  }
}

export function prepareEeg(data, recording) {
  const { videoDuration, conditionStart, conditionEnd, scale, traces } = data;
  if (data.version !== 1 || !recording.reference || data.referenceSha256 !== recording.reference.sha256 ||
      data.condition !== recording.condition || !['verified', 'provisional'].includes(data.seatMapping) ||
      !['estimated', 'verified'].includes(data.alignment) || typeof data.filter !== 'string' || !data.filter.trim() ||
      ![videoDuration, conditionStart, conditionEnd, scale].every(Number.isFinite) ||
      videoDuration < recording.duration - .001 || videoDuration > recording.duration + .2 ||
      conditionStart >= Math.min(videoDuration, conditionEnd) || conditionEnd <= 0 ||
      scale <= 0 || !Array.isArray(traces) || traces.length !== 2 ||
      !traces.some(trace => trace?.times?.length > 0) ||
      !traces.every((trace, i) => {
        const { wearer, channel, times, values } = trace ?? {};
        if (wearer !== sides[i] || typeof channel !== 'string' || !channel.trim() ||
            !Array.isArray(times) || !Array.isArray(values) || times.length !== values.length) return false;
        if (!times.length) return true;
        return times.length >= 2 &&
          times.every((t, j) => Number.isFinite(t) && t >= 0 && t <= videoDuration && (!j || t > times[j - 1])) &&
          values.some(Number.isFinite) && values.every(v => v === null || Number.isFinite(v));
      })) {
    throw new Error('The EEG does not match the video clock, condition, or wearer assignments.');
  }
  return data;
}

function firstSample(times, value) {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function createEegReplay() {
  const panels = ['a', 'b'].map(side => {
    const panel = document.getElementById(`eeg-${side}`);
    const canvas = panel.querySelector('canvas');
    return { panel, canvas, context: canvas.getContext('2d'), labels: panel.querySelector('.eeg-labels'),
      detail: panel.querySelector('.eeg-detail'), status: panel.querySelector('.eeg-status') };
  });
  const windowStatus = document.getElementById('eeg-condition');
  const visible = new Set();
  let eeg;
  let time = 0;

  function draw() {
    if (!eeg) return;
    const start = Math.max(0, Math.min(time - windowSeconds / 2, eeg.videoDuration - windowSeconds));
    const stop = Math.min(eeg.videoDuration, start + windowSeconds);
    for (const [i, { canvas, context }] of panels.entries()) {
      if (canvas.hidden || !visible.has(canvas) || !canvas.clientWidth) continue;
      const pixelRatio = Math.min(devicePixelRatio, 2);
      const width = Math.round(canvas.clientWidth * pixelRatio);
      const height = Math.round(canvas.clientHeight * pixelRatio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const x = t => (t - start) / (stop - start) * (width - 1);
      const { times, channels } = eeg.traces[i];
      const row = height / channels.length;

      context.clearRect(0, 0, width, height);
      context.fillStyle = '#f2f5ef';
      const left = Math.max(0, x(eeg.conditionStart));
      const right = Math.min(width, x(eeg.conditionEnd));
      if (right > left) context.fillRect(left, 0, right - left, height);
      context.strokeStyle = '#d7dfd6';
      context.lineWidth = pixelRatio;
      context.beginPath();
      for (let k = 0; k < channels.length; k++) {
        const zero = Math.round((k + .5) * row) + .5;
        context.moveTo(0, zero);
        context.lineTo(width, zero);
      }
      for (let second = Math.ceil(start); second < stop; second++) {
        context.moveTo(x(second), 0);
        context.lineTo(x(second), height);
      }
      context.stroke();
      context.fillStyle = '#778e80';
      for (const edge of [eeg.conditionStart, eeg.conditionEnd]) {
        if (edge >= start && edge <= stop) context.fillRect(x(edge), 0, 2 * pixelRatio, height);
      }

      const first = Math.max(0, firstSample(times, start) - 1);
      const last = Math.min(times.length, firstSample(times, stop) + 1);
      context.strokeStyle = i === 0 ? '#285d43' : '#96353c';
      context.beginPath();
      for (const [k, { values }] of channels.entries()) {
        const zero = (k + .5) * row;
        let previous = -Infinity;
        for (let j = first; j < last; j++) {
          const value = values[j];
          if (value === null) {
            previous = -Infinity;
            continue;
          }
          const y = zero - Math.max(-1, Math.min(1, value / eeg.scale)) * row * .45;
          if (times[j] - previous <= gapSeconds) context.lineTo(x(times[j]), y);
          else context.moveTo(x(times[j]), y);
          previous = times[j];
        }
      }
      context.stroke();

      const cursor = Math.min(width - .5, Math.round(x(time)) + .5);
      context.strokeStyle = '#172d38';
      context.lineWidth = 1.5 * pixelRatio;
      context.beginPath();
      context.moveTo(cursor, 0);
      context.lineTo(cursor, height);
      context.stroke();
      canvas.dataset.cursorTime = String(time);
    }
  }

  const observer = new ResizeObserver(draw);
  panels.forEach(({ canvas }) => observer.observe(canvas));
  const visibility = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
    }
    if (entries.some(entry => entry.isIntersecting)) draw();
  });
  panels.forEach(({ canvas }) => visibility.observe(canvas));

  return {
    load(data, recorded, motionWindow) {
      eeg = data;
      time = 0;
      const windowLabel = eeg && (eeg.videoDuration < windowSeconds ? eeg.videoDuration.toFixed(2) : windowSeconds);
      for (const [i, { panel, canvas, labels, detail, status }] of panels.entries()) {
        const trace = eeg?.traces[i];
        const hasTrace = Boolean(trace?.times.length);
        if (hasTrace && !trace.channels) trace.channels = [{ name: trace.channel, values: trace.values }];
        const channels = hasTrace ? trace.channels : [];
        labels.replaceChildren(...channels.map(({ name }) => {
          const label = document.createElement('span');
          label.textContent = name;
          return label;
        }));
        panel.hidden = !recorded;
        canvas.hidden = !hasTrace;
        if (!hasTrace) delete canvas.dataset.cursorTime;
        detail.textContent = hasTrace
          ? `${channels.length === 1 ? 'Cz only' : channels.length + ' channels'} · ${eeg.filter} · ${windowLabel} s · ±${eeg.scale} µV`
          : '';
        if (!eeg || !hasTrace) {
          status.textContent = eeg ? 'EEG unavailable for this view.' : 'No matched EEG for this take.';
        } else {
          const lastSample = trace.times[Math.max(...channels.map(c => c.values.findLastIndex(Number.isFinite)))];
          const endsEarly = lastSample + gapSeconds < Math.min(eeg.conditionEnd, eeg.videoDuration);
          status.textContent = [channels.length === 1 && '24-channel preview unavailable.',
            trace.flatCz && 'Cz is flat in this recording.',
            eeg.seatMapping === 'provisional' && 'Seat assignment provisional',
            eeg.basis && eeg.conditionStart > 1 && `EEG begins at ${eeg.conditionStart.toFixed(2)} s.`,
            endsEarly && `EEG ends at ${lastSample.toFixed(2)} s.`].filter(Boolean).join(' · ');
        }
      }
      windowStatus.hidden = !eeg && !motionWindow;
      if (eeg) {
        const quality = eeg.alignment === 'estimated' ? 'Estimated camera alignment' : 'Condition window';
        const markers = eeg.basis === 'native_start_visual_stop' ? ' · Recorded start, visually reviewed stop'
          : eeg.basis === 'native_start_stop' ? ' · Recorded start and stop' : '';
        windowStatus.textContent = `${quality} ${eeg.conditionStart.toFixed(2)} to ${eeg.conditionEnd.toFixed(2)} s` + markers +
          (eeg.conditionStart < 0 || eeg.conditionEnd > eeg.videoDuration ? ' · extends beyond the source excerpt' : '');
        draw();
      } else if (motionWindow) {
        const { start, end, duration, basis } = motionWindow;
        const label = basis === 'visual' ? 'Visual movement window' : 'Estimated condition window';
        windowStatus.textContent = `${label} ${start.toFixed(2)} to ${end.toFixed(2)} s` +
          (start < 0 || end > duration ? ' · extends beyond the source excerpt' : '');
      } else {
        windowStatus.textContent = '';
      }
    },
    show(value) {
      if (eeg) {
        time = Math.min(eeg.videoDuration, value);
        draw();
      }
    },
  };
}
