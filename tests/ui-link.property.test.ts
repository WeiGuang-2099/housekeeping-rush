/**
 * 一班的链接（src/ui/link.ts）的性质测试，每条 LINK_RUNS 次。
 *
 * 生成器：
 * - 任意串：可打印 ASCII、全部码位（fast-check 的 binary 不产生半个代理对）、字素、空白很多的串（单位取自空格、制表符、
 *   全角空格、a、中文和辅助平面的字符）、60 到 140 个码位的 binary 串。规范的种子是这些串经 normalizeSeed 以后不是 null 的。
 * - 基础网址：路径三种之一；0 到 6 个参数，名字常是 seed、tier、Seed、lang，也有随机的，可以重复，值是 binary 串；
 *   有时带 # 和一段随机串；用 URLSearchParams 拼好以后取 new URL(...).href。另有一种直接用 fc.webQueryParameters()
 *   给出的原始查询串，覆盖奇怪的编码；还有一种一段一段拼的原始查询串（别的编码写的 %D6%D0、小写的转义、空段、
 *   写成 se%65d 的 seed 等）。
 *
 * 性质：1 规范化；2 互逆；3 保留来源、路径、# 后面和别的参数（解码以后的参数，以及段的原始写法）；4 幂等，改正过一次的
 * 网址不再改；5 任意查询串；6 不认识的档；7 随机种子；8 自检（生成器确实走到了要去首尾空白的、超长的、没带种子的、
 * 档不认识的、参数重复的、带 # 的、有别的参数的、别的编码写的，免得上面几条空过）。
 *
 * 特殊字符一律写成转义（\u{...}），文件里不出现字面的全角空格和 emoji。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Tier } from '../src/engine';
import {
  hasSeed,
  linkHref,
  MAX_SEED_LENGTH,
  normalizeSeed,
  normalizeTier,
  randomSeed,
  resolveLink,
  SEED_LENGTH,
  shareHref,
  type ShiftLink,
} from '../src/ui/link';
import { TIERS } from './helpers/play';

const LINK_RUNS = 500;

/** 空白很多的串用的单位：空格、制表符、全角空格、a、中文、辅助平面的字符。 */
const SPACY_UNITS = [' ', '\t', '\u{3000}', 'a', '小', '\u{1F9F9}'];

/** 任意串，见文件开头。 */
const anyStringArb = fc.oneof(
  fc.string(),
  fc.string({ unit: 'binary' }),
  fc.string({ unit: 'grapheme' }),
  fc.string({ unit: fc.constantFrom(...SPACY_UNITS) }),
  fc.string({ unit: 'binary', minLength: 60, maxLength: 140 }),
);

/** 规范的种子。 */
const canonicalSeedArb = anyStringArb.map(normalizeSeed).filter((seed): seed is string => seed !== null);
const tierArb = fc.constantFrom(...TIERS);
const linkArb: fc.Arbitrary<ShiftLink> = fc.record({ seed: canonicalSeedArb, tier: tierArb });

const PATHS = ['/', '/housekeeping-rush/', '/housekeeping-rush/index.html'] as const;
const pathArb = fc.constantFrom(...PATHS);
const hashArb = fc.option(fc.string({ unit: 'binary', maxLength: 8 }), { nil: null });

/** 拼成一个网址再交给 URL 规范一遍。 */
function toBase(path: string, query: string, hash: string | null): string {
  return new URL(`https://example.test${path}${query === '' ? '' : `?${query}`}${hash === null ? '' : `#${hash}`}`).href;
}

/** 参数名：常是 seed、tier、Seed、lang，也有随机的。 */
const nameArb = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom('seed', 'tier', 'Seed', 'lang') },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 6 }) },
);
/** 用 URLSearchParams 拼出来的基础网址。 */
const builtBaseArb = fc
  .record({
    path: pathArb,
    pairs: fc.array(fc.tuple(nameArb, fc.string({ unit: 'binary', maxLength: 12 })), { maxLength: 6 }),
    hash: hashArb,
  })
  .map(({ path, pairs, hash }) => toBase(path, new URLSearchParams(pairs).toString(), hash));
/** 查询串是 fc.webQueryParameters() 原样给出的基础网址。 */
const rawBaseArb = fc
  .record({ path: pathArb, query: fc.webQueryParameters(), hash: hashArb })
  .map(({ path, query, hash }) => toBase(path, query, hash));
