/**
 * LZ4 frame decoder and xxh32, in pure Node. This is the container format of the game's hot update
 * packages (`diff-pkg/<from>-<to>.diff`): an LZ4 frame whose content is a tar archive.
 *
 *   import { Xxh32, Lz4FrameDecoder } from './lz4.mjs'
 *
 *   const dec = new Lz4FrameDecoder((plain) => tar.push(plain));
 *   for await (const chunk of fs.createReadStream(file)) dec.push(chunk);
 *   dec.end();
 *
 * The game decodes the same format in `lz4.js` (JS fallback) or in a native library
 * (`NativeHudec`); only the format is reimplemented here, none of their code.
 *
 * Frame layout (https://github.com/lz4/lz4/blob/dev/doc/lz4_Frame_format.md):
 *   magic 0x184D2204 | FLG BD [dict id] HC | { block size u32, block [, block checksum] }* 0 | [content checksum]
 * Every integer is little-endian; a block size with the top bit set marks an uncompressed block.
 */

const FRAME_MAGIC = 0x184d2204;
const SKIPPABLE_MAGIC = 0x184d2a50; // 0x184D2A50 .. 0x184D2A5F
const BLOCK_MAX_SIZE = { 4: 64 * 1024, 5: 256 * 1024, 6: 1024 * 1024, 7: 4 * 1024 * 1024 };
const P1 = 2654435761;
const P2 = 2246822519;
const P3 = 3266489917;
const P4 = 668265263;
const P5 = 374761393;

const rotl = (x, r) => ((x << r) | (x >>> (32 - r))) >>> 0;
const mul = (a, b) => Math.imul(a, b) >>> 0;

/** xxh32 with a 32-bit seed, incremental over `update()`; `digest()` may be called once. */
export class Xxh32 {
  constructor(seed = 0) {
    this.seed = seed >>> 0;
    this.tail = Buffer.alloc(16);
    this.tailLength = 0;
    this.length = 0;
    this.v = null;
  }

  update(data) {
    this.length += data.length;
    let s = 0;
    if (this.tailLength + data.length >= 16) {
      if (this.tailLength) {
        data.copy(this.tail, this.tailLength, 0, 16 - this.tailLength);
        this.stripe(this.tail, 0);
        s = 16 - this.tailLength;
        this.tailLength = 0;
      }
      const limit = data.length - 16;
      while (s <= limit) {
        this.stripe(data, s);
        s += 16;
      }
    }
    if (s < data.length) {
      data.copy(this.tail, this.tailLength, s);
      this.tailLength += data.length - s;
    }
  }

  stripe(b, s) {
    if (!this.v) {
      this.v = [(this.seed + P1 + P2) >>> 0, (this.seed + P2) >>> 0, this.seed, (this.seed - P1) >>> 0];
    }
    const [a, b1, c, d] = this.v;
    this.v[0] = mul(rotl((a + mul(b.readUInt32LE(s), P2)) >>> 0, 13), P1);
    this.v[1] = mul(rotl((b1 + mul(b.readUInt32LE(s + 4), P2)) >>> 0, 13), P1);
    this.v[2] = mul(rotl((c + mul(b.readUInt32LE(s + 8), P2)) >>> 0, 13), P1);
    this.v[3] = mul(rotl((d + mul(b.readUInt32LE(s + 12), P2)) >>> 0, 13), P1);
  }

  digest() {
    let h;
    if (this.v) {
      const [a, b, c, d] = this.v;
      h = (rotl(a, 1) + rotl(b, 7) + rotl(c, 12) + rotl(d, 18)) >>> 0;
    } else {
      h = (this.seed + P5) >>> 0;
    }
    h = (h + this.length) >>> 0;
    let s = 0;
    while (s + 4 <= this.tailLength) {
      h = mul(rotl((h + mul(this.tail.readUInt32LE(s), P3)) >>> 0, 17), P4);
      s += 4;
    }
    while (s < this.tailLength) {
      h = mul(rotl((h + this.tail[s] * P5) >>> 0, 11), P1);
      s++;
    }
    h ^= h >>> 15;
    h = mul(h, P2);
    h ^= h >>> 13;
    h = mul(h, P3);
    h ^= h >>> 16;
    return h >>> 0;
  }
}

/** Decode one LZ4 block into `dst` (at least blockMaxSize bytes); returns the number of bytes written. */
export function decodeBlock(src, dst) {
  let s = 0;
  let d = 0;
  const end = src.length;
  while (s < end) {
    const token = src[s++];
    let literals = token >> 4;
    if (literals === 15) {
      let b;
      do {
        b = src[s++];
        literals += b;
      } while (b === 255);
    }
    if (s + literals > end) throw new Error('lz4 block: literal run past the block end');
    src.copy(dst, d, s, s + literals);
    s += literals;
    d += literals;
    if (s === end) break; // the last run is literals only
    const offset = src[s] | (src[s + 1] << 8);
    s += 2;
    if (offset === 0 || offset > d) throw new Error(`lz4 block: invalid match offset ${offset} at ${d}`);
    let match = (token & 15) + 4;
    if ((token & 15) === 15) {
      let b;
      do {
        b = src[s++];
        match += b;
      } while (b === 255);
    }
    const from = d - offset;
    if (offset >= match) {
      dst.copy(dst, d, from, from + match); // Buffer.copy is memmove, overlap-safe
    } else {
      for (let i = 0; i < match; i++) dst[d + i] = dst[from + i];
    }
    d += match;
  }
  return d;
}

