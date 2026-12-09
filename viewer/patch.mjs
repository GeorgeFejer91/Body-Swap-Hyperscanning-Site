export function patchPoints(start, end, lower) {
  const side = Math.sign(start[0]);
  const exitSide = -Math.sign(end[0]);
  const height = lower ? .819 : .844;
  return [
    start, [side * 1.205, .796, -1.085], [side * 1.284, .792, -1.566],
    [side * .89, height, -1.655], [end[0] + exitSide * .094, height, -1.590],
    [end[0] + exitSide * .031, end[1] + .003, end[2]], end,
  ];
}

export function plugAngle(end) {
  return -Math.sign(end[0]) * Math.PI / 2;
}
