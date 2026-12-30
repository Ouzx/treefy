// SHA-256 as FIPS 180-4 has it, for a digest in the frame that asks: a browser's own (crypto.subtle) answers later, and no other runs everywhere the core does

// Every runtime has it, but not each one's types
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

/** The first 32 bits of the fractions of the first primes' roots, which SHA-256 takes its numbers from: square ones to start, cube ones a round. */
const fractions = (n: number, root: number) => {
  const primes: number[] = [];
  for (let p = 2; primes.length < n; p++) {
    if (primes.every((q) => p % q)) {
      primes.push(p);
    }
  }
  return primes.map((p) => ((p ** (1 / root) % 1) * 2 ** 32) | 0);
};
const START = fractions(8, 2);
const ROUNDS = fractions(64, 3);
const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** A text's SHA-256, in hex. */
export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text);
  // A 1 bit after it, zeros, then its length in bits, to a whole number of 64-byte blocks
  const data = new DataView(new ArrayBuffer(((bytes.length + 72) >> 6) << 6));
  new Uint8Array(data.buffer).set(bytes);
  data.setUint8(bytes.length, 0x80);
  data.setUint32(data.byteLength - 8, Math.floor(bytes.length / 2 ** 29));
  data.setUint32(data.byteLength - 4, bytes.length << 3);
  const sum = [...START];
  const w = new Int32Array(64);
  for (let at = 0; at < data.byteLength; at += 64) {
    for (let i = 0; i < 64; i++) {
      const [a, b] = [w[i - 15]!, w[i - 2]!];
      w[i] =
        i < 16
          ? data.getInt32(at + i * 4)
          : w[i - 16]! +
            (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) +
            w[i - 7]! +
            (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = sum as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let i = 0; i < 64; i++) {
      const one =
        (h +
          (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) +
          ((e & f) ^ (~e & g)) +
          ROUNDS[i]! +
          w[i]!) |
        0;
      const two =
        ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) +
          ((a & b) ^ (a & c) ^ (b & c))) |
        0;
      h = g;
      g = f;
      f = e;
      e = (d + one) | 0;
      d = c;
      c = b;
      b = a;
      a = (one + two) | 0;
    }
    for (const [i, x] of [a, b, c, d, e, f, g, h].entries()) {
      sum[i] = (sum[i]! + x) | 0;
    }
  }
  return sum.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
