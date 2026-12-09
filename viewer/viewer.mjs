import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { prepare, layout } from '@chenglou/pretext';
import { patchPoints, plugAngle } from './patch.mjs';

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
    for (const region of [controlsPanel, get('role-assignment'), get('movement-description')]) {
      changes.observe(region, { subtree: true, childList: true, characterData: true });
    }
    scheduleMeasure();
  });
}

async function start() {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.01;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;

  const scene = new T.Scene();
  scene.background = new T.Color('#c6c2bf');
  scene.add(new T.HemisphereLight('#f8f8ff', '#b5a99c', 2.05));
  const key = new T.DirectionalLight('#fff0df', 2.18);
  key.position.set(-2.05, 5.5, 2.65);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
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

  const gltf = await new GLTFLoader().loadAsync(new URL('./setup.glb', import.meta.url).href);
  const model = gltf.scene;
  model.traverse(part => {
    if (!part.isMesh) return;
    if (part.isSkinnedMesh) part.frustumCulled = false;
    part.castShadow = part.name !== 'Lab_Floor' && !part.name.startsWith('Tape_');
    part.receiveShadow = part.name === 'Lab_Floor';
  });
  scene.add(model);

  const divider = model.getObjectByName('Curtain_Divider');
  const curtainFabric = divider.getObjectByName('Curtain_Fabric') ?? divider;
  const curtainRoll = divider.getObjectByName('Curtain_Roll');
  const deployedRadius = curtainRoll?.scale.x;
  const lab = model.getObjectByName('Lab_Apparatus');
  const researcher = model.getObjectByName('Researcher_Control_Station');
  const researcherJoints = researcher.userData.joints.map(name => researcher.getObjectByName(name));
  const eyeRenderer = new T.WebGLRenderer({ antialias: true });
  eyeRenderer.setSize(374, 332);
  eyeRenderer.toneMapping = renderer.toneMapping;
  eyeRenderer.toneMappingExposure = renderer.toneMappingExposure;
  const eyeCamera = new T.PerspectiveCamera(88, 374 / 332, .040, 18);
  const eyeTarget = new T.Vector3();
  const participantHeads = ['A','B'].map(label => model.getObjectByName(label + '_Head'));
  const eyePanes = ['a','b'].map(label => ({
    canvas: get('pov-' + label),
    summary: get('pov-' + label + '-source'),
  }));
  eyePanes.forEach(pane => { pane.context = pane.canvas.getContext('2d'); });

  const machineLabels = [...get('machine-labels').children].map(label => {
    const machine = model.getObjectByName(label.dataset.node);
    const anchor = machine.getWorldPosition(new T.Vector3());
    anchor.y = 1.12;
    anchor.z -= .145;
    return { label, anchor };
  });
  const labelPosition = new T.Vector3();
  const plugs = ['A','B'].map(label => {
    const route = model.getObjectByName('Camera_' + label + '_Video_Connection');
    return {
      spec: route.userData,
      cable: route.getObjectByName(label + '_Patch_Cable'),
      plug: route.getObjectByName(label + '_Camera_Plug'),
      lead: route.getObjectByName(label + '_Camera_Floor_Lead'),
    };
  });
  const equipment = ['A', 'B'].flatMap(label => [
    model.getObjectByName(label + '_VIVE'), model.getObjectByName(label + '_VIVE_Tether'),
    model.getObjectByName(label + '_VIVE_Link_To_Own_Laptop'),
  ]);
  const mixer = new T.AnimationMixer(model);
  const actions = new Map(gltf.animations.map(clip => [clip.name, mixer.clipAction(clip)]));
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

  let active;
  let time = 1.64;
  let playing = false;
  let lastFrame;
  let animationRequest;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 30);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.minPolarAngle = .055;
  orbit.maxPolarAngle = Math.PI * .505;
  orbit.minZoom = .65;
  orbit.maxZoom = 4;
  orbit.zoomSpeed = .85;

  const presets = {
    setup: { focus: [0, .965, .02], eye: [.65, 1.83, 4.2], width: 2.83, height: 2.17,
      description: 'Participants face each other across the red center mark' },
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

  const patchDescriptions = {
    cross: 'Camera A feeds Vive laptop B. Camera B feeds Vive laptop A.',
    open: 'The researcher pulls the camera plugs out of the Vive laptops.',
    moved: 'The researcher moves the camera plugs to the other laptops. The connector positions are schematic.',
  };

  function render() {
    renderer.render(scene, camera);
    if (view.value === 'bench') {
      for (const {label, anchor} of machineLabels) {
        labelPosition.copy(anchor).project(camera);
        label.style.left = `${50 * (1 + labelPosition.x)}%`;
        label.style.top = `${50 * (1 - labelPosition.y)}%`;
      }
    }
  }

  function renderEyes() {
    const swap = condition.value !== 'control';
    const connected = videoPatch.value !== 'open';
    if (swap && !connected) {
      eyePanes.forEach(({canvas, context}) => {
        context.fillStyle = '#22262a';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#faf7f0';
        context.font = '600 23px Arial';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText('No video signal', canvas.width / 2, canvas.height / 2);
      });
      return;
    }
    const labWasVisible = lab.visible;
    lab.visible = false;
    for (const [recipient, pane] of eyePanes.entries()) {
      const source = swap && videoPatch.value === 'cross' ? 1 - recipient : recipient;
      const head = participantHeads[source];
      eyeCamera.position.set(0, .006, swap ? .154 : .082);
      head.localToWorld(eyeCamera.position);
      eyeTarget.set(0, swap ? -.78 : -.55, 1.19);
      head.localToWorld(eyeTarget);
      eyeCamera.lookAt(eyeTarget);
      head.visible = false;
      eyeRenderer.render(scene, eyeCamera);
      pane.context.drawImage(eyeRenderer.domElement, 0, 0);
      head.visible = true;
    }
    lab.visible = labWasVisible;
  }

  function renderScene() {
    render();
    renderEyes();
  }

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
    orbit.update();
    fit();
  }

  const tasks = {
    a: { suffix: 'A leads', roles: ['Leader', 'Follower'] },
    b: { suffix: 'B leads', roles: ['Follower', 'Leader'] },
    joint: { suffix: 'Joint action', roles: ['Joint action', 'Joint action'] },
  };
  const timeFormatter = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function showTime() {
    timeline.value = String(time);
    const seconds = timeFormatter.format(time);
    timeline.setAttribute('aria-valuetext', `${seconds} seconds`);
    timeDisplay.textContent = `${seconds} / ${timeFormatter.format(active.getClip().duration)} s`;
  }

  function updateRoles() {
    const { roles: [roleA, roleB], suffix } = tasks[roles.value];
    get('role-a').textContent = roleA;
    get('role-b').textContent = roleB;
    const direct = condition.value === 'control';
    const newAction = actions.get(`${direct ? 'Control mirror' : 'Body swap'} - ${suffix}`);
    if (active && active !== newAction) active.stop();
    active = newAction;
    active.play();
    active.time = time;
    mixer.update(0);
    stage.dataset.task = roles.value;
    timeline.max = String(active.getClip().duration);
    showTime();
    const timing = {
      a: 'A leads. B follows after an illustrative delay.',
      b: 'B leads. A follows after an illustrative delay.',
      joint: 'Both avatars start the gesture together.',
    }[roles.value];
    const mapping = direct
      ? 'The facing avatars use opposite arms to mirror each other.'
      : 'Both avatars use the same anatomical arm in the cross-fed view.';
    get('movement-description').textContent = `${timing} ${mapping}`;
    renderScene();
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
    plugs.forEach(({lead}) => { lead.visible = headset.checked; });
    stage.dataset.headsets = headset.checked ? 'on' : 'off';
    fit();
    renderEyes();
  }

  function updatePatch() {
    const state = videoPatch.value;
    for (const {spec, cable, plug} of plugs) {
      const end = spec[state];
      const start = spec.start;
      const curve = new T.CatmullRomCurve3(
        patchPoints(start, end, spec.id === 'B').map(point => new T.Vector3(...point)));

      cable.geometry.dispose();
      cable.geometry = new T.TubeGeometry(curve, 25, .006, 6);
      plug.position.set(...end);
      plug.rotation.y = plugAngle(end);
    }
    const pose = researcher.userData.poses[state];
    researcherJoints.forEach((joint, i) => joint.quaternion.fromArray(pose[i]));
    patchHelp.textContent = patchDescriptions[state];
    stage.dataset.patch = state;
    const direct = condition.value === 'control';
    const viewSources = direct ? [
      'Direct view of B across the room', 'Direct view of A across the room',
    ] : {
      cross: ['Camera B feed, red sleeves', 'Camera A feed, green sleeves'],
      open: ['Camera lead unplugged', 'Camera lead unplugged'],
      moved: ['Replugged example · camera A', 'Replugged example · camera B'],
    }[state];
    eyePanes.forEach(({summary}, i) => { summary.textContent = viewSources[i]; });
    renderScene();
  }

  function updateCondition() {
    const direct = condition.value === 'control';
    headset.checked = !direct;
    videoPatch.value = direct ? 'open' : 'cross';
    const curtainDown = condition.value === 'swap';
    const feed = direct
      ? 'Participants see each other directly across the open space.'
      : 'Each headset receives the other participant’s camera feed.';
    conditionHelp.textContent = `The curtain is ${curtainDown ? 'down' : 'up'}. ${feed}`;
    stage.dataset.condition = condition.value;
    updateEquipment();
    updateRoles();
    updatePatch();
  }

  function advance(timestamp) {
    if (!playing) return;
    if (lastFrame !== undefined) {
      mixer.update(Math.min((timestamp - lastFrame) / 1000, .05));
      time = active.time;
      showTime();
      renderScene();
    }
    lastFrame = timestamp;
    animationRequest = requestAnimationFrame(advance);
  }

  function setPlaying(next) {
    playing = next;
    lastFrame = undefined;
    playback.firstElementChild.textContent = playing ? 'Pause movement' : 'Play movement';
    cancelAnimationFrame(animationRequest);
    if (playing) animationRequest = requestAnimationFrame(advance);
  }

  function announceView() {
    const [roleA, roleB] = tasks[roles.value].roles;
    get('status').textContent = `${conditionHelp.textContent} ${presets[view.value].description}. Participant A, ${roleA}. Participant B, ${roleB}. ` +
      `Headsets ${headset.checked ? 'visible' : 'hidden to reveal caps'}. ` +
      patchDescriptions[videoPatch.value];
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
  condition.addEventListener('change', () => { updateCondition(); announceView(); });
  roles.addEventListener('change', () => { updateRoles(); announceView(); });
  view.addEventListener('change', () => { updateView(); announceView(); });
  headset.addEventListener('change', () => { updateEquipment(); announceView(); });
  videoPatch.addEventListener('change', () => {
    view.value = 'bench';
    updatePatch();
    updateView();
    announceView();
  });
  get('reset').addEventListener('click', updateView);
  playback.addEventListener('click', () => setPlaying(!playing));
  jointToggle.addEventListener('change', () => {
    if (jointToggle.checked) camera.layers.enable(1);
    else camera.layers.disable(1);
    stage.dataset.joints = jointToggle.checked ? 'visible' : 'hidden';
    get('joint-key').hidden = !jointToggle.checked;
    render();
  });
  timeline.addEventListener('input', () => {
    time = Number(timeline.value);
    active.time = time;
    mixer.update(0);
    showTime();
    renderScene();
  });

  updateView();
  updateCondition();
  get('scene-poster').hidden = true;
  sceneMessage.hidden = true;
  controlsPanel.disabled = false;
  sizeLabels();
  stage.dataset.ready = 'true';
}

sceneMessage.textContent = 'Loading the 3D model…';
start().catch(error => {
  canvas.tabIndex = -1;
  sceneMessage.textContent = 'The interactive model is unavailable. Showing a still view of the setup.';
  console.error(error);
});
