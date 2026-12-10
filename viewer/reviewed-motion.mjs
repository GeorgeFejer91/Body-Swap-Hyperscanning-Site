import { decodeReplay } from './replay-format.mjs';
import { overlayRecording, prepareRecording } from './recording.mjs';

export const reviewedReplayPaths = new Map([
  ['control-a', 'replays/control-a.bin.gz?v=4'],
  ['swap-open-a', 'replays/swap-open-a.bin.gz?v=13'],
]);
const reviewedMotion = {
  '015-016/3pp_freeflow': {
    path: 'replay-reviews/015-016-3pp-freeflow-seated.bin.gz?v=1',
    referenceSha256: 'fa9c47bb59dcefb3deded87c04745b0aa2cc8c374082fe9f92c0c412406412c0',
    rigModelSha256: '6a7b1fc02f227c9cc9608205ab403f17e6253853e3bbd89b10fbb647714bb496',
    firstFrame: 0,
    joints: /^[AB]_(BodyRoot|Torso|Head|(Left|Right)(Hip|Knee|Ankle))$/,
  },
  '025-026/3pp_follower': {
    path: reviewedReplayPaths.get('swap-open-a'),
    referenceSha256: 'e3d632b1fbcaf22d327c7fe846d54df41a0c6db4c4440799561b29a0ffd93d65',
    rigModelSha256: '6a7b1fc02f227c9cc9608205ab403f17e6253853e3bbd89b10fbb647714bb496',
    firstFrame: 0,
  },
  '027-028/3pp_follower': {
    path: 'replay-reviews/027-028-3pp-follower-motion.bin.gz?v=1',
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

export function reviewedMotionFor(key, recording) {
  const review = Object.hasOwn(reviewedMotion, key) && reviewedMotion[key];
  if (review && recording.reference?.sha256 === review.referenceSha256 &&
      recording.rigModelSha256 === review.rigModelSha256) return review;
}

export function applyReviewedMotion(review, recording, model, bytes) {
  const correction = prepareRecording(decodeReplay(bytes), model);
  if (review.joints) correction.bindings = correction.bindings.filter(({ node }) => review.joints.test(node.name));
  overlayRecording(recording, correction, review.firstFrame);
}