/**
 * 一段一段拼出来的原始查询串，段照原来的写法：有别的编码写的（%D6%D0 解不成 UTF-8）、小写的百分号转义、加号、%20、
 * 没有等号的、空段、名字写成 se%65d 的 seed，以及 fc.webQueryParameters() 给的。
 */
const RAW_PIECES = ['from=%D6%D0', 'q=%e5%b0%8f', 'a=%20b', 'x=a+b', 'c', '', '=b', 'se%65d=abc', 'tier=Weekend', 'Seed=a', 'seed=+x+', '%ZZ=1'];
const pieceBaseArb = fc
  .record({
    path: pathArb,
    pieces: fc.array(fc.oneof(fc.constantFrom(...RAW_PIECES), fc.webQueryParameters()), { maxLength: 6 }),
    hash: hashArb,
  })
  .map(({ path, pieces, hash }) => toBase(path, pieces.join('&'), hash));
const baseArb = fc.oneof(
  { weight: 3, arbitrary: builtBaseArb },
  { weight: 1, arbitrary: rawBaseArb },
  { weight: 1, arbitrary: pieceBaseArb },
);

/** 任意查询串：原始的、任意码位的、拼出来的（常带 seed、tier）。 */
const queryArb = fc.oneof(
  fc.webQueryParameters(),
  fc.string({ unit: 'binary' }),
  fc.array(fc.tuple(nameArb, anyStringArb), { maxLength: 6 }).map((pairs) => new URLSearchParams(pairs).toString()),
);

/** 一调用就让测试失败的 makeSeed。 */
function neverMakeSeed(): string {
  throw new Error('不该调用 makeSeed');
}

/** href 的查询参数，按顺序。 */
function paramsOf(href: string): [string, string][] {
  return [...new URL(href).searchParams];
}

/** href 的查询串按 & 分成的段，照原来的写法（不解码）；没有查询串是一个空段。 */
function rawPiecesOf(href: string): string[] {
  return new URL(href).search.slice(1).split('&');
}

/** href 里 # 和它后面的部分；没有 # 是 null。查询串里的 # 一定转义过，第一个 # 就是开头。 */
function fragmentOf(href: string): string | null {
  const index = href.indexOf('#');
  return index < 0 ? null : href.slice(index);
}

/** 规范的种子：非空、首尾没有空白、不超过 MAX_SEED_LENGTH 个码位。 */
function isCanonicalSeed(seed: string): boolean {
  return seed !== '' && seed.trim() === seed && Array.from(seed).length <= MAX_SEED_LENGTH;
}

describe('性质 1：规范化', () => {
  it('结果是 null，或者是规范的种子、再规范化一次不变、是去掉首尾空白以后的前缀；输入本来就规范时原样返回', () => {
    fc.assert(
      fc.property(anyStringArb, (raw) => {
        const seed = normalizeSeed(raw);
        if (seed === null) {
          // 只有去掉空白以后是空的才给 null：截短不会截成空串。
          expect(raw.trim()).toBe('');
        } else {
          expect(isCanonicalSeed(seed)).toBe(true);
          expect(normalizeSeed(seed)).toBe(seed);
          expect(raw.trim().startsWith(seed)).toBe(true);
        }
        if (isCanonicalSeed(raw)) expect(seed).toBe(raw);
      }),
      { numRuns: LINK_RUNS },
    );
  });
});

describe('性质 2：互逆', () => {
  it('任意规范的种子、任意档、任意基础网址：linkHref 和 shareHref 写进去再用 resolveLink 读回来相同，不调用 makeSeed', () => {
    fc.assert(
      fc.property(linkArb, baseArb, (link, base) => {
        expect(resolveLink(new URL(linkHref(base, link)).search, neverMakeSeed)).toEqual(link);
        expect(resolveLink(new URL(shareHref(base, link)).search, neverMakeSeed)).toEqual(link);
      }),
      { numRuns: LINK_RUNS },
    );
  });
});

