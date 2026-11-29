export function swipeDirection(start, end, threshold = 55) {
  if (!start || !end) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.25) return null;
  return dx < 0 ? 'forward' : 'backward';
}
