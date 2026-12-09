import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { prepare, layout } from '@chenglou/pretext';
import { patchPoints, plugAngle } from './patch.mjs';
import { decodeReplay } from './replay-format.mjs';
import { applyRecordingFrame, captureRestPose, curtainDeploymentAt, describeRoles, recordingFrameAt, prepareRecording, restoreRestPose } from './recording.mjs';

const get = id => document.getElementById(id);
const stage = get('stage');
const canvas = get('scene');
const controlsPanel = get('controls');
const sceneMessage = get('scene-message');
const roles = get('roles');
const condition = get('condition');
const conditionHelp = get('condition-help');
const view = get('view');
const headset = get('headset');
const playback = get('play');
const videoPatch = get('video-patch');
const patchHelp = get('patch-help');
const jointToggle = get('joints');
const timeline = get('movement-time');
const timeDisplay = get('time-display');
const replayStatus = get('replay-status');
const textMeasures = [...document.querySelectorAll('[data-fit]')];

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

  const gltf = await new GLTFLoader().loadAsync(new URL('./setup.glb?v=4', import.meta.url).href);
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

  let recording;
  let request;
  let time = 0;
  let clockStart;
  let animationRequest;
  let shownTime;
  let lastRenderedFrame;
  let shadowFrame = 0;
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
    setup: { focus: [0, .93, -.62], eye: [.66, 3.48, 4.75], width: 3.52, height: 2.35, lab: true,
      description: 'Participants face each other in front of the equipment table and computers' },
    overhead: { focus: [0, .15, .02], eye: [.16, 5, 1.38], width: 2.84, height: 1.78,
      description: 'Overhead view of the chair placement and floor tape' },
    lab: { focus: [0, 1.02, -.62], eye: [2.41, 4.11, 4.93], width: 4.57, height: 3.13, lab: true,
      description: 'The researcher sits on the far side of the control desk behind the two participants' },
    bench: { focus: [0, .85, -1.62], eye: [1.28, 2.71, -3.58], width: 2.96, height: 1.35, lab: true,
      description: 'Seated researcher manually switching the camera leads at the control desk' },
    a: { focus: [-.965, 1.239, .006], eye: [-.26, 1.57, .85], width: .33, height: .34,
      description: 'Participant A’s center-mounted camera, Vive headset and EEG cap' },
    b: { focus: [.965, 1.225, .006], eye: [.26, 1.55, .85], width: .33, height: .34,
      description: 'Participant B’s center-mounted camera, Vive headset and EEG cap' },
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
    renderer.render(scene, camera);
    if (view.value === 'bench') {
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
      if (!visibleOnly || shadowFrame++ % 4 === 0) renderer.shadowMap.needsUpdate = true;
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
    const preset = presets[view.value];
    const visibleHeight = Math.max(preset.height, preset.width / aspect) / .86;
    Object.assign(camera, {
      left: -visibleHeight * aspect / 2, right: visibleHeight * aspect / 2,
      top: visibleHeight / 2, bottom: -visibleHeight / 2,
    });
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    render();
  }

  function updateView() {
    const preset = presets[view.value];
    orbit.target.set(...preset.focus);
    camera.position.set(...preset.eye);
    camera.zoom = 1;
    lab.visible = Boolean(preset.lab);
    stage.dataset.view = view.value;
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
    const sourceTime = recording.start + time;
    const frame = recordingFrameAt(recording.times, sourceTime);
    if (!exact && lastRenderedFrame === frame) return;
    lastRenderedFrame = frame;
    // Playback follows the recorded frame clock. Scrubs and trial boundaries
    // can land between samples and still use the continuous pose.
    const poseTime = exact ? sourceTime : Math.max(recording.start, recording.times[frame]);
    applyRecordingFrame(recording, poseTime, frame);
    if (recording.curtainKeyframes) {
      showCurtain(curtainDeploymentAt(recording.curtainKeyframes, poseTime));
    }
    renderScene(!exact);
  }

  function updateRoles() {
    const [roleA, roleB] = describeRoles(roles.value);
    get('role-a').textContent = roleA;
    get('role-b').textContent = roleB;
    eyePanes[0].role.textContent = `Participant A · ${roleA}`;
    eyePanes[1].role.textContent = `Participant B · ${roleB}`;
    stage.dataset.task = roles.value;
  }

  async function loadRecording() {
    setPlaying(false);
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    if (recording) restoreRestPose(recording);
    recording = undefined;
    time = 0;
    timeline.value = '0';
    timeline.removeAttribute('aria-valuetext');
    timeline.disabled = playback.disabled = true;
    timeDisplay.textContent = '';
    replayStatus.textContent = 'Loading the recorded trial…';
    stage.dataset.replay = 'loading';
    updateRoles();
    if (stage.dataset.condition !== condition.value) {
      updateCondition();
    } else {
      showCurtain(Number(condition.value === 'swap'));
      renderScene();
    }
    announceView();

    const selectedCondition = condition.value;
    const selectedRole = roles.value;
    const file = new URL(`./replays/${selectedCondition}-${selectedRole}.bin.gz`, import.meta.url);

    try {
      const response = await fetch(file, { signal });
      if (!response.ok || !response.body) throw new Error('The recorded trial could not be opened.');
      const decoded = response.body.pipeThrough(new DecompressionStream('gzip'));
      const bytes = await new Response(decoded).arrayBuffer();
      if (signal.aborted) return;
      const data = decodeReplay(new Uint8Array(bytes));
      if (data.condition !== selectedCondition || data.role !== selectedRole) {
        throw new Error('Trial labels do not match the requested replay.');
      }
      const next = prepareRecording(data, model);
      if (!(Number.isFinite(next.start) && Number.isFinite(next.stop) &&
            next.start >= 0 && next.stop > next.start && next.stop <= next.duration)) {
        throw new Error('The recorded trial has invalid playback boundaries.');
      }

      recording = { ...next, length: next.stop - next.start };
      captureRestPose(recording);
      timeline.max = String(recording.length);
      showFrame(0, true);
      timeline.disabled = playback.disabled = false;
      stage.dataset.replay = 'ready';
      replayStatus.textContent = '';
    } catch (error) {
      if (signal.aborted) return;
      stage.dataset.replay = 'unavailable';
      replayStatus.textContent = 'The recorded trial could not load. Select a different trial or reload the page to retry.';
      console.error(error);
    }
  }

  function showCurtain(deployment) {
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
    showCurtain(Number(condition.value === 'swap'));
    equipment.forEach(part => { part.visible = headset.checked; });
    cameraSources.forEach(({ lead }) => { lead.visible = headset.checked; });
    stage.dataset.headsets = headset.checked ? 'on' : 'off';
  }

  function updatePatch() {
    const state = videoPatch.value;
    for (const { spec, cable, plug } of cameraSources) {
      const end = spec[state];
      const curve = new T.CatmullRomCurve3(
        patchPoints(spec.start, end, spec.id === 'B').map(point => new T.Vector3(...point)));

      cable.geometry.dispose();
      cable.geometry = new T.TubeGeometry(curve, 25, .011, 6);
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
    videoPatch.value = condition.value === 'control' ? 'moved' : 'cross';
    const curtainDown = condition.value === 'swap';
    conditionHelp.textContent = `The curtain is ${curtainDown ? 'down' : 'up'} at the start of the trial.`;
    stage.dataset.condition = condition.value;
    updateEquipment();
    updatePatch();
  }

  function advance(timestamp) {
    if (clockStart === undefined) return;
    const position = T.MathUtils.clamp((timestamp - clockStart) / 1000, 0, recording.length);
    const ended = position === recording.length;
    if (ended) setPlaying(false);
    showFrame(position, ended);
    if (!ended) animationRequest = requestAnimationFrame(advance);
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
    const [roleA, roleB] = describeRoles(roles.value);
    get('status').textContent = `${conditionHelp.textContent} ${presets[view.value].description}. Participant A, ${roleA}. Participant B, ${roleB}. ` +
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
  condition.addEventListener('change', loadRecording);
  roles.addEventListener('change', loadRecording);
  view.addEventListener('change', () => { updateView(); announceView(); });
  headset.addEventListener('change', () => {
    updateEquipment();
    if (recording) showFrame(time, true);
    else renderScene();
    announceView();
  });
  videoPatch.addEventListener('change', () => {
    view.value = 'bench';
    updatePatch();
    updateView();
    announceView();
  });
  get('reset').addEventListener('click', updateView);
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

sceneMessage.textContent = 'Loading the 3D model…';
start().catch(error => {
  canvas.tabIndex = -1;
  sceneMessage.textContent = 'The interactive model is unavailable. Showing a still view of the setup.';
  replayStatus.textContent = '';
  console.error(error);
});
