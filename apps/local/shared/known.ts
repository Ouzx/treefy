/**
 * What git says of a commit or a tree by its id, which never changes, kept under a key: the last `most` answers. One git couldn't
 * give is asked again the next time.
 */
export function known<T>(most = 5000) {
  const kept = new Map<string, T>();
  const say = async (key: string, ask: () => Promise<T | undefined>) => {
    let said = kept.get(key);
    if (said === undefined) {
      said = await ask();
      if (said !== undefined) {
        if (kept.size >= most) {
          kept.delete(kept.keys().next().value!);
        }
        kept.set(key, said);
      }
    }
    return said;
  };
  return Object.assign(say, {
    /** Whether it is known already. */
    has: (key: string) => kept.has(key),
  });
}
