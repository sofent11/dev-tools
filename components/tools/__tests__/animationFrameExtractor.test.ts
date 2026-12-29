import { readFileSync } from 'node:fs';
import { parseGIF } from 'gifuct-js';
import { checkFrameBudget, checkLottieBudget, planGif } from '../images/animationBudget';
import { describe, expect, it } from 'vitest';
import { getImageDecoderFramePlan, sanitizeArchiveFileName } from '../AnimationFrameExtractor';

describe('animation frame export helpers', () => {
  it('sanitizes unsafe archive file names', () => {
    expect(sanitizeArchiveFileName('../weird:name*with?spaces')).toBe('_weird_name_with_spaces');
    expect(sanitizeArchiveFileName('')).toBe('animation');
  });

  it('falls back to probe mode when ImageDecoder metadata does not expose real frame count', () => {
    expect(getImageDecoderFramePlan(undefined)).toMatchObject({ frameCountSource: 'probe' });
    expect(getImageDecoderFramePlan(1)).toMatchObject({ frameCountSource: 'probe' });
    expect(getImageDecoderFramePlan(24)).toEqual({ frameCount: 24, frameCountSource: 'metadata' });
  });
});

describe('pre-decode animation budgets', () => {
  it('checks actual image records, without counting GIF extension blocks', () => {
    const gif = parseGIF(new Uint8Array(readFileSync('tests/fixtures/two-frames.gif')).buffer);
    const frame = planGif(gif)[0];
    const extension = { application: { blockSize: 11, blocks: [1, 0, 0], codes: [33, 255], id: 'NETSCAPE2.0' } };
    expect(planGif({ ...gif, frames: [extension, extension, ...Array(500).fill(frame)] })).toHaveLength(500);
    expect(() => planGif({ ...gif, frames: Array(501).fill(frame) })).toThrow('500');
    frame.image.descriptor.width = gif.lsd.width + 1;
    expect(() => planGif(gif)).toThrow('GIF');
  });

  it('bounds pixel allocation and frame count for nonzero Lottie start frames', () => {
    const sample = { w: 16, h: 12, fr: 30, ip: 12, op: 512 };
    expect(() => checkLottieBudget(sample)).not.toThrow();
    expect(() => checkLottieBudget({ ...sample, op: 513 })).toThrow('500');
    expect(() => checkLottieBudget({ ...sample, fr: 0 })).toThrow('帧率');
    expect(() => checkLottieBudget({ ...sample, w: 800, h: 800 })).toThrow('累计');
    expect(() => checkFrameBudget(4096, 4097, 1)).toThrow('单帧');
    expect(() => checkFrameBudget(1, 0, 1)).toThrow('单帧');
  });
});
