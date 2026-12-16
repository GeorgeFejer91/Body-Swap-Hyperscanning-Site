const viewNames = { '1pp': '1PP', '3pp': '3PP', control: 'Control' };
const taskNames = { leader: 'Odd lead', follower: 'Even lead', freeflow: 'Joint' };

function hasFullDataset({ takes }) {
  const fullTrials = takes.filter(take => take.extent === 'full_trial' && take.views === 2);
  return new Set(fullTrials.map(take => take.trial)).size === 9;
}

function phase(kind, lines, description, take) {
  const box = document.createElement('button');
  box.type = 'button';
  box.className = `phase ${kind}`;
  box.disabled = !take;
  if (take) box.value = take.key;
  box.title = take ? description : `${description} · No replay`;
  box.setAttribute('aria-label', box.title);
  for (const text of lines) {
    const label = document.createElement('span');
    label.dataset.fit = '';
    label.textContent = text;
    box.append(label);
  }
  return box;
}

function movementBoxes(trial, takes) {
  if (!trial) return [phase('task', ['Task'], 'Unresolved task')];
  const [view, task] = trial.split('/')[1].split('_');
  const matches = takes.filter(take => take.trial === trial);
  // An interrupted take has its own clock and precedes its completed trial.
  matches.sort((a, b) => Number(b.extent === 'interrupted') - Number(a.extent === 'interrupted'));
  if (!matches.length) matches.push(undefined);
  return matches.map(take => {
    const mode = take?.label.startsWith('Viewing mode unresolved') ? 'Unknown' : viewNames[view];
    const action = take?.extent === 'interrupted' ? 'Attempt' : taskNames[task];
    return phase('task', [mode, action], take?.label ?? `${mode} · ${action}`, take);
  });
}

function renderExperiment(track, entry) {
  const { takes, trialOrder, plannedOrder } = entry;
  const note = document.getElementById('order-note');
  note.textContent = !trialOrder ? 'Task order is unverified. Available replays are grouped first.'
    : plannedOrder ? 'Task order follows the study schedule for this pair.' : '';
  note.hidden = !note.textContent;
  const order = trialOrder ?? [...new Set(takes.map(take => take.trial))];
  const gaze = when => phase('gaze', ['Eye', 'gazing'], `Eye gazing · ${when}`);
  function rest(i) {
    const state = i % 2 === 0 ? 'open' : 'closed';
    const box = phase('rest', [`RS${i}`], `RS${i} · Resting state · Eyes ${state}`);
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
}

export function createExperiment(dyads, preferred, onChange, onSeek) {
  const full = document.getElementById('dyad-full');
  const partial = document.getElementById('dyad-partial');
  const track = document.getElementById('experiment');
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
    document.getElementById('current-trial').textContent =
      `${playable.indexOf(active) + 1} of ${playable.length} · ${take.label}`;
  }

  function selectDyad(id, key) {
    dyad = id;
    const entry = dyads[dyad];
    full.value = '';
    partial.value = '';
    const picker = hasFullDataset(entry) ? full : partial;
    picker.value = dyad;
    renderExperiment(track, entry);
    playable = [...track.querySelectorAll('button[value]')];
    selectPhase(playable.find(box => box.value === key) ?? playable[0]);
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
  for (const [id, entry] of Object.entries(dyads)) {
    const picker = hasFullDataset(entry) ? full : partial;
    picker.add(new Option(id.replace('-', '–'), id));
  }
  for (const picker of [full, partial]) {
    picker.disabled = picker.length === 1;
    if (picker.disabled) picker.options[0].text = 'Unavailable';
  }
  track.addEventListener('click', event => {
    const box = event.target.closest('button[value]');
    if (!box || box.disabled) return;
    if (box === active) {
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
      const next = playable[playable.indexOf(active) + 1];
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
