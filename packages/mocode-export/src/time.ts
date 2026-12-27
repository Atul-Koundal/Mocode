/** Key times for `duration` at `fps`: every frame on the grid, plus the exact end if it falls between frames. */
export function keyTimes(duration: number, fps: number): number[] {
  const times: number[] = [];
  const whole = Math.floor(duration * fps + 1e-9);
  for (let i = 0; i <= whole; i++) times.push(i / fps);
  if (duration - times[times.length - 1]! > 1e-9) times.push(duration);
  return times;
}
