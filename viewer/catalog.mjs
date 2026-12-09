import { prepare, layout } from '@chenglou/pretext';

const get = id => document.getElementById(id);
const dyad = get('dyad-filter');
const view = get('view-filter');
const availability = get('preview-filter');
const unresolved = 'Role unresolved';
const viewNames = { '1pp': 'First-person swap', '3pp': 'Third-person swap', control: 'Control' };
const taskNames = { leader: 'Odd leader task', follower: 'Even leader task', freeflow: 'Joint action' };
const replayNames = {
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
    const eeg = row.eeg_wearers === null ? 'EEG overlap unverified'
      : `EEG in window for ${row.eeg_wearers} of ${row.eeg_assessed_wearers ?? 2} checked wearers`;
    const ecg = row.ecg_streams
      ? `${row.ecg_streams} linked ECG streams`
      : row.unlinked_ecg_streams ? 'ECG clock unlinked' : 'ECG overlap unverified';
    details.append(fitted('p', `${eeg} · ${ecg}`));
  }
  if (row.exact_rating_cells) details.append(fitted('p', `${row.exact_rating_cells} trial-linked ratings`));
  const reels = element('div');
  if (row.replays.length) {
    const actions = element('ul');
    for (const replay of row.replays) {
      const item = element('li');
      const text = replayNames[replay.extent];
      item.append(replaysOnline ? link(text, `../?trial=${encodeURIComponent(replay.key)}`,
        `${text} for ${row.dyad}, ${viewNames[row.view]}, ${taskNames[row.task]}`) :
        fitted('p', `${text.replace('Play', 'Verified')} · publication pending`));
      item.append(fitted('p', replay.views === 2 ? 'Motion and both EEG views' :
        replay.views === 1 ? 'Motion and one EEG view' : 'Motion'));
      actions.append(item);
    }
    reels.append(actions);
  } else reels.append(fitted('p', 'Replay unavailable'));
  li.append(header, details, reels);
  return li;
}

function showTrials(trials) {
  const items = trials.filter(row => (!dyad.value || row.dyad === dyad.value) &&
    (!view.value || row.view === view.value) &&
    (!availability.value || (availability.value === 'available') === Boolean(row.replays.length)));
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
  const publication = await loadPublication();
  replaysOnline = publication.replays === true;
  dyad.append(...catalogue.dyads.map(id => new Option(id.replace('-', '–'), id)));
  const requested = new URL(location.href).searchParams.get('dyad');
  dyad.value = catalogue.dyads.includes(requested) ? requested : catalogue.trials.find(t => t.replays.length).dyad;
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
