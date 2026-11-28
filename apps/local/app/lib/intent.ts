/** How long the pointer rests on something before that reads as intent, as instant.page waits: about half such hovers become clicks. */
export const REST = 65;

/** What one pointer rests on: `go` runs once it has rested `ms` there; leaving first, or resting on something else, cancels it. */
export function intent(ms = REST) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return {
    rest(go: () => void) {
      clearTimeout(t);
      t = setTimeout(go, ms);
    },
    leave() {
      clearTimeout(t);
    },
  };
}

/** The page's pointer: Overview's rows load their review ahead through it. */
export const pointer = intent();
