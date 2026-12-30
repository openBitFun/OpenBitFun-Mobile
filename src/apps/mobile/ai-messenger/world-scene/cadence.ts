// Keep cadence tied to elapsed time on 60, 90 and 120 Hz displays. Advance
// from the previous deadline so a late frame doesn't halve the frame rate.
export function createCadence() {
  let deadline = 0;
  let previousRate = 0;
  return (now: number, interacting: boolean) => {
    const rate = interacting ? 60 : 30;
    const interval = 1000 / rate;
    if (previousRate !== rate || now - deadline > interval) {
      deadline = now;
      previousRate = rate;
    }
    if (now < deadline - 1) return false;
    deadline += interval;
    return true;
  };
}
