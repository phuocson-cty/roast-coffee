/**
 * A counter that tells a late async answer from a current one: take a token with `next()` before the request, and when
 * the answer comes, use it only if `isCurrent(token)` still holds (no newer request was started since).
 */
export function createLatest(): { next(): number; isCurrent(token: number): boolean } {
  let last = 0;
  return {
    next: () => (last += 1),
    isCurrent: (token) => token === last,
  };
}
