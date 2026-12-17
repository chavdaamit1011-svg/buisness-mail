import zlib from "node:zlib";
import { NextRequest, NextResponse } from "next/server";

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function renderOneBoxPng(size: number): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const radius = size * 0.22;
  const stroke = Math.max(2, size * 0.048);

  // Normalized envelope coordinates inside [0.24..0.76]
  const left = size * 0.24;
  const right = size * 0.76;
  const top = size * 0.31;
  const bottom = size * 0.69;
  const midX = size * 0.5;
  const midY = size * 0.53;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;

      // Rounded-rect SDF
      const qx = Math.abs(x + 0.5 - size / 2) - (size / 2 - radius);
      const qy = Math.abs(y + 0.5 - size / 2) - (size / 2 - radius);
      const outside =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0);
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - outside));

      if (bgAlpha <= 0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Blue gradient (#66a1e9 -> #2a7de1)
      const t = (x + y) / (2 * size);
      let r = Math.round(102 + (42 - 102) * t);
      let g = Math.round(161 + (125 - 161) * t);
      let b = Math.round(233 + (225 - 233) * t);

      // White envelope outline + V-flap
      const d = Math.min(
        distToSegment(x + 0.5, y + 0.5, left, top, right, top),
        distToSegment(x + 0.5, y + 0.5, right, top, right, bottom),
        distToSegment(x + 0.5, y + 0.5, right, bottom, left, bottom),
        distToSegment(x + 0.5, y + 0.5, left, bottom, left, top),
        distToSegment(x + 0.5, y + 0.5, left, top, midX, midY),
        distToSegment(x + 0.5, y + 0.5, right, top, midX, midY)
      );
      const fgAlpha = Math.max(0, Math.min(1, stroke * 0.5 + 0.5 - d));
      if (fgAlpha > 0) {
        r = Math.round(r + (255 - r) * fgAlpha);
        g = Math.round(g + (255 - g) * fgAlpha);
        b = Math.round(b + (255 - b) * fgAlpha);
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = Math.round(bgAlpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ size: string }> }
) {
  const { size: rawSize } = await context.params;
  const size = Number(rawSize) === 512 ? 512 : 192;
  const png = renderOneBoxPng(size);
  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
