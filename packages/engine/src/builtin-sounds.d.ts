export function hasBuiltin(name: string): boolean;
export function playBuiltin(
  ctx: AudioContext,
  out: AudioNode,
  name: string,
  volume?: number,
): number;
