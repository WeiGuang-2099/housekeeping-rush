import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng, createSeekableRng, hashSeed, mixSeed } from '../src/engine/rng';

const take = (seed: string, count: number): number[] => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.next());
};

describe('rng', () => {
  it('同一个种子产生同一串随机数', () => {
    fc.assert(
      fc.property(fc.string(), (seed) => {
        expect(take(seed, 20)).toEqual(take(seed, 20));
      }),
    );
  });

  it('不同的种子产生不同的序列', () => {
    expect(take('2026-11-13', 10)).not.toEqual(take('2026-11-14', 10));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
  });

  it('next 落在 [0, 1) 之内', () => {
    fc.assert(
      fc.property(fc.string(), (seed) => {
        for (const value of take(seed, 50)) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThan(1);
        }
      }),
    );
  });

  it('int 不越界，而且两端都能取到', () => {
    const rng = createRng('int');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const value = rng.int(3, 6);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(6);
      seen.add(value);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
  });

  it('pick 不会抽到权重为 0 的元素，频率大致符合权重', () => {
    const rng = createRng('pick');
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 6000; i++) {
      counts[rng.pick(['a', 'b', 'c'] as const, [1, 0, 2])]++;
    }
    expect(counts.b).toBe(0);
    expect(counts.a / 6000).toBeCloseTo(1 / 3, 1);
    expect(counts.c / 6000).toBeCloseTo(2 / 3, 1);
  });

  it('pick 遇到空列表或全零权重会报错', () => {
    const rng = createRng('errors');
    expect(() => rng.pick([])).toThrow();
    expect(() => rng.pick(['a', 'b'], [0, 0])).toThrow();
    expect(() => rng.pick(['a', 'b'], [1])).toThrow();
  });

  it('shuffle 返回一个排列，不修改原数组', () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.integer(), { maxLength: 30 }), (seed, items) => {
        const original = items.slice();
        const shuffled = createRng(seed).shuffle(items);
        expect(items).toEqual(original);
        expect(shuffled.slice().sort((x, y) => x - y)).toEqual(original.slice().sort((x, y) => x - y));
      }),
    );
  });
});

describe('createSeekableRng：能换起点的随机流', () => {
  it('性质：换到 hashSeed(种子) 起，和 createRng(种子) 给出同一串；抽到一半再换一次就从头开始，和以前抽过什么无关', () => {
    fc.assert(
      fc.property(fc.string(), fc.integer(), fc.nat({ max: 30 }), (seed, other, before) => {
        const rng = createSeekableRng();
        // 先在别的起点上抽几个，再换到这条流上抽两遍。
        rng.seek(other);
        for (let i = 0; i < before; i++) rng.next();
        for (let round = 0; round < 2; round++) {
          rng.seek(hashSeed(seed));
          expect(Array.from({ length: 20 }, () => rng.next())).toEqual(take(seed, 20));
        }
      }),
    );
  });
});

describe('mixSeed：派生第几条随机流的起点', () => {
  /** 固定的几个种子，含 32 位的两头。 */
  const SEEDS = [0, 1, 20261222, 0xffffffff, hashSeed('mixSeed')];

  it('性质：返回 32 位无符号整数，同样的参数给出同样的数', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.nat(), (seed, index) => {
        const mixed = mixSeed(seed, index);
        expect(mixed).toBe(mixed >>> 0);
        expect(mixSeed(seed, index)).toBe(mixed);
      }),
    );
  });

  it.each(SEEDS)('种子 %i：前 100000 条的起点互不相同', (seed) => {
    const count = 100_000;
    expect(new Set(Array.from({ length: count }, (_, index) => mixSeed(seed, index))).size).toBe(count);
  });

  // 采样是一层套一层派生的（第几个场景，哪间房的哪一类，第几次重抽），两层的序号加起来一样的也不能撞上。
  it.each(SEEDS)('种子 %i：两层套着派生，300 乘 300 条的起点几乎都不同', (seed) => {
    const count = 300;
    const starts = Array.from({ length: count * count }, (_, i) => mixSeed(mixSeed(seed, Math.floor(i / count)), i % count));
    // 真随机的 32 位数，90000 个里平均也会撞上一对。
    expect(new Set(starts).size).toBeGreaterThan(count * count - 10);
  });

  // 每条流常常只用头一两个数，所以相邻两条的头两个数必须互不相干。
  it.each(SEEDS)('种子 %i：各条流的第一个数在 [0, 1) 上均匀，和第几条无关，和自己的第二个数、上一条的头两个数也无关', (seed) => {
    const count = 20_000;
    const rng = createSeekableRng();
    const draws = Array.from({ length: count }, (_, index) => {
      rng.seek(mixSeed(seed, index));
      return { index, first: rng.next(), second: rng.next() };
    });
    const first = draws.map((draw) => draw.first);

    // 分成 20 格的卡方，自由度 19，超过 45 的概率不到千分之一。
    const bins = new Array<number>(20).fill(0);
    for (const value of first) {
      const bin = Math.floor(value * bins.length);
      bins[bin] = (bins[bin] ?? 0) + 1;
    }
    const expected = count / bins.length;
    expect(bins.reduce((sum, seen) => sum + (seen - expected) ** 2 / expected, 0)).toBeLessThan(45);

    // 不相关时相关系数的标准差约为 1 / sqrt(n)，容差取 4 个标准差。
    const tolerance = 4 / Math.sqrt(count);
    const others: [string, number[], number[]][] = [
      ['第几条', first, draws.map((draw) => draw.index)],
      ['自己的第二个数', first, draws.map((draw) => draw.second)],
      ['上一条的第一个数', first.slice(1), first.slice(0, -1)],
      ['上一条的第二个数', first.slice(1), draws.slice(0, -1).map((draw) => draw.second)],
    ];
    for (const [label, xs, ys] of others) expect(Math.abs(correlation(xs, ys)), label).toBeLessThan(tolerance);
  });
});

/** 两串一样长的数的相关系数。 */
function correlation(xs: readonly number[], ys: readonly number[]): number {
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [mx, my] = [mean(xs), mean(ys)];
  let [xy, xx, yy] = [0, 0, 0];
  xs.forEach((x, i) => {
    const y = ys[i] ?? Number.NaN;
    xy += (x - mx) * (y - my);
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
  });
  return xy / Math.sqrt(xx * yy);
}