describe('性质 3：保留', () => {
  it('linkHref：来源、路径和 # 后面不变；查询参数先是 seed、tier，后面按原顺序正好是 base 里名字不是 seed、tier 的参数', () => {
    fc.assert(
      fc.property(linkArb, baseArb, (link, base) => {
        const href = linkHref(base, link);
        const before = new URL(base);
        const after = new URL(href);
        expect(after.origin).toBe(before.origin);
        expect(after.pathname).toBe(before.pathname);
        expect(fragmentOf(href)).toBe(fragmentOf(base));
        const others = paramsOf(base).filter(([name]) => name !== 'seed' && name !== 'tier');
        expect(paramsOf(href)).toEqual([['seed', link.seed], ['tier', link.tier], ...others]);
      }),
      { numRuns: LINK_RUNS },
    );
  });

  it('linkHref：别的参数一字不改：结果的查询串去掉开头 seed、tier 两段以后，正好是 base 里不是 seed、tier、也不是空段的那些段', () => {
    fc.assert(
      fc.property(linkArb, baseArb, (link, base) => {
        const href = linkHref(base, link);
        const isLinkPiece = (piece: string): boolean => {
          const params = new URLSearchParams(piece);
          return params.has('seed') || params.has('tier');
        };
        const kept = rawPiecesOf(base).filter((piece) => piece !== '' && !isLinkPiece(piece));
        const pieces = rawPiecesOf(href);
        expect(pieces.slice(2)).toEqual(kept);
        expect(new URLSearchParams(pieces[0]).get('seed')).toBe(link.seed);
        expect(new URLSearchParams(pieces[1]).get('tier')).toBe(link.tier);
      }),
      { numRuns: LINK_RUNS },
    );
  });

  it('shareHref：来源和路径不变；查询参数正好是 seed、tier 两项，没有 #', () => {
    fc.assert(
      fc.property(linkArb, baseArb, (link, base) => {
        const href = shareHref(base, link);
        const before = new URL(base);
        const after = new URL(href);
        expect(after.origin).toBe(before.origin);
        expect(after.pathname).toBe(before.pathname);
        expect(paramsOf(href)).toEqual([
          ['seed', link.seed],
          ['tier', link.tier],
        ]);
        expect(href).not.toContain('#');
      }),
      { numRuns: LINK_RUNS },
    );
  });
});

describe('性质 4：幂等', () => {
  it('linkHref 对它自己的结果再调一次不变；shareHref 不管地址栏改没改正都一样', () => {
    fc.assert(
      fc.property(linkArb, baseArb, (link, base) => {
        const href = linkHref(base, link);
        expect(linkHref(href, link)).toBe(href);
        expect(shareHref(href, link)).toBe(shareHref(base, link));
      }),
      { numRuns: LINK_RUNS },
    );
  });

  it('像打开页面那样读一次、改正一次：改正后的网址再读还是同一班，再改正也逐字不变（不会第二次改写历史记录）', () => {
    fc.assert(
      fc.property(baseArb, (base) => {
        const link = resolveLink(new URL(base).search, () => 'fresh7');
        const href = linkHref(base, link);
        const again = resolveLink(new URL(href).search, neverMakeSeed);
        expect(again).toEqual(link);
        expect(linkHref(href, again)).toBe(href);
      }),
      { numRuns: LINK_RUNS },
    );
  });
});

describe('性质 5：任意查询串', () => {
  it('档是三档之一，种子是规范的；makeSeed 被调用一次当且仅当第一个 seed 规范化以后是 null，也就是 hasSeed 为 false；写回网址再解析得到同一班，不再调用 makeSeed', () => {
    // 自检：带了有效种子的和没带的两边都走到了。
    let made = 0;
    let given = 0;
    fc.assert(
      fc.property(queryArb, (query) => {
        let calls = 0;
        const link = resolveLink(query, () => {
          calls++;
          return 'fresh8';
        });
        expect(TIERS).toContain(link.tier);
        expect(isCanonicalSeed(link.seed)).toBe(true);
        const missing = normalizeSeed(new URLSearchParams(query).get('seed')) === null;
        expect(calls).toBe(missing ? 1 : 0);
        // hasSeed 说的正好是 resolveLink 用不用 makeSeed（首页据此定能不能选难度）。
        expect(hasSeed(query)).toBe(!missing);
        if (missing) {
          expect(link.seed).toBe('fresh8');
          made++;
        } else {
          given++;
        }
        const href = linkHref('https://example.test/housekeeping-rush/', link);
        expect(resolveLink(new URL(href).search, neverMakeSeed)).toEqual(link);
      }),
      { numRuns: LINK_RUNS },
    );
    expect(made).toBeGreaterThan(0);
    expect(given).toBeGreaterThan(0);
  });
});

/** 三档的名字，随机改大小写、前后加空白。 */
const tierLikeArb = fc
  .record({
    tier: tierArb,
    upper: fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }),
    before: fc.string({ unit: fc.constantFrom(' ', '\t', '\u{3000}'), maxLength: 2 }),
    after: fc.string({ unit: fc.constantFrom(' ', '\n', '\u{3000}'), maxLength: 2 }),
  })
  .map(({ tier, upper, before, after }) => {
    const cased = Array.from(tier, (char, index) => (upper[index] === true ? char.toUpperCase() : char)).join('');
    return `${before}${cased}${after}`;
  });

