import { handParts } from './hand.mjs';
import { trainerParts } from './trainer.mjs';

// GLTFLoader keeps the original node name in userData when uniquifying mesh names.
function child(parent, name) {
  const matches = parent?.children.filter(node => (node.userData.name ?? node.name) === name);
  if (matches?.length !== 1) throw new Error(`${parent?.name ?? 'Missing joint'} requires one ${name}`);
  return matches[0];
}

export function mappedAvatarParts(world, seat, side) {
  const root = world.getObjectByName('Participant_' + seat);
  const prefix = seat + '_' + side;
  const wrist = root?.getObjectByName(prefix + 'Wrist');
  const ankle = root?.getObjectByName(prefix + 'Ankle');
  const trainer = child(child(ankle, prefix + 'FootGeometry'), 'Low-top trainer');
  return {
    wrist, ankle, trainer,
    skin: child(wrist, 'Hand'),
    nails: child(wrist, 'Fingernails'),
    outsole: child(trainer, 'Rubber outsole'),
    midsole: child(trainer, 'Cushioned sole'),
    upper: child(trainer, 'Plain textile upper'),
  };
}

export function verifyAvatarMappings(world) {
  const seats = new Set(['A', 'B']);
  world.traverse(node => {
    if (node.userData.participant) seats.add(node.userData.participant);
  });
  for (const seat of seats) {
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
      const parts = mappedAvatarParts(world, seat, side);
      const expected = { ...handParts(sign), ...trainerParts(sign) };
      for (const [part, geometry] of Object.entries(expected)) {
        if (parts[part].geometry !== geometry) throw new Error(`${seat} ${side} requires its shared ${part} geometry`);
      }
    }
  }
}
