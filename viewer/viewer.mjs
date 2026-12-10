import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { prepare, layout } from '@chenglou/pretext';
import { patchGeometry, plugAngle } from './patch.mjs';
import { decodeReplay } from './replay-format.mjs';
import { mergeRigidMeshes } from './rigid-meshes.mjs';
import sampleDyads from './replay-dyads.json' with { type: 'json' };
import { applyRecordingFrame, captureRestPose, curtainDeploymentAt, describeRoles, isRecordingJoint, overlayRecording, prepareRecording, restoreRestPose } from './recording.mjs';
import { createEegReplay, prepareEeg } from './eeg-replay.mjs';

const get = id => document.getElementById(id);
const stage = get('stage');
const canvas = get('scene');
const controlsPanel = get('controls');
const sceneMessage = get('scene-message');
const dyad = get('dyad');
const trial = get('trial');
const conditionHelp = get('condition-help');
const headset = get('headset');
const playback = get('play');
const videoPatch = get('video-patch');
const patchHelp = get('patch-help');
const jointToggle = get('joints');
const timeline = get('movement-time');
const timeDisplay = get('time-display');
const replayStatus = get('replay-status');
const eeg = createEegReplay();
const textMeasures = [...document.querySelectorAll('[data-fit]')];
const participantViewTitles = document.querySelectorAll('[data-participant-seat]');
const extentLabels = {
  full_trial: 'Full trial', excerpt: 'Excerpt', interrupted: 'Interrupted attempt', camera_window: 'Camera window',
};
const reviewedReplayPaths = new Map([
  ['control-a', 'replays/control-a.bin.gz?v=4'],
  ['swap-open-a', 'replays/swap-open-a.bin.gz?v=13'],
]);
const sampleEntries = Object.fromEntries(Object.entries(sampleDyads).map(([id, entry]) => {
  const { participants, takes } = entry;
  return [[participants.B, participants.A].join('-'), { participants,
    takes: takes.map(key => ({ key, label: key, sample: id,
      path: reviewedReplayPaths.get(key) ?? `replays/${key}.bin.gz?v=2` })) }];
}));
let replayDyads = sampleEntries;
const reviewedMotion = {
  '025-026/3pp_follower': {
    path: reviewedReplayPaths.get('swap-open-a'),
    referenceSha256: 'e3d632b1fbcaf22d327c7fe846d54df41a0c6db4c4440799561b29a0ffd93d65',
    rigModelSha256: '6a7b1fc02f227c9cc9608205ab403f17e6253853e3bbd89b10fbb647714bb496',
    firstFrame: 0,
  },
  '027-028/3pp_follower': {
    path: 'replay-reviews/027-028-3pp-follower-pose.bin.gz?v=1',
    joints: /^[AB]_(BodyRoot|Torso|Head|(Left|Right)(Hip|Knee|Ankle))$/,
    referenceSha256: '1066bb94c900a12e3a7cf13f335a354b4cb8f1d26d80d0b5f2fe5a0da0b3faf7',
    rigModelSha256: '6a7b1fc02f227c9cc9608205ab403f17e6253853e3bbd89b10fbb647714bb496',
    firstFrame: 0,
  },
  '065-066/control_follower': {
    path: reviewedReplayPaths.get('control-a'),
    referenceSha256: '00de2695ac5b49ad3b141870306ac5cd1e5dd32df9a9c37f26abb2fd71865aee',
    rigModelSha256: '6a7b1fc02f227c9cc9608205ab403f17e6253853e3bbd89b10fbb647714bb496',
    firstFrame: 3,
  },
};

async function loadReviewedMotion(take, recording, model, signal) {
  const review = Object.hasOwn(reviewedMotion, take.key) && reviewedMotion[take.key];
  if (!review || recording.reference?.sha256 !== review.referenceSha256 ||
      recording.rigModelSha256 !== review.rigModelSha256) return;

  try {
    const response = await fetch(new URL(review.path, import.meta.url), { signal });
    if (!response.ok || !response.body) throw new Error('The reviewed motion could not be opened.');
    const decoded = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(decoded).arrayBuffer());
    if (signal.aborted) return;
    const correction = prepareRecording(decodeReplay(bytes), model);
    if (review.joints) correction.bindings = correction.bindings.filter(({ node }) => review.joints.test(node.name));
    overlayRecording(recording, correction, review.firstFrame);
  } catch (error) {
    if (!signal.aborted) console.warn('Using the released motion for this trial.', error);
  }
}

