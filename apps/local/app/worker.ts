import { highlight } from "./shared/shiki";

// The highlighter's own thread: a block asked for is answered a chunk of lines at a time as they're colored, then with done
onmessage = async ({
  data: { id, lang, code, first },
}: MessageEvent<{
  id: number;
  lang: string;
  code: string;
  first?: number;
}>) => {
  await highlight(lang, code, (toks) => postMessage({ id, toks }), first).catch(
    () => false
  );
  postMessage({ id, done: true });
};
