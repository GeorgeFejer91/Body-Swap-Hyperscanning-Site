import assert from 'node:assert/strict';
import test from 'node:test';
import { makeStudy } from './model.mjs';
import { mappedAvatarParts, verifyAvatarMappings } from './avatar-mapping.mjs';

test('both seats use the approved left and right surfaces on their respective joints', () => {
  const { world } = makeStudy();
  verifyAvatarMappings(world);
  const left = mappedAvatarParts(world, 'A', 'Left');
  const right = mappedAvatarParts(world, 'A', 'Right');
  left.skin.geometry = right.skin.geometry;
  assert.throws(() => verifyAvatarMappings(world), /A Left requires its shared skin/);
});

test('a shoe attached to the opposite ankle fails the export check', () => {
  const { world } = makeStudy();
  const left = mappedAvatarParts(world, 'B', 'Left');
  const right = mappedAvatarParts(world, 'B', 'Right');
  right.ankle.add(left.trainer.parent);
  assert.throws(() => verifyAvatarMappings(world), /B_LeftAnkle requires one B_LeftFootGeometry/);
});