async function loadCatalog() {
  try {
    const response = await fetch(new URL('./replay-library/index.json', import.meta.url), { cache: 'no-cache' });
    if (!response.ok) return;
    const { dyads } = await response.json();
    if (Object.keys(dyads).length) replayDyads = dyads;
  } catch (error) {
    console.warn('Replay library unavailable. Using the study samples.', error);
  }
}

function updateParticipantViewTitles() {
  const { participants } = replayDyads[dyad.value];
  for (const title of participantViewTitles) {
    title.textContent = `Participant ${participants[title.dataset.participantSeat]}’s view`;
  }
  get('eeg-a-title').textContent = `EEG for participant ${participants.A}`;
  get('eeg-b-title').textContent = `EEG for participant ${participants.B}`;
}

function updateTrialOptions(preferred) {
  const { takes } = replayDyads[dyad.value];
  trial.replaceChildren(...takes.map(take => new Option(take.label, take.key)));
  if (takes.some(take => take.key === preferred)) trial.value = preferred;
  updateParticipantViewTitles();
}

function sizeLabels() {
  if (typeof Intl.Segmenter !== 'function') return;
  const signature = new Map();
  function measure() {
    const measurements = textMeasures.map(label => {
      const style = getComputedStyle(label);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const spacing = parseFloat(style.letterSpacing) || 0;
      const text = label.textContent.trim();
      const key = JSON.stringify([text, font, spacing]);
      let prepared = signature.get(key);
      if (!prepared) {
        if (signature.size >= 24) signature.clear();
        prepared = prepare(text, font, { letterSpacing: spacing });
        signature.set(key, prepared);
      }
      if (!label.clientWidth) return [label, ''];
      const width = Math.max(1, label.clientWidth - 1);
      const lineHeight = parseFloat(style.lineHeight);
      const { height } = layout(prepared, width, lineHeight);
      return [label, `${height}px`];
    });
    for (const [label, height] of measurements) {
      if (label.style.minBlockSize !== height) label.style.minBlockSize = height;
    }
  }
  let pending = false;
  function scheduleMeasure() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      measure();
    });
  }
  document.fonts.ready.then(() => {
    const observer = new ResizeObserver(scheduleMeasure);
    textMeasures.forEach(label => observer.observe(label));
    const changes = new MutationObserver(scheduleMeasure);
    for (const label of textMeasures) {
      changes.observe(label, { subtree: true, childList: true, characterData: true });
    }
    scheduleMeasure();
  });
}

function instanceRepeatedMeshes(root, candidates) {
  const groups = new Map();
  for (const mesh of candidates) {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.children.length) continue;
    const key = `${mesh.geometry.id}/${mesh.material.id}`;
    const group = groups.get(key) ?? [];
    group.push(mesh);
    groups.set(key, group);
  }

  root.updateWorldMatrix(true, true);
  const local = root.matrixWorld.clone().invert();
  for (const [first, ...others] of groups.values()) {
    if (!others.length) continue;
    const parts = [first, ...others];
    const batch = new T.InstancedMesh(first.geometry, first.material, parts.length);
    batch.name = first.name;
    const matrix = new T.Matrix4();
    parts.forEach((part, index) => {
      batch.setMatrixAt(index, matrix.multiplyMatrices(local, part.matrixWorld));
      part.removeFromParent();
    });
    batch.computeBoundingSphere();
    root.add(batch);
  }
}

