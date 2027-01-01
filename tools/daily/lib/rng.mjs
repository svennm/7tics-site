// rng.mjs — splitmix64, the generator voldesk's practice match draws its charts with: the same numbers on every
// machine, from the seed alone.
const MASK = (1n << 64n) - 1n;

export class Rng {
  constructor(seed) {
    this.s = BigInt.asUintN(64, BigInt(seed));
  }
  next() {
    this.s = (this.s + 0x9e3779b97f4a7c15n) & MASK;
    let z = this.s;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
    return z ^ (z >> 31n);
  }
  unit() {
    return Number(this.next() >> 11n) / 2 ** 53; // [0, 1)
  }
  below(n) {
    return n <= 0 ? 0 : Number(this.next() % BigInt(n));
  }
  pick(list) {
    return list[this.below(list.length)];
  }
  shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

// A seed from words (FNV-1a, 64 bits), so a year's sets are named by a sentence and not by a number someone has to keep.
export function seedOf(text) {
  let h = 0xcbf29ce484222325n;
  for (const c of Buffer.from(String(text), 'utf8')) {
    h ^= BigInt(c);
    h = (h * 0x100000001b3n) & MASK;
  }
  return h;
}
