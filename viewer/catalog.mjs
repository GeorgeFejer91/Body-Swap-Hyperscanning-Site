import { prepare, layout } from '@chenglou/pretext';

const get = id => document.getElementById(id);
const dyad = get('dyad-filter');
const view = get('view-filter');
const availability = get('preview-filter');
const unresolved = 'Role unresolved';
const viewNames = { '1pp': 'First-person swap', '3pp': 'Third-person swap', control: 'Control' };
const taskNames = { leader: 'Odd leader task', follower: 'Even leader task', freeflow: 'Joint action' };
const replayNames = {
  blender: 'Play Blender preview',
  full_trial: 'Play full trial', excerpt: 'Play excerpt', interrupted: 'Play interrupted attempt',
  camera_window: 'Play camera window',
};
const units = new Intl.NumberFormat('en', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 2 });
const catalogFitCache = new Map();
let fitFrame;
let replaysOnline = false;

function fitText() {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => {
    if (typeof Intl.Segmenter !== 'function') return;
    const measures = [...document.querySelectorAll('[data-fit]')].map(node => {
      const style = getComputedStyle(node);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const spacing = parseFloat(style.letterSpacing) || 0;
      const key = JSON.stringify([node.textContent, font, spacing]);
      let prepared = catalogFitCache.get(key);
      if (!prepared) {
        if (catalogFitCache.size >= 256) catalogFitCache.clear();
        prepared = prepare(node.textContent, font, { letterSpacing: spacing });
        catalogFitCache.set(key, prepared);
      }
      const width = Math.max(1, node.clientWidth - 1);
      return [node, layout(prepared, width, parseFloat(style.lineHeight)).height];
    });
    for (const [node, height] of measures) node.style.minBlockSize = `${height}px`;
  });
}