async function start() {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.01;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = T.PCFShadowMap;

  const scene = new T.Scene();
  scene.background = new T.Color('#c6c2bf');
  scene.add(new T.HemisphereLight('#f8f8ff', '#b5a99c', 2.05));
  const key = new T.DirectionalLight('#fff0df', 2.18);
  key.position.set(-2.05, 5.5, 2.65);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2, near: .5, far: 9 });
  key.shadow.radius = 3.6;
  key.shadow.intensity = .73;
  key.shadow.normalBias = .010;
  key.shadow.bias = -.00012;
  scene.add(key);
  const fill = new T.DirectionalLight('#e4f0ff', .66);
  fill.position.set(1.7, 2.6, -2.9);
  scene.add(fill);
  const ground = new T.Mesh(new T.PlaneGeometry(200, 200),
    new T.MeshStandardMaterial({ color: '#8f8c90', roughness: .97 }));
  ground.position.y = -.006;
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const gltf = await new GLTFLoader().loadAsync(new URL('./setup.glb?v=6', import.meta.url).href);
  const model = gltf.scene;
  // Small repeated headset parts and curtain links follow their existing parent.
  // Batch their draws without combining any articulated body joints.
  for (const seat of ['A', 'B']) {
    for (const name of [`${seat}_SMARTING`, `${seat}_VIVE`, `EEG_Laptop_${seat}`, `VIVE_Laptop_${seat}`]) {
      const root = model.getObjectByName(name);
      const parts = [];
      root.traverse(part => parts.push(part));
      instanceRepeatedMeshes(root, parts);
    }
  }
  const divider = model.getObjectByName('Curtain_Divider');
  instanceRepeatedMeshes(divider, divider.children.filter(part => part.name.startsWith('Curtain_chain_link')));
  model.traverse(part => {
    if (!part.isMesh) return;
    if (part.isSkinnedMesh) part.frustumCulled = false;
    part.castShadow = part.name !== 'Lab_Floor' && !part.name.startsWith('Tape_') &&
      !part.name.startsWith('Keyboard_key');
    part.receiveShadow = part.name === 'Lab_Floor';
  });
  scene.add(model);

  const curtainFabric = divider.getObjectByName('Curtain_Fabric') ?? divider;
  const curtainRoll = divider.getObjectByName('Curtain_Roll');
  const deployedRadius = curtainRoll?.scale.x;
  const lab = model.getObjectByName('Lab_Apparatus');
  const researcher = model.getObjectByName('Researcher_Control_Station');
  const researcherJoints = researcher.userData.joints.map(name => researcher.getObjectByName(name));
  const eyeCamera = new T.PerspectiveCamera(88, 320 / 284, .040, 18);
  const eyeTarget = new T.Vector3();

  const eyePanes = ['a', 'b'].map(label => {
    const canvas = get('pov-' + label);
    const eyeRenderer = new T.WebGLRenderer({ canvas });
    eyeRenderer.setSize(canvas.width, canvas.height, false);
    eyeRenderer.toneMapping = renderer.toneMapping;
    eyeRenderer.toneMappingExposure = renderer.toneMappingExposure;
    return {
      canvas,
      renderer: eyeRenderer,
      summary: get('pov-' + label + '-source'),
      role: get('pov-' + label + '-role'),
      noSignal: canvas.nextElementSibling,
    };
  });

  const machineLabels = [...get('machine-labels').children].map(label => {
    const machine = model.getObjectByName(label.dataset.node);
    const anchor = machine.getWorldPosition(new T.Vector3());
    anchor.y = 1.12;
    anchor.z -= .145;
    return { label, anchor };
  });
  const labelPosition = new T.Vector3();
  const stations = ['A', 'B'];
  const cameraSources = stations.map((label, index) => {
    const route = model.getObjectByName('Camera_' + label + '_Video_Connection');
    const lead = route.getObjectByName(label + '_Camera_Floor_Lead');
    const cable = route.getObjectByName(label + '_Patch_Cable');
    const position = lead.geometry.getAttribute('position');
    const { leadSegments } = route.userData;
    const ringSize = position.count / (leadSegments + 1);
    // Keep the table end fixed while the camera end follows the moving headset.
    const weights = Float32Array.from({ length: position.count }, (_, vertex) =>
      1 - T.MathUtils.smoothstep(Math.floor(vertex / ringSize) / leadSegments, 0, .4));
    position.setUsage(T.DynamicDrawUsage);
    lead.frustumCulled = false;
    lead.castShadow = cable.castShadow = false;
    cable.material.toneMapped = false;
    lead.material.toneMapped = false;
    return {
      spec: route.userData,
      colorName: index === 0 ? 'green' : 'red',
      cable,
      lead,
      position,
      weights,
      restPositions: position.array.slice(),
      restExit: new T.Vector3(...route.userData.headEnd),
      previousOffset: new T.Vector3(Infinity, Infinity, Infinity),
      route,
      plug: route.getObjectByName(label + '_Camera_Plug'),
      mount: model.getObjectByName(label + '_External_Camera'),
      socket: model.getObjectByName(label + '_Camera_Cable_Exit'),
      head: model.getObjectByName(label + '_Head'),
    };
  });

  const laptopOutlines = stations.map(label => {
    const outlines = [];
    model.getObjectByName('VIVE_Laptop_' + label).traverse(part => {
      if (part.name.startsWith('Camera_Feed_Outline')) {
        outlines.push(part);
        part.children.forEach(glow => {
          glow.castShadow = false;
          glow.material.toneMapped = false;
        });
      }
    });
    return outlines;
  });
  const equipment = stations.flatMap(label => [
    model.getObjectByName(label + '_VIVE'), model.getObjectByName(label + '_VIVE_Tether'),
    model.getObjectByName(label + '_VIVE_Link_To_Own_Laptop'),
  ]);
  let laptopFeeds = [cameraSources[1], cameraSources[0]];
  const socketOffset = new T.Vector3();
  const cameraOrigin = new T.Vector3(0, .007, .048);
  const armParts = ['Shoulder', 'Elbow', 'Wrist'];
  const markerShape = new T.SphereGeometry(.027, 12, 8);
  const markerPaint = new T.MeshBasicMaterial({ color: '#ffc651', depthTest: false });
  for (const seat of ['A', 'B']) {
    for (const side of ['Left', 'Right']) {
      for (const part of armParts) {
        const marker = new T.Mesh(markerShape, markerPaint);
        marker.layers.set(1);
        marker.renderOrder = 1;
        model.getObjectByName(`${seat}_${side}${part}`).add(marker);
      }
    }
  }

  const batchBoundaries = new Set([lab, divider, curtainFabric, curtainRoll, ...equipment, ...researcherJoints,
    ...cameraSources.flatMap(({ lead, cable, plug }) => [lead, cable, plug]), ...laptopOutlines.flat(),
    ...stations.map(seat => model.getObjectByName(`Participant_${seat}`))]);
  mergeRigidMeshes(model, node => batchBoundaries.has(node) || isRecordingJoint(node.name));

  let recording;
  let request;
  let condition;
  let role;
  let view = 'setup';
  let time = 0;
  let clockStart;
  let animationRequest;
  let shownTime;
  let shadowUpdatedAt = -Infinity;
  let framesSinceShadow = 0;
  let curtainDeployment;
  const observedCanvases = [canvas, ...eyePanes.map(pane => pane.canvas)];
  const visibleCanvases = new Set(observedCanvases);
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 30);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.minPolarAngle = .055;
  orbit.maxPolarAngle = Math.PI * .505;
  orbit.minZoom = .65;
  orbit.maxZoom = 4;
  orbit.zoomSpeed = .85;

  const presets = {
    // View the setup from the desk side so the odd-numbered wearer (B) is on screen-left.
    setup: { focus: [0, .93, -.62], eye: [-.44, 7.5, -5.99], width: 3.52, height: 2.9,
      description: 'Participants face each other with odd-numbered Participant B on the left in the default view' },
    bench: { focus: [0, .88, -1.38], eye: [.35, 2.65, -.08], width: 2.96, height: 1.35,
      description: 'Seated researcher manually switching the camera leads at the control desk' },
  };

  function followCameraLeads() {
    for (const { route, lead, position, weights, restPositions, restExit, previousOffset, socket } of cameraSources) {
      if (!lead.visible) continue;
      socket.getWorldPosition(socketOffset);
      route.worldToLocal(socketOffset).sub(restExit);
      if (socketOffset.distanceToSquared(previousOffset) < .00000001) continue;
      previousOffset.copy(socketOffset);
      for (let vertex = 0; weights[vertex] > 0; vertex++) {
        const i = vertex * 3;
        const weight = weights[vertex];
        position.setXYZ(vertex, restPositions[i] + weight * socketOffset.x,
          restPositions[i + 1] + weight * socketOffset.y, restPositions[i + 2] + weight * socketOffset.z);
      }
      position.needsUpdate = true;
    }
  }

  function render() {
    if (lab.visible) followCameraLeads();
    // Keep the curtain roller out of the desk close-up.
    divider.visible = view !== 'bench';
    renderer.render(scene, camera);
    divider.visible = true;
    if (view === 'bench') {
      for (const {label, anchor} of machineLabels) {
        labelPosition.copy(anchor).project(camera);
        label.style.left = `${50 * (1 + labelPosition.x)}%`;
        label.style.top = `${50 * (1 - labelPosition.y)}%`;
      }
    }
  }

  function renderEyes(visibleOnly) {
    const labWasVisible = lab.visible;
    lab.visible = false;
    for (const [recipient, pane] of eyePanes.entries()) {
      if (visibleOnly && !visibleCanvases.has(pane.canvas)) continue;
      const source = laptopFeeds[recipient];
      if (!source) continue;
      const { head, mount } = source;
      eyeCamera.position.copy(cameraOrigin);
      mount.localToWorld(eyeCamera.position);
      eyeTarget.set(0, -.77, 1.19);
      head.localToWorld(eyeTarget);
      eyeCamera.lookAt(eyeTarget);
      head.visible = false;
      pane.renderer.render(scene, eyeCamera);
      head.visible = true;
    }
    lab.visible = labWasVisible;
  }

  function renderScene(visibleOnly = false) {
    if (!visibleOnly || visibleCanvases.has(canvas)) {
      const now = performance.now();
      if (!visibleOnly || (++framesSinceShadow >= 4 && now - shadowUpdatedAt >= 125)) {
        renderer.shadowMap.needsUpdate = true;
        shadowUpdatedAt = now;
        framesSinceShadow = 0;
      }
      render();
    }
    renderEyes(visibleOnly);
  }

  const visibility = new IntersectionObserver(entries => {
    let entered = false;
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        visibleCanvases.add(target);
        entered = true;
      } else {
        visibleCanvases.delete(target);
      }
    }
    if (entered && clockStart === undefined) renderScene(true);
  });
  observedCanvases.forEach(canvas => visibility.observe(canvas));

  function fit() {
    const aspect = canvas.clientWidth / canvas.clientHeight;
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    const preset = presets[view];
    const visibleHeight = Math.max(preset.height, preset.width / aspect) / .86;
    Object.assign(camera, {
      left: -visibleHeight * aspect / 2, right: visibleHeight * aspect / 2,
      top: visibleHeight / 2, bottom: -visibleHeight / 2,
    });
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    render();
  }

  function updateView(next = 'setup') {
    view = next;
    const preset = presets[view];
    orbit.target.set(...preset.focus);
    camera.position.set(...preset.eye);
    camera.zoom = 1;
    stage.dataset.view = view;
    renderer.shadowMap.needsUpdate = true;
    orbit.update();
    fit();
  }

  const timeFormatter = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function formatTime(seconds) {
    const tenths = Math.round(seconds * 10);
    const mins = Math.floor(tenths / 600);
    const rest = timeFormatter.format((tenths % 600) / 10).padStart(4, '0');
    return `${mins}:${rest}`;
  }

  function showTime(force = false) {
    const tenth = Math.round(time * 10);
    if (!force && tenth === shownTime) return;
    shownTime = tenth;
    timeline.value = String(time);
    const seconds = timeFormatter.format(time);
    timeline.setAttribute('aria-valuetext', `${seconds} seconds`);
    timeDisplay.textContent = `${formatTime(time)} / ${formatTime(recording.length)}`;
  }

  function showFrame(seconds, exact = false) {
    time = seconds;
    showTime(exact);
    // Sample at the display frame's elapsed time using the recorded source clock.
    const sourceTime = recording.start + time;
    eeg.show(sourceTime);
    if (!exact && !visibleCanvases.size) return;
    applyRecordingFrame(recording, sourceTime);
    if (recording.curtainKeyframes) {
      showCurtain(curtainDeploymentAt(recording.curtainKeyframes, sourceTime));
    }
    renderScene(!exact);
  }

  function updateRoles() {
    const [roleA, roleB] = describeRoles(role);
    get('role-a').textContent = roleA;
    get('role-b').textContent = roleB;
    const { A, B } = replayDyads[dyad.value].participants;
    get('identity-a').textContent = `Participant ${A}`;
    get('identity-b').textContent = `Participant ${B}`;
    eyePanes[0].role.textContent = roleA;
    eyePanes[1].role.textContent = roleB;
    stage.dataset.task = role ?? 'unresolved';
  }

  async function loadRecording() {
    const { participants, takes } = replayDyads[dyad.value];
    const take = takes[trial.selectedIndex];
    condition = take.condition ?? take.key.slice(0, take.key.lastIndexOf('-'));
    role = null;
    setPlaying(false);
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    if (recording) restoreRestPose(recording);
    recording = undefined;
    eeg.load(undefined, false);
    time = 0;
    timeline.value = '0';
    timeline.removeAttribute('aria-valuetext');
    timeline.disabled = playback.disabled = true;
    timeDisplay.textContent = '';
    replayStatus.textContent = 'Loading the recorded trial…';
    stage.dataset.replay = 'loading';
    updateRoles();
    updateCondition();
    announceView();

    const file = new URL(take.path, import.meta.url);

    try {
      const response = await fetch(file, { signal });
      if (!response.ok || !response.body) throw new Error('The recorded trial could not be opened.');
      const decoded = response.body.pipeThrough(new DecompressionStream('gzip'));
      const body = new Response(decoded);
      const data = take.sample ? decodeReplay(new Uint8Array(await body.arrayBuffer())) : await body.json();
      if (signal.aborted) return;
      if (data.condition !== condition || (take.sample
        ? data.role !== take.key.split('-').at(-1)
        : data.title !== take.trial || data.participants?.A !== participants.A || data.participants?.B !== participants.B)) {
        throw new Error('Trial labels do not match the requested replay.');
      }
      const next = prepareRecording(data, model);
      const traces = data.eeg ? prepareEeg(data.eeg, next) : undefined;
      // Keep the final camera frame visible through its recorded display interval.
      let displayEnd = Math.max(next.duration, traces?.videoDuration ?? 0);
      let motionWindow;
      const sourceEnd = take.sourceDisplayEnd;
      if (!traces && sourceEnd && sourceEnd.referenceSha256 === data.reference?.sha256 &&
          Number.isFinite(sourceEnd.seconds) && sourceEnd.seconds > next.duration &&
          sourceEnd.seconds < next.duration + .2) {
        displayEnd = sourceEnd.seconds;
        const window = sourceEnd.conditionWindow;
        if (window && ['native', 'visual'].includes(window.basis) &&
            Number.isFinite(window.start) && Number.isFinite(window.end) &&
            window.start < Math.min(displayEnd, window.end) && window.end > 0) {
          motionWindow = { ...window, duration: displayEnd };
        }
      }
      if (!take.sample) {
        next.start = 0;
        next.duration = displayEnd;
        next.stop = displayEnd;
        await loadReviewedMotion(take, next, model, signal);
        if (signal.aborted) return;
      }
      if (!(Number.isFinite(next.start) && Number.isFinite(next.stop) &&
            next.start >= 0 && next.stop > next.start && next.stop <= displayEnd)) {
        throw new Error('The recorded trial has invalid playback boundaries.');
      }

      recording = { ...next, length: next.stop - next.start };
      eeg.load(traces, Boolean(data.eeg), motionWindow);
      role = take.sample ? data.role : take.assignedRole;
      updateRoles();
      if (!take.sample) {
        conditionHelp.textContent = recording.curtainKeyframes
          ? 'Divider motion follows the camera.'
          : take.divider ? `Original camera observation. Divider ${take.divider}.`
          : 'The diagram shows the planned divider position.';
      }
      captureRestPose(recording);
      timeline.max = String(recording.length);
      showFrame(0, true);
      timeline.disabled = playback.disabled = false;
      stage.dataset.replay = 'ready';
      replayStatus.textContent = take.sample ? '' : [
        extentLabels[take.extent],
        take.views === 2 ? 'EEG for both wearers' : take.views === 1 ? 'EEG for one wearer' : 'Motion only',
      ].join(' · ');
      announceView();
    } catch (error) {
      if (signal.aborted) return;
      stage.dataset.replay = 'unavailable';
      replayStatus.textContent = 'The recording could not load. Select another trial or reload the page to retry.';
      console.error(error);
    }
  }

  function showCurtain(deployment) {
    if (curtainDeployment === deployment) return;
    curtainDeployment = deployment;
    const deployed = deployment > 0;
    curtainFabric.visible = deployed;
    if (curtainRoll) {
      const radius = T.MathUtils.lerp(curtainRoll.userData.raisedRadius, deployedRadius, deployment);
      curtainRoll.scale.x = curtainRoll.scale.z = radius;
      // Shorten the fabric toward the axle while its suspension stays fixed.
      curtainFabric.scale.y = deployment;
      curtainFabric.position.y = curtainRoll.position.y * (1 - deployment);
    }
    stage.dataset.curtain = deployed ? 'present' : 'absent';
    stage.dataset.curtainDeployment = String(deployment);
  }

  function updateEquipment() {
    const take = replayDyads[dyad.value].takes[trial.selectedIndex];
    showCurtain(Number(take.divider ? take.divider === 'down' : condition === 'swap'));
    equipment.forEach(part => { part.visible = headset.checked; });
    cameraSources.forEach(({ lead }) => { lead.visible = headset.checked; });
    stage.dataset.headsets = headset.checked ? 'on' : 'off';
  }

  function updatePatch() {
    const state = videoPatch.value;
    for (const { spec, cable, plug } of cameraSources) {
      const end = spec[state];
      cable.geometry.dispose();
      cable.geometry = patchGeometry(spec.start, end, spec.id === 'B');
      plug.position.set(...end);
      plug.rotation.y = plugAngle(end);
    }
    const pose = researcher.userData.poses[state];
    researcherJoints.forEach((joint, i) => joint.quaternion.fromArray(pose[i]));
    laptopFeeds = state === 'open' ? [null, null]
      : state === 'cross' ? [cameraSources[1], cameraSources[0]]
      : cameraSources;
    const descriptions = laptopFeeds.map((source, i) => {
      for (const outline of laptopOutlines[i]) {
        outline.visible = Boolean(source);
        if (source) outline.children.forEach(glow => glow.material.color.set(source.spec.color));
      }
      const { summary, noSignal } = eyePanes[i];
      noSignal.hidden = Boolean(source);
      if (!source) {
        summary.textContent = 'Camera lead unplugged';
        return '';
      }
      const own = source.spec.id === stations[i];
      summary.textContent = `${own ? 'Own camera' : 'Camera'} ${source.spec.id} feed, ${source.colorName} sleeves`;
      return `Camera ${source.spec.id} (${source.colorName}) feeds Vive ${stations[i]}.`;
    });
    patchHelp.textContent = state === 'open' ? 'Both camera leads are unplugged.' : descriptions.join(' ');
    stage.dataset.patch = state;
    renderScene();
  }

  function updateCondition() {
    videoPatch.value = condition === 'control' ? 'moved' : 'cross';
    conditionHelp.textContent = '';
    stage.dataset.condition = condition;
    updateEquipment();
    updatePatch();
  }

  function advance(timestamp) {
    if (clockStart === undefined) return;
    const position = T.MathUtils.clamp((timestamp - clockStart) / 1000, 0, recording.length);
    const ended = position === recording.length;
    showFrame(position, ended);
    if (!ended) {
      animationRequest = requestAnimationFrame(advance);
    } else {
      setPlaying(false);
    }
  }

  function setPlaying(next) {
    cancelAnimationFrame(animationRequest);
    playback.firstElementChild.textContent = next ? 'Pause movement' : 'Play movement';
    if (!next) {
      clockStart = undefined;
      return;
    }
    if (time >= recording.length) showFrame(0, true);
    clockStart = performance.now() - time * 1000;
    animationRequest = requestAnimationFrame(advance);
  }

  function announceView() {
    const [roleA, roleB] = describeRoles(role);
    get('status').textContent = `Participant dyad ${dyad.value}. ${conditionHelp.textContent} ${presets[view].description}. Participant B, ${roleB}. Participant A, ${roleA}. ` +
      `Headsets ${headset.checked ? 'visible' : 'hidden to reveal caps'}. ` +
      patchHelp.textContent;
  }

  canvas.addEventListener('keydown', event => {
    const angle = Math.PI / 18;
    switch (event.key) {
      case 'ArrowLeft': orbit.rotateLeft(angle); break;
      case 'ArrowRight': orbit.rotateLeft(-angle); break;
      case 'ArrowUp': orbit.rotateUp(angle); break;
      case 'ArrowDown': orbit.rotateUp(-angle); break;
      case '+': case '=': camera.zoom = Math.min(orbit.maxZoom, camera.zoom * 1.12); break;
      case '-': camera.zoom = Math.max(orbit.minZoom, camera.zoom / 1.12); break;
      case 'Home': updateView(); break;
      default: return;
    }
    event.preventDefault();
    camera.updateProjectionMatrix();
    orbit.update();
    render();
  });

  orbit.addEventListener('change', render);
  new ResizeObserver(fit).observe(canvas);
  dyad.addEventListener('change', () => {
    updateTrialOptions();
    void loadRecording();
  });
  trial.addEventListener('change', () => { void loadRecording(); });
  headset.addEventListener('change', () => {
    updateEquipment();
    if (recording) showFrame(time, true);
    else renderScene();
    announceView();
  });
  videoPatch.addEventListener('change', () => {
    updatePatch();
    updateView('bench');
    announceView();
  });
  get('reset').addEventListener('click', () => { updateView(); announceView(); });
  playback.addEventListener('click', () => {
    if (clockStart === undefined) {
      setPlaying(true);
      return;
    }
    const position = Math.min(recording.length, (performance.now() - clockStart) / 1000);
    setPlaying(false);
    showFrame(position, true);
  });
  jointToggle.addEventListener('change', () => {
    if (jointToggle.checked) camera.layers.enable(1);
    else camera.layers.disable(1);
    stage.dataset.joints = jointToggle.checked ? 'visible' : 'hidden';
    get('joint-key').hidden = !jointToggle.checked;
    render();
  });
  timeline.addEventListener('input', () => {
    const position = Number(timeline.value);
    if (clockStart !== undefined) clockStart = performance.now() - position * 1000;
    showFrame(position, true);
  });

  updateView();
  get('scene-poster').hidden = true;
  sceneMessage.hidden = true;
  controlsPanel.disabled = false;
  sizeLabels();
  stage.dataset.ready = 'true';
  void loadRecording();
}

await loadCatalog();
dyad.replaceChildren(...Object.keys(replayDyads).map(id => new Option(id.replace('-', '–'), id)));
const deepLink = new URL(location.href).searchParams.get('trial');
const requestedDyad = deepLink?.split('/')[0];
if (Object.hasOwn(replayDyads, requestedDyad)) dyad.value = requestedDyad;
updateTrialOptions(deepLink);
sceneMessage.textContent = 'Loading the 3D model…';
start().catch(error => {
  canvas.tabIndex = -1;
  sceneMessage.textContent = 'The interactive model is unavailable. Showing a still view of the setup.';
  replayStatus.textContent = '';
  console.error(error);
});
