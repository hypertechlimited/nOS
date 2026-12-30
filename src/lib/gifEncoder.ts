/**
 * Pure TypeScript animated GIF89a encoder (zero external dependencies).
 * Uses a clean 256-color 3-3-2 quantized palette and standard LZW compression
 * with Netscape 2.0 infinite loop metadata for universal playback.
 */

export interface GifFrameInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  delayMs: number;
}

function buildRgb332Palette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const r3 = (i >> 5) & 0x07;
    const g3 = (i >> 2) & 0x07;
    const b2 = i & 0x03;
    pal[i * 3] = Math.round((r3 * 255) / 7);
    pal[i * 3 + 1] = Math.round((g3 * 255) / 7);
    pal[i * 3 + 2] = Math.round((b2 * 255) / 3);
  }
  return pal;
}

const RGB332_PALETTE = buildRgb332Palette();

// Subtle 2x2 Bayer matrix keeps gradients smooth without heavy color quantization cost
const BAYER_2X2 = [0, 2, 3, 1];

export function quantizeRgbaToIndices(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOff + x;
      const p = idx * 4;
      const d = (BAYER_2X2[(y & 1) * 2 + (x & 1)] - 1.5) * 14;
      const r = Math.max(0, Math.min(255, rgba[p] + d));
      const g = Math.max(0, Math.min(255, rgba[p + 1] + d));
      const b = Math.max(0, Math.min(255, rgba[p + 2] + d));
      const r3 = (r * 7 + 127) / 255 | 0;
      const g3 = (g * 7 + 127) / 255 | 0;
      const b2 = (b * 3 + 127) / 255 | 0;
      out[idx] = ((r3 & 7) << 5) | ((g3 & 7) << 2) | (b2 & 3);
    }
  }
  return out;
}

class ByteBuffer {
  private chunks: number[] = [];

  byte(v: number): void {
    this.chunks.push(v & 0xff);
  }

  bytes(arr: ArrayLike<number>): void {
    for (let i = 0; i < arr.length; i += 1) {
      this.chunks.push(arr[i] & 0xff);
    }
  }

  u16le(v: number): void {
    this.chunks.push(v & 0xff, (v >> 8) & 0xff);
  }

  ascii(s: string): void {
    for (let i = 0; i < s.length; i += 1) {
      this.chunks.push(s.charCodeAt(i) & 0xff);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.chunks);
  }
}

export function lzwEncodeGif(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let nextCode = endCode + 1;
  let codeSize = minCodeSize + 1;

  const out: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeCode = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  let dict = new Map<number, number>();
  const reset = () => {
    dict = new Map<number, number>();
    nextCode = endCode + 1;
    codeSize = minCodeSize + 1;
  };

  writeCode(clearCode);
  if (indices.length === 0) {
    writeCode(endCode);
    if (bitCount > 0) out.push(bitBuf & 0xff);
    return new Uint8Array(out);
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i += 1) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      writeCode(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode);
        nextCode += 1;
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize += 1;
        }
      } else {
        writeCode(clearCode);
        reset();
      }
      prefix = k;
    }
  }

  writeCode(prefix);
  writeCode(endCode);
  if (bitCount > 0) {
    out.push(bitBuf & 0xff);
  }
  return new Uint8Array(out);
}

export function encodeAnimatedGif(frames: GifFrameInput[], width: number, height: number): Uint8Array {
  if (frames.length === 0) {
    throw new Error('Cannot encode a GIF with zero frames.');
  }
  const buf = new ByteBuffer();

  // Header + Logical Screen Descriptor (256-color global palette)
  buf.ascii('GIF89a');
  buf.u16le(width);
  buf.u16le(height);
  buf.byte(0xf7); // GCT flag=1, color res=7, sort=0, size=7 (2^(7+1)=256)
  buf.byte(0); // background color index
  buf.byte(0); // pixel aspect ratio

  // Global Color Table
  buf.bytes(RGB332_PALETTE);

  // Netscape 2.0 Application Extension (infinite loop)
  buf.bytes([0x21, 0xff, 0x0b]);
  buf.ascii('NETSCAPE2.0');
  buf.bytes([0x03, 0x01, 0x00, 0x00, 0x00]);

  for (const frame of frames) {
    const delayCs = Math.max(2, Math.round(frame.delayMs / 10));
    // Graphic Control Extension
    buf.bytes([0x21, 0xf9, 0x04, 0x04]);
    buf.u16le(delayCs);
    buf.bytes([0x00, 0x00]);

    // Image Descriptor
    buf.byte(0x2c);
    buf.u16le(0);
    buf.u16le(0);
    buf.u16le(frame.width);
    buf.u16le(frame.height);
    buf.byte(0x00); // use global color table

    // LZW Image Data sub-blocks
    const minCodeSize = 8;
    buf.byte(minCodeSize);
    const indices = quantizeRgbaToIndices(frame.rgba, frame.width, frame.height);
    const lzw = lzwEncodeGif(indices, minCodeSize);
    let offset = 0;
    while (offset < lzw.length) {
      const size = Math.min(255, lzw.length - offset);
      buf.byte(size);
      buf.bytes(lzw.subarray(offset, offset + size));
      offset += size;
    }
    buf.byte(0x00); // block terminator
  }

  buf.byte(0x3b); // GIF trailer
  return buf.toUint8Array();
}