describe('性质 6：不认识的档', () => {
  it('任意串去首尾空白、转小写以后是三档的名字就是那一档，否则解析成标准档', () => {
    let named = 0;
    fc.assert(
      fc.property(fc.oneof(anyStringArb, tierLikeArb), (raw) => {
        const query = new URLSearchParams([
          ['seed', 'k7m2qx'],
          ['tier', raw],
        ]).toString();
        const value = raw.trim().toLowerCase();
        const known = (TIERS as readonly string[]).includes(value);
        if (known) named++;
        expect(resolveLink(query, neverMakeSeed).tier).toBe(known ? value : 'standard');
        expect(normalizeTier(raw)).toBe(known ? value : null);
      }),
      { numRuns: LINK_RUNS },
    );
    // 自检：两边都走到了。
    expect(named).toBeGreaterThan(0);
  });
});

describe('性质 7：随机种子', () => {
  it('任意 6 个 32 位整数：6 个字母表里的字符，是 normalizeSeed 的不动点，写进网址原样出现', () => {
    fc.assert(
      fc.property(fc.uint32Array({ minLength: SEED_LENGTH, maxLength: SEED_LENGTH }), tierArb, (words, tier: Tier) => {
        const seed = randomSeed(words);
        // 字母表在这里另写一遍，不引用 link.ts 的常数。
        expect(seed).toMatch(/^[23456789abcdefghjkmnpqrstvwxyz]{6}$/);
        expect(normalizeSeed(seed)).toBe(seed);
        expect(linkHref('https://example.test/', { seed, tier })).toBe(`https://example.test/?seed=${seed}&tier=${tier}`);
      }),
      { numRuns: LINK_RUNS },
    );
  });
});

describe('性质 8：自检', () => {
  it('固定种子抽 1000 个：要去首尾空白的、超过 64 个码位的、没带种子的、档不认识的、seed 或 tier 重复的、带 # 的、有别的参数的都有', () => {
    const strings = fc.sample(anyStringArb, { seed: 20261128, numRuns: 1000 });
    expect(strings.some((raw) => raw.trim() !== raw && raw.trim() !== '')).toBe(true);
    expect(strings.some((raw) => Array.from(raw.trim()).length > MAX_SEED_LENGTH)).toBe(true);
    expect(strings.some((raw) => raw.trim() === '')).toBe(true);

    const bases = fc.sample(baseArb, { seed: 20261128, numRuns: 1000 });
    const queries = bases.map((base) => new URL(base).searchParams);
    expect(queries.some((params) => params.get('seed') === null)).toBe(true);
    expect(queries.some((params) => params.get('seed') !== null && normalizeSeed(params.get('seed')) === null)).toBe(true);
    expect(queries.some((params) => params.get('seed') !== null && normalizeSeed(params.get('seed')) !== null)).toBe(true);
    expect(queries.some((params) => params.get('tier') !== null && normalizeTier(params.get('tier')) === null)).toBe(true);
    expect(queries.some((params) => params.getAll('seed').length > 1)).toBe(true);
    expect(queries.some((params) => params.getAll('tier').length > 1)).toBe(true);
    expect(bases.some((base) => base.includes('#'))).toBe(true);
    expect(queries.some((params) => [...params.keys()].some((name) => name !== 'seed' && name !== 'tier'))).toBe(true);
    // 原始查询串那一种也走到了：有百分号转义。
    expect(bases.some((base) => /%[0-9A-Fa-f]{2}/.test(new URL(base).search))).toBe(true);
    // 一段一段拼的那一种也走到了：别的编码写的、小写的转义、名字写成 se%65d 的 seed、空段，各自都有。
    for (const raw of ['from=%D6%D0', 'q=%e5%b0%8f', 'se%65d=abc']) expect(bases.some((base) => base.includes(raw)), raw).toBe(true);
    expect(bases.some((base) => rawPiecesOf(base).length > 1 && rawPiecesOf(base).includes(''))).toBe(true);

    const seeds = fc.sample(canonicalSeedArb, { seed: 20261128, numRuns: 1000 });
    expect(seeds.some((seed) => Array.from(seed).length === MAX_SEED_LENGTH)).toBe(true);
    expect(seeds.some((seed) => /\s/.test(seed))).toBe(true);
    expect(seeds.some((seed) => Array.from(seed).length < seed.length)).toBe(true);
  });
});