function element(tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function fitted(tag, text) {
  const node = element(tag, text);
  node.dataset.fit = '';
  return node;
}

function link(text, href, label, download = false) {
  const node = element('a', text);
  node.href = href;
  if (label) node.setAttribute('aria-label', label);
  if (download) node.download = '';
  return node;
}

function showTrial(row) {
  const li = element('li');
  const header = element('div');
  const heading = fitted('h3', `${row.dyad.replace('-', '–')} · ${viewNames[row.view]}`);
  header.append(heading, fitted('p', taskNames[row.task]));
  const details = element('div');
  const roles = row.participants.map(p => {
    const evidence = p.role || (p.role_candidate ? `${p.role_candidate} candidate` : unresolved);
    return `${p.id} ${evidence.toLowerCase()}`;
  });
  details.append(fitted('p', row.camera), fitted('p', roles.join(' · ')));
  if (row.eeg_wearers !== null || row.ecg_streams !== null) {
    const assessedWearers = row.eeg_assessed_wearers ?? 2;
    const nativeClockWearers = row.eeg_native_clock_assessed_wearers ?? 0;
    const allNative = nativeClockWearers > 0 && nativeClockWearers === assessedWearers;
    const window = allNative ? 'native-clock window' : 'window';
    const clockNote = nativeClockWearers && !allNative ? ` · Native clock checked for ${nativeClockWearers}` : '';
    const mixedBounds = row.eeg_native_start_visual_end;
    const missingTail = mixedBounds && mixedBounds.uncovered_tail_s >= .05;
    let eeg = row.eeg_wearers === null ? 'EEG overlap unverified'
      : `EEG in ${window} for ${row.eeg_wearers} of ${assessedWearers} checked wearers${clockNote}`;
    if (missingTail) eeg = `Partial EEG for ${row.eeg_wearers} of ${assessedWearers} checked wearers`;
    const ecgEvidence = row.ecg_evidence;
    let ecg = row.ecg_streams
      ? `${row.ecg_streams} ECG ${row.ecg_streams === 1 ? 'stream overlaps' : 'streams overlap'} the trial clock`
      : row.unlinked_ecg_streams ? 'ECG trial clock unlinked' : 'ECG overlap unverified';
    if (ecgEvidence?.linked_raw_layout_unresolved) {
      ecg += ecgEvidence.linked_raw_layout_unresolved === row.ecg_streams
        ? ' · Raw layout unresolved' : ` · Raw layout unresolved for ${ecgEvidence.linked_raw_layout_unresolved}`;
    }
    if (ecgEvidence?.unlinked_packet_streams) {
      const { unlinked_packet_streams: streams, unlinked_packet_wearers: wearers } = ecgEvidence;
      ecg = `${row.ecg_streams ? `${ecg} · ` : ''}${streams} ECG packet ${streams === 1 ? 'stream' : 'streams'}` +
        ` · Trial clock unlinked${wearers ? ` · ${wearers} ${wearers === 1 ? 'wearer' : 'wearers'} identified` : ' · Wearer unverified'}`;
    }
    details.append(fitted('p', `${eeg} · ${ecg}`));
    if (mixedBounds) {
      const tail = missingTail ? ` · Final ${mixedBounds.uncovered_tail_s.toFixed(1)} s unavailable` : '';
      details.append(fitted('p', `Native Start · Visual end${tail}`));
    }
  }
  if (row.cardiac_scalar_coverage) {
    const { heart_rate_streams: heartRate, rr_streams: rr, unattributed_streams: unattributed } = row.cardiac_scalar_coverage;
    const types = [];
    if (heartRate) types.push(`Reported heart rate (${heartRate})`);
    if (rr) types.push(`Reported R–R (${rr})`);
    const records = types.join(' · ');
    const wearerNote = unattributed ? ` · Wearer unverified for ${unattributed} ${unattributed === 1 ? 'stream' : 'streams'}` : '';
    details.append(fitted('p', `${records} · Trial clock linked${wearerNote}`));
  }
  if (row.checked_empty_cardiac_scalar_streams) {
    const empty = row.checked_empty_cardiac_scalar_streams;
    const streams = empty === 1 ? 'cardiac stream' : 'cardiac streams';
    details.append(fitted('p', `No reported observations in ${empty} checked ${streams}`));
  }
  if (row.exact_rating_cells) details.append(fitted('p', `${row.exact_rating_cells} trial-linked ratings`));
  const reels = element('div');
  if (row.replays.length) {
    const actions = element('ul');
    for (const replay of row.replays) {
      const item = element('li');
      const text = replayNames[replay.extent];
      const source = replay.archive ? '&archive=1' : '';
      item.append(replaysOnline ? link(text, `../?trial=${encodeURIComponent(replay.key)}${source}`,
        `${text} for ${row.dyad}, ${viewNames[row.view]}, ${taskNames[row.task]}`) :
        fitted('p', `${text.replace('Play', 'Verified')} · publication pending`));
      const eeg = replay.views === 2 ? 'EEG for both' : replay.views === 1 ? 'EEG for one' : '';
      item.append(fitted('p', ['Motion', eeg, replay.ecg && 'ECG'].filter(Boolean).join(' · ')));
      actions.append(item);
    }
    reels.append(actions);
  } else reels.append(fitted('p', 'Replay unavailable'));
  li.append(header, details, reels);
  return li;
}

function matchesCoverage(row) {
  if (availability.value === 'synchronized') {
    return row.replays.some(r => r.extent === 'blender' && r.views && r.ecg);
  }
  return !availability.value || (availability.value === 'available') === Boolean(row.replays.length);
}

function showTrials(trials) {
  const items = trials.filter(row => (!dyad.value || row.dyad === dyad.value) &&
    (!view.value || row.view === view.value) &&
    matchesCoverage(row));
  get('trial-rows').replaceChildren(...items.map(showTrial));
  get('trial-count').textContent = `${items.length} of ${trials.length} planned trials`;
  fitText();
}

function showTables(tables) {
  const rows = tables.map(({ title, path, description, rows }) => {
    const li = element('li');
    li.append(fitted('h3', title), fitted('p', description), link(`CSV · ${rows.toLocaleString('en')} rows`, path,
      `Download ${title}, ${rows.toLocaleString('en')} rows in CSV format`, true));
    return li;
  });
  get('table-rows').replaceChildren(...rows);
}

async function loadPublication() {
  const flag = await fetch('./published-downloads.json');
  if (!flag.ok) throw new Error('Publication status could not be opened.');
  return flag.json();
}

function showArchives(downloads, publication) {
  const status = get('archive-status');
  const published = new Map(publication.assets.map(asset => [asset.name, asset]));
  const rows = downloads.map(({ asset, bytes, sha256 }) => {
    const info = published.get(asset);
    const valid = info && info.sha256 === sha256 && Number(info.bytes) === Number(bytes);
    const row = element('li');
    row.append(fitted('h3', asset), fitted('p', units.format(bytes / 1e6)),
      valid ? link('Download archive', info.url, `Download ${asset}`) : fitted('p', 'Publication pending'));
    return [row, Boolean(valid)];
  });
  const total = rows.filter(([, online]) => online).length;
  status.textContent = `${total} of ${downloads.length} archives published.`;
  get('archive-rows').replaceChildren(...rows.map(([row]) => row));
  fitText();
}

try {
  const response = await fetch('./catalog.json');
  if (!response.ok) throw new Error('Catalogue index could not be opened.');
  const catalogue = await response.json();
  async function index(folder) {
    try {
      const response = await fetch('../assets/study/' + folder + '/index.json', { cache: 'no-cache' });
      if (response.ok) return await response.json();
    } catch (error) {
      console.warn('Preview index unavailable', folder, error);
    }
    return {};
  }
  const [{ dyads = {} }, { replays = {} }] = await Promise.all([index('motion'), index('ecg')]);
  for (const row of catalogue.trials) {
    const take = dyads[row.dyad]?.takes.find(t => t.key === row.id);
    for (const replay of row.replays) {
      replay.archive = replay.key === take?.key;
      replay.ecg = Boolean(replays[replay.key]);
    }
    if (take) row.replays.unshift({ key: take.key, extent: 'blender', views: take.views,
      ecg: Boolean(take.motion.ecg || (take.motion.clock && replays[take.key])) });
  }
  const publication = await loadPublication();
  replaysOnline = publication.replays === true;
  dyad.append(...catalogue.dyads.map(id => new Option(id.replace('-', '–'), id)));
  const query = new URL(location.href).searchParams;
  const requested = query.get('dyad');
  if (query.get('coverage') === 'synchronized') availability.value = 'synchronized';
  dyad.value = catalogue.dyads.includes(requested) ? requested :
    availability.value ? '' : catalogue.trials.find(t => t.replays.length).dyad;
  for (const control of [dyad, view, availability]) {
    control.disabled = false;
    control.addEventListener('change', () => showTrials(catalogue.trials));
  }
  showTables(catalogue.tables);
  showTrials(catalogue.trials);
  document.fonts.ready.then(fitText);
  new ResizeObserver(fitText).observe(document.querySelector('main'));
  showArchives(catalogue.downloads, publication);
} catch (error) {
  get('trial-count').textContent = 'The catalogue could not load. The CSV files are available below.';
  get('archive-status').textContent = 'Archive availability could not be checked.';
  console.error(error);
}
