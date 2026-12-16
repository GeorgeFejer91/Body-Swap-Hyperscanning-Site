const viewNames = { '1pp': '1PP', '3pp': '3PP', control: 'Control' };
const taskNames = { leader: 'Odd lead', follower: 'Even lead', freeflow: 'Joint' };
const timing = {
  historical: 'Archived markers', native_start_stop: 'Recorded markers',
  native_start_visual_stop: 'Recorded start, visual stop', visual_start_stop: 'Visual estimate',
  conflict: 'Conflicting markers', unknown: 'Timing unverified',
};

function describeTiming(record) {
  if (!record) return '';
  const duration = record.duration ?? record.end - record.start;
  return Number.isFinite(duration) ? `${duration.toFixed(1)} s phase · ${timing[record.basis]}` : timing[record.basis];
}

function hasFullDataset({ takes }) {
  const fullTrials = takes.filter(take => take.extent === 'full_trial' && take.views === 2);
  return new Set(fullTrials.map(take => take.trial)).size === 9;
}

function phase(kind, lines, description, take) {
  const box = document.createElement('button');
  box.type = 'button';
  box.className = `phase ${kind}`;
  if (take) box.value = take.key;
  box.dataset.label = description;
  for (const text of lines) {
    const label = document.createElement('span');
    label.dataset.fit = '';
    label.textContent = text;
    box.append(label);
  }
  return box;
}

function movementBoxes(trial, takes) {
  const [view, task] = trial.split('/')[1].split('_');
  const matches = takes.filter(take => take.trial === trial);
  // An interrupted take has its own clock and precedes its completed trial.
  matches.sort((a, b) => Number(b.extent === 'interrupted') - Number(a.extent === 'interrupted'));
  if (!matches.length) matches.push(undefined);
  return matches.map(take => {
    const mode = take?.label.startsWith('Viewing mode unresolved') ? '3PP?' : viewNames[view];
    const action = take?.extent === 'interrupted' ? 'Attempt' : taskNames[task];
    const description = take?.extent === 'interrupted' ? `${take.label} · ${taskNames[task]}`
      : take?.label ?? `${mode} · ${action}`;
    const box = phase('task', [mode, action], description, take);
    box.dataset.phase = trial;
    return box;
  });
}

function renderExperiment(track, pair, entry) {
  const { takes, trialOrder, plannedOrder, timeline } = entry;
  const note = document.getElementById('order-note');
  note.textContent = !trialOrder || timeline?.order === 'unverified' ? 'Task order is unverified. The grid shows the study design.'
    : plannedOrder ? 'Task order follows the study schedule for this pair.' : '';
  if (takes.some(t => t.label.startsWith('Viewing mode unresolved'))) {
    note.textContent += ' The two 3PP? clips have an unconfirmed viewing mode.';
  }
  note.hidden = !note.textContent;
  const order = trialOrder ?? Object.keys(viewNames).flatMap(view =>
    Object.keys(taskNames).map(task => `${pair}/${view}_${task}`));
  const gaze = when => phase('gaze', ['Eye gaze', when],
    `Eye gaze · ${when} movement tasks · Participants were asked to look into each other’s eyes`);
  function rest(i) {
    const state = i % 2 === 0 ? 'open' : 'closed';
    const instruction = state === 'open' ? 'Participants were asked to fixate on the floor cross'
      : 'Participants were asked to keep their eyes closed';
    const box = phase('rest', [`RS${i}`], `RS${i} · Resting state · Eyes ${state} · ${instruction}`);
    const icon = document.createElement('i');
    icon.className = `eye ${state}`;
    icon.setAttribute('aria-hidden', 'true');
    box.append(icon);
    return box;
  }
  const group = (...boxes) => {
    const row = document.createElement('div');
    row.className = 'phase-group';
    row.append(...boxes);
    return row;
  };
  const groups = [group(gaze('Before'), rest(0), rest(1), rest(2), rest(3))];
  for (let block = 0; block < 3; block++) {
    const tasks = [0, 1, 2].flatMap(i => movementBoxes(order[block * 3 + i], takes));
    groups.push(group(...tasks, rest(4 + 2 * block), rest(5 + 2 * block)));
  }
  groups.at(-1).append(gaze('After'));
  track.replaceChildren(...groups);
  const records = new Map(timeline?.phases.map(p => [p.replay ?? p.id, p]));
  let step = 0;
  for (const box of track.querySelectorAll('button')) {
    if (box.classList.contains('gaze')) {
      const before = !step;
      box.dataset.phase = pair + (before ? '/eyegazepre' : '/eyegazepost');
    } else if (box.classList.contains('rest')) {
      box.dataset.phase = pair + '/' + box.firstElementChild.textContent.toLowerCase();
    }
    const record = records.get(box.value) ?? records.get(box.dataset.phase);
    if (!box.hasAttribute('value')) {
      box.classList.add(record && !['unknown', 'conflict'].includes(record.basis) ? 'timed' : 'unknown');
    }
    box.dataset.step = String(step + 1);
    if (!box.value.includes('/attempt-')) step++;
    box.dataset.timing = describeTiming(record);
    const availability = box.value ? 'Replay' : 'No replay';
    const archive = record?.eeg?.length ? 'Archived EEG samples for ' + record.eeg.join(' and ') + '.' : '';
    box.dataset.availability = ['No replay for this phase.', archive].filter(Boolean).join(' ');
    box.title = [box.dataset.label, box.dataset.timing, availability, archive].filter(Boolean).join(' · ');
    box.setAttribute('aria-label', box.title);
  }
}