/**
 * Streaming frame decoder. `onData` receives each decoded block as a Buffer view that is only
 * valid until the next call; copy it if it must outlive that. `end()` must be called at EOF.
 */
export class Lz4FrameDecoder {
  constructor(onData) {
    this.onData = onData;
    this.pending = Buffer.alloc(0);
    this.state = 'magic';
    this.blockChecksum = false;
    this.contentChecksum = false;
    this.blockMax = 0;
    this.window = null; // scratch buffer for one decoded block
    this.hash = null;
    this.descriptor = null;
    this.blocks = 0;
    this.bytes = 0;
  }

  /** Take `n` bytes if available: returns a view, or null (storing the rest) when short. */
  take(n) {
    if (this.pending.length < n) return null;
    const view = this.pending.subarray(0, n);
    this.pending = this.pending.subarray(n);
    return view;
  }

  push(chunk) {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    for (;;) {
      switch (this.state) {
        case 'magic': {
          const b = this.take(4);
          if (!b) return;
          const magic = b.readUInt32LE(0);
          if (magic === FRAME_MAGIC) {
            this.state = 'flg';
          } else if ((magic & 0xfffffff0) >>> 0 === SKIPPABLE_MAGIC) {
            this.state = 'skipSize'; // skippable frame: a size and that many ignored bytes
          } else {
            throw new Error(`not an LZ4 frame (magic 0x${magic.toString(16)})`);
          }
          break;
        }
        case 'skipSize': {
          const b = this.take(4);
          if (!b) return;
          this.skip = b.readUInt32LE(0);
          this.state = 'skip';
          break;
        }
        case 'skip': {
          const b = this.take(this.skip);
          if (!b) return;
          this.state = 'magic';
          break;
        }
        case 'flg': {
          const b = this.take(2);
          if (!b) return;
          const flg = b[0];
          if ((flg >> 6) !== 1) throw new Error(`lz4 frame: unsupported version ${(flg >> 6)}`);
          this.blockChecksum = (flg & 0x10) !== 0;
          this.contentChecksum = (flg & 0x04) !== 0;
          this.dictIdBytes = (flg & 0x03) * 4;
          const sizeId = (b[1] >> 4) & 7;
          if (!BLOCK_MAX_SIZE[sizeId]) throw new Error(`lz4 frame: invalid block max size id ${sizeId}`);
          this.blockMax = BLOCK_MAX_SIZE[sizeId];
          this.descriptor = Buffer.from(b); // FLG BD, then dict id and HC follow
          this.state = 'descriptor';
          break;
        }
        case 'descriptor': {
          const b = this.take(this.dictIdBytes + 1);
          if (!b) return;
          const dict = b.subarray(0, this.dictIdBytes);
          const hc = b[this.dictIdBytes];
          const hashed = new Xxh32();
          hashed.update(this.descriptor);
          hashed.update(dict);
          if (((hashed.digest() >>> 8) & 0xff) !== hc) throw new Error('lz4 frame: header checksum mismatch');
          this.window = Buffer.alloc(this.blockMax);
          this.hash = this.contentChecksum ? new Xxh32() : null;
          this.state = 'blockSize';
          break;
        }
        case 'blockSize': {
          const b = this.take(4);
          if (!b) return;
          this.blockSize = b.readUInt32LE(0);
          this.state = this.blockSize === 0 ? 'contentChecksum' : 'block';
          break;
        }
        case 'block': {
          const b = this.take(this.blockSize & 0x7fffffff);
          if (!b) return;
          const plain = this.blockSize & 0x80000000 ? b : b.length === 0 ? b : this.decode(b);
          if (this.hash) this.hash.update(plain);
          this.blocks++;
          this.bytes += plain.length;
          this.onData(plain);
          this.state = this.blockChecksum ? 'blockChecksum' : 'blockSize';
          break;
        }
        case 'blockChecksum': {
          const b = this.take(4);
          if (!b) return;
          // verified below in decode() for the block just emitted
          if (this.lastBlockChecksum !== b.readUInt32LE(0)) throw new Error('lz4 frame: block checksum mismatch');
          this.state = 'blockSize';
          break;
        }
        case 'contentChecksum': {
          if (!this.contentChecksum) {
            this.finishFrame();
            break;
          }
          const b = this.take(4);
          if (!b) return;
          const expected = this.hash.digest();
          if (expected !== b.readUInt32LE(0)) {
            throw new Error(`lz4 frame: content checksum mismatch (expected 0x${expected.toString(16)})`);
          }
          this.finishFrame();
          break;
        }
        case 'done':
          if (this.pending.length) throw new Error(`lz4 frame: ${this.pending.length} trailing bytes after the frame`);
          return;
        default:
          throw new Error(`lz4 frame: state ${this.state}`);
      }
    }
  }

  decode(b) {
    const length = decodeBlock(b, this.window);
    if (this.blockChecksum) {
      const h = new Xxh32();
      h.update(this.window.subarray(0, length));
      this.lastBlockChecksum = h.digest();
    }
    return this.window.subarray(0, length);
  }

  finishFrame() {
    this.state = 'done';
  }

  end() {
    if (this.state !== 'done') throw new Error(`lz4 frame: truncated (state ${this.state})`);
  }
}

/** Convenience: decode a complete frame held in memory. */
export function decodeFrame(buffer) {
  const parts = [];
  const decoder = new Lz4FrameDecoder((data) => parts.push(Buffer.from(data)));
  decoder.push(buffer);
  decoder.end();
  return Buffer.concat(parts);
}
