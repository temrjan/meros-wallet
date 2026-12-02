/**
 * Keccak-256: the hash Ethereum uses, for example for the EIP-55 address
 * checksum.
 *
 * This is the original Keccak submission with capacity 512 (rate 136 bytes)
 * and the Keccak padding `0x01 … 0x80`. It is NOT FIPS 202 SHA3-256, which
 * pads with `0x06` and gives different digests.
 *
 * Plain TypeScript, no dependency. Each 64-bit lane of the Keccak-f[1600]
 * state is kept as two 32-bit halves, because JavaScript bitwise operators
 * work on 32-bit integers.
 */

/* eslint-disable no-bitwise -- Keccak-f[1600] is defined by XOR, AND, NOT and
   rotations of 64-bit lanes; this module is that arithmetic and nothing else. */

/** Bytes absorbed per permutation: 1600 - 2 * 256 bits. */
const RATE_BYTES = 136;

/** First padding byte: the Keccak domain, before the SHA-3 `0x06` existed. */
const KECCAK_DOMAIN = 0x01;

/** Round constants of the iota step, as [low 32 bits, high 32 bits]. */
const ROUND_CONSTANTS: ReadonlyArray<readonly [number, number]> = [
  [0x00000001, 0x00000000],
  [0x00008082, 0x00000000],
  [0x0000808a, 0x80000000],
  [0x80008000, 0x80000000],
  [0x0000808b, 0x00000000],
  [0x80000001, 0x00000000],
  [0x80008081, 0x80000000],
  [0x00008009, 0x80000000],
  [0x0000008a, 0x00000000],
  [0x00000088, 0x00000000],
  [0x80008009, 0x00000000],
  [0x8000000a, 0x00000000],
  [0x8000808b, 0x00000000],
  [0x0000008b, 0x80000000],
  [0x00008089, 0x80000000],
  [0x00008003, 0x80000000],
  [0x00008002, 0x80000000],
  [0x00000080, 0x80000000],
  [0x0000800a, 0x00000000],
  [0x8000000a, 0x80000000],
  [0x80008081, 0x80000000],
  [0x00008080, 0x80000000],
  [0x80000001, 0x00000000],
  [0x80008008, 0x80000000],
];

/** Rotation offsets of the rho step, indexed by lane `x + 5 * y`. */
// prettier-ignore
const RHO_OFFSETS: readonly number[] = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

/**
 * Rotates the 64-bit lane `(lo, hi)` left by `n` (0..63) and writes it to
 * lane `lane` of `out`.
 */
function rotateInto(
  out: Uint32Array,
  lane: number,
  lo: number,
  hi: number,
  n: number,
): void {
  let l = lo;
  let h = hi;
  let r = n;
  if (r >= 32) {
    l = hi;
    h = lo;
    r -= 32;
  }
  if (r === 0) {
    out[2 * lane] = l;
    out[2 * lane + 1] = h;
    return;
  }
  out[2 * lane] = (l << r) | (h >>> (32 - r));
  out[2 * lane + 1] = (h << r) | (l >>> (32 - r));
}

/** Keccak-f[1600] on `state`: 25 lanes as 50 words, low half first. */
function keccakF1600(state: Uint32Array): void {
  const c = new Uint32Array(10);
  const b = new Uint32Array(50);
  for (const [rcLo, rcHi] of ROUND_CONSTANTS) {
    // theta: C[x] = A[x, 0] ^ … ^ A[x, 4]; A[x, y] ^= C[x - 1] ^ rot(C[x + 1], 1)
    c.fill(0);
    for (let x = 0; x < 5; x += 1) {
      for (let y = 0; y < 25; y += 5) {
        c[2 * x] ^= state[2 * (x + y)];
        c[2 * x + 1] ^= state[2 * (x + y) + 1];
      }
    }
    for (let x = 0; x < 5; x += 1) {
      const prev = (x + 4) % 5;
      const next = (x + 1) % 5;
      const nextLo = c[2 * next];
      const nextHi = c[2 * next + 1];
      const dLo = c[2 * prev] ^ ((nextLo << 1) | (nextHi >>> 31));
      const dHi = c[2 * prev + 1] ^ ((nextHi << 1) | (nextLo >>> 31));
      for (let y = 0; y < 25; y += 5) {
        state[2 * (x + y)] ^= dLo;
        state[2 * (x + y) + 1] ^= dHi;
      }
    }
    // rho and pi: B[y, 2x + 3y] = rot(A[x, y], r[x, y])
    for (let x = 0; x < 5; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        const lane = x + 5 * y;
        const target = y + 5 * ((2 * x + 3 * y) % 5);
        rotateInto(
          b,
          target,
          state[2 * lane],
          state[2 * lane + 1],
          RHO_OFFSETS[lane],
        );
      }
    }
    // chi: A[x, y] = B[x, y] ^ (~B[x + 1, y] & B[x + 2, y])
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x += 1) {
        const i = x + y;
        const i1 = ((x + 1) % 5) + y;
        const i2 = ((x + 2) % 5) + y;
        state[2 * i] = b[2 * i] ^ (~b[2 * i1] & b[2 * i2]);
        state[2 * i + 1] = b[2 * i + 1] ^ (~b[2 * i1 + 1] & b[2 * i2 + 1]);
      }
    }
    // iota
    state[0] ^= rcLo;
    state[1] ^= rcHi;
  }
}

/** XORs one `RATE_BYTES` block of `block` into `state`, little-endian per lane. */
function absorbBlock(state: Uint32Array, block: Uint8Array): void {
  for (let i = 0; i < RATE_BYTES; i += 1) {
    const word = i >>> 2;
    state[word] ^= block[i] << (8 * (i & 3));
  }
  keccakF1600(state);
}

/** Keccak-256 digest (32 bytes) of `input`. */
export function keccak256(input: Uint8Array): Uint8Array {
  const state = new Uint32Array(50);
  let offset = 0;
  for (; offset + RATE_BYTES <= input.length; offset += RATE_BYTES) {
    absorbBlock(state, input.subarray(offset, offset + RATE_BYTES));
  }
  // Last block: the remaining bytes, the domain byte, zeros, and 0x80 in the
  // last byte. With 135 remaining bytes both marks share one byte (0x81).
  const last = new Uint8Array(RATE_BYTES);
  last.set(input.subarray(offset));
  last[input.length - offset] = KECCAK_DOMAIN;
  last[RATE_BYTES - 1] |= 0x80;
  absorbBlock(state, last);

  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = (state[i >>> 2] >>> (8 * (i & 3))) & 0xff;
  }
  return out;
}