export function createExperiment(dyads, preferred, onChange, onSeek) {
  const full = document.getElementById('dyad-full');
  const partial = document.getElementById('dyad-partial');
  const track = document.getElementById('experiment');
  const nextReplay = document.getElementById('next-replay');
  let dyad;
  let active;
  let take;
  let playable;

  function selectPhase(box) {
    active?.removeAttribute('aria-current');
    active = box;
    active.setAttribute('aria-current', 'step');
    active.style.setProperty('--progress', '0%');
    take = dyads[dyad].takes.find(item => item.key === active.value);
    document.getElementById('phase-number').textContent = `Phase ${active.dataset.step} of 21`;
    document.getElementById('phase-evidence').textContent = active.dataset.timing;
    document.getElementById('condition-help').textContent = active.dataset.label;
    document.getElementById('phase-actions').hidden = Boolean(take);
    document.getElementById('replay-view').hidden = !take;
    if (!take) {
      document.getElementById('phase-availability').textContent = active.dataset.availability;
      document.getElementById('phase-catalogue').href = `./catalog/?dyad=${dyad}`;
      nextReplay.hidden = playable.length === 0;
      nextReplay.firstElementChild.textContent = following() ? 'Play next recording' : 'Play from start';
    }
    document.getElementById('current-trial').textContent =
      take ? `${playable.indexOf(active) + 1} of ${playable.length} · ${take.label}` : '';
  }

  function following() {
    return playable.find(box => active.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  nextReplay.addEventListener('click', () => {
    selectPhase(following() ?? playable[0]);
    active.focus();
    onChange(true);
  });

  function selectDyad(id, key) {
    dyad = id;
    const entry = dyads[dyad];
    full.value = '';
    partial.value = '';
    const picker = hasFullDataset(entry) ? full : partial;
    picker.value = dyad;
    renderExperiment(track, dyad, entry);
    playable = [...track.querySelectorAll('button[value]')];
    const exact = playable.find(box => box.value === key);
    const mapped = [...track.querySelectorAll('button')].find(box => box.dataset.phase === key);
    selectPhase(exact ?? mapped ?? playable[0] ?? track.querySelector('button'));
  }

  for (const picker of [full, partial]) {
    const placeholder = new Option('Choose dyad', '');
    placeholder.disabled = true;
    picker.replaceChildren(placeholder);
    picker.addEventListener('change', () => {
      selectDyad(picker.value);
      onChange();
    });
  }
  for (const [id, entry] of Object.entries(dyads).sort(([a], [b]) => a.localeCompare(b))) {
    const picker = hasFullDataset(entry) ? full : partial;
    picker.add(new Option(id.replace('-', '–') + (entry.takes.length ? '' : ' · Map only'), id));
  }
  for (const picker of [full, partial]) {
    picker.disabled = picker.length === 1;
    if (picker.disabled) picker.options[0].text = 'Unavailable';
  }
  track.addEventListener('click', event => {
    const box = event.target.closest('button');
    if (!box || box.disabled) return;
    if (box === active) {
      if (!take) return;
      const bounds = box.getBoundingClientRect();
      onSeek(event.detail ? (event.clientX - bounds.left) / bounds.width : 0);
      return;
    }
    selectPhase(box);
    onChange();
  });

  const requested = preferred?.split('/')[0];
  const initial = Object.hasOwn(dyads, requested) ? requested : (full.options[1] ?? partial.options[1]).value;
  selectDyad(initial, preferred);
  return {
    get dyad() { return dyad; },
    get take() { return take; },
    advance() {
      const next = following();
      if (!next) return false;
      selectPhase(next);
      return true;
    },
    restart() { selectPhase(playable[0]); },
    showTime(time, duration) {
      active.style.setProperty('--progress', `${100 * time / duration}%`);
    },
  };
}
