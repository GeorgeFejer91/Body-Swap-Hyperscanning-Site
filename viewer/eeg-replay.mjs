const windowSeconds = 6;
const gapSeconds = .08;
const sides = ['A', 'B'];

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
    return { panel, canvas, context: canvas.getContext('2d'),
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
      if (!visible.has(canvas) || !canvas.clientWidth) continue;
      const pixelRatio = Math.min(devicePixelRatio, 2);
      const width = Math.round(canvas.clientWidth * pixelRatio);
      const height = Math.round(canvas.clientHeight * pixelRatio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const x = t => (t - start) / (stop - start) * (width - 1);
      const top = .08 * height;
      const amplitude = height / 2 - top;
      const y = v => height / 2 - Math.max(-1, Math.min(1, v / eeg.scale)) * amplitude;

      context.clearRect(0, 0, width, height);
      context.fillStyle = '#e8ede7';
      const left = Math.max(0, x(eeg.conditionStart));
      const right = Math.min(width, x(eeg.conditionEnd));
      if (right > left) context.fillRect(left, 0, right - left, height);
      context.strokeStyle = '#b7bcb4';
      context.lineWidth = pixelRatio;
      context.beginPath();
      context.moveTo(0, y(0));
      context.lineTo(width, y(0));
      context.stroke();

      const { times, values } = eeg.traces[i];
      context.strokeStyle = i === 0 ? '#285d43' : '#96353c';
      context.beginPath();
      let previous;
      for (let j = Math.max(0, firstSample(times, start) - 1); j < times.length; j++) {
        const sampleTime = times[j];
        const value = values[j];
        if (value === null) {
          previous = undefined;
        } else {
          const method = previous !== undefined && sampleTime - previous <= gapSeconds ? 'lineTo' : 'moveTo';
          context[method](x(sampleTime), y(value));
          previous = sampleTime;
        }
        if (sampleTime > stop) break;
      }
      context.stroke();

      const cursor = Math.min(width - .5, Math.round(x(time)) + .5);
      context.strokeStyle = '#23322d';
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
      for (const [i, { panel, canvas, detail, status }] of panels.entries()) {
        const trace = eeg?.traces[i];
        const hasTrace = Boolean(trace?.times.length);
        panel.hidden = !recorded;
        canvas.hidden = !hasTrace;
        if (!hasTrace) delete canvas.dataset.cursorTime;
        detail.textContent = hasTrace
          ? `${trace.channel} (${eeg.filter}, µV) · ${windowLabel} s window · ±${eeg.scale} µV`
          : '';
        if (!eeg || !hasTrace) {
          status.textContent = eeg ? 'EEG unavailable for this view.' : 'No matched EEG for this take.';
        } else {
          const lastSample = trace.times[trace.values.findLastIndex(Number.isFinite)];
          const endsEarly = lastSample + gapSeconds < Math.min(eeg.conditionEnd, eeg.videoDuration);
          status.textContent = [eeg.seatMapping === 'provisional' && 'Seat assignment provisional',
            endsEarly && `EEG ends at ${lastSample.toFixed(2)} s.`].filter(Boolean).join(' · ');
        }
      }
      windowStatus.hidden = !eeg && !motionWindow;
      if (eeg) {
        const quality = eeg.alignment === 'estimated' ? 'Estimated condition window' : 'Condition window';
        windowStatus.textContent = `${quality} ${eeg.conditionStart.toFixed(2)} to ${eeg.conditionEnd.toFixed(2)} s` +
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
