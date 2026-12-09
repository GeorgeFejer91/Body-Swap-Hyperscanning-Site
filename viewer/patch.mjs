import { CatmullRomCurve3, TubeGeometry, Vector3 } from 'three';

function patchPoints(start, end, lower) {
  const side = Math.sign(start[0]);
  const laptopSide = Math.sign(end[0]);
  // The colored leads cross on the visible side of the monitor, with room for
  // the green lead to pass over the red lead.
  const approach = side === laptopSide
    ? [[side * .250, .780, -1.087], [side * .187, .779, -1.160]]
    : [[side * .125, .780, -1.101], [0, lower ? .777 : .810, -1.184],
       [laptopSide * .104, .780, -1.265]];
  return [
    start, [side * .795, .781, -1.091], [side * .402, .779, -1.088],
    ...approach, [laptopSide * .175, .779, -1.348],
    [end[0] - laptopSide * .031, end[1] + .003, end[2]], end,
  ];
}

export function patchGeometry(start, end, lower) {
  const curve = new CatmullRomCurve3(patchPoints(start, end, lower).map(point => new Vector3(...point)));
  return new TubeGeometry(curve, 44, .011, 6);
}

export function plugAngle(end) {
  return -Math.sign(end[0]) * Math.PI / 2;
}
