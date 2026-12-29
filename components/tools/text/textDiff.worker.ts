import { compareText } from './textDiff';

self.onmessage = ({ data }: MessageEvent<{ oldText: string; newText: string }>) => {
  try { self.postMessage({ result: compareText(data.oldText, data.newText) }); }
  catch (error) { self.postMessage({ error: (error as Error).message }); }
};
