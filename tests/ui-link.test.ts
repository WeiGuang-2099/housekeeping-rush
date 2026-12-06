/**
 * 一班的链接（src/ui/link.ts）的单元测试：读档、读种子、解析查询串、地址栏的规范写法、复制出去的链接、随机种子，
 * 以及常数的自检。规则写在 link.ts 的文件开头；任意输入上的性质在 tests/ui-link.property.test.ts。
 *
 * 特殊字符一律写成转义（\u{...}），文件里不出现字面的全角空格、替换字符和 emoji。
 */

import { describe, expect, it } from 'vitest';
import type { Tier } from '../src/engine';
import {
  DEFAULT_TIER,
  isTier,
  linkHref,
  MAX_SEED_LENGTH,
  normalizeSeed,
  normalizeTier,
  randomSeed,
  resolveLink,
  SEED_ALPHABET,
  SEED_LENGTH,
  SEED_PARAM,
  shareHref,
  TIER_PARAM,
  type ShiftLink,
} from '../src/ui/link';
import { errorOf } from './helpers/drive';
import { TIERS } from './helpers/play';

/** 辅助平面的一个字符（U+1F9F9），在 UTF-16 里占两个代码单元。 */
const ASTRAL = '\u{1F9F9}';
/** 全角空格（U+3000），trim 会去掉它。 */
const IDEOGRAPHIC_SPACE = '\u{3000}';
/** 替换字符（U+FFFD）：URLSearchParams 把坏的 UTF-8 字节解成它。 */
const REPLACEMENT = '\u{FFFD}';

/** 一调用就让测试失败的 makeSeed：网址里带了有效的种子时不该调用它。 */
function neverMakeSeed(): string {
  throw new Error('不该调用 makeSeed');
}

/** 记下调用次数的 makeSeed，每次给 seed。 */
function countingMakeSeed(seed: string): { readonly make: () => string; readonly calls: () => number } {
  let calls = 0;
  return {
    make: () => {
      calls++;
      return seed;
    },
    calls: () => calls,
  };
}

/** href 的查询参数，按顺序。 */
function paramsOf(href: string): [string, string][] {
  return [...new URL(href).searchParams];
}

describe('常数', () => {
  it('参数名和默认档钉住：改名会让分享出去的链接失效', () => {
    expect(SEED_PARAM).toBe('seed');
    expect(TIER_PARAM).toBe('tier');
    expect(DEFAULT_TIER).toBe('standard');
    expect(SEED_LENGTH).toBe(6);
    expect(MAX_SEED_LENGTH).toBe(64);
  });

  it('字母表：30 个字符互不相同，只有小写字母和数字，不含容易看混的 0、1、i、l、o 和 u；随机种子不超过长度上限', () => {
    expect(SEED_ALPHABET).toBe('23456789abcdefghjkmnpqrstvwxyz');
    expect(SEED_ALPHABET.length).toBe(30);
    expect(new Set(SEED_ALPHABET).size).toBe(30);
    expect(SEED_ALPHABET).toMatch(/^[a-z0-9]+$/);
    for (const confusing of ['0', '1', 'i', 'l', 'o', 'u']) expect(SEED_ALPHABET).not.toContain(confusing);
    expect(SEED_LENGTH).toBeLessThanOrEqual(MAX_SEED_LENGTH);
  });
});

describe('isTier、normalizeTier', () => {
  it('isTier：三档为 true；大小写不同、空串和原型链上的名字都是 false（用的是 hasOwn，不是 in）', () => {
    for (const tier of TIERS) expect(isTier(tier), tier).toBe(true);
    for (const name of ['Standard', '', 'toString', '__proto__', 'constructor', 'hasOwnProperty', 'valueOf', 'hard']) {
      expect(isTier(name), name).toBe(false);
    }
  });

  it('normalizeTier：去首尾空白、转小写以后认得；不认识的、空串和没带（null）给 null', () => {
    expect(normalizeTier('standard')).toBe('standard');
    expect(normalizeTier(' Tight ')).toBe('tight');
    expect(normalizeTier('WEEKEND')).toBe('weekend');
    expect(normalizeTier(`\t${IDEOGRAPHIC_SPACE}Weekend\n`)).toBe('weekend');
    for (const raw of ['hard', '标准档', '', ' ', 'toString', '__proto__']) expect(normalizeTier(raw), raw).toBeNull();
    expect(normalizeTier(null)).toBeNull();
  });
});

describe('normalizeSeed', () => {
  it('没带、空串、只有空白（含全角空格、制表符和换行）给 null', () => {
    for (const raw of [null, '', '   ', IDEOGRAPHIC_SPACE, '\t\n']) expect(normalizeSeed(raw), JSON.stringify(raw)).toBeNull();
  });

  it('去掉首尾空白，中间的空格留着；大小写、中文和辅助平面的字符原样', () => {
    expect(normalizeSeed(' abc ')).toBe('abc');
    expect(normalizeSeed(' a  b ')).toBe('a  b');
    expect(normalizeSeed(`${IDEOGRAPHIC_SPACE}k7m2qx\t`)).toBe('k7m2qx');
    for (const seed of ['AbC', 'sim-0', '小样 1', ASTRAL, `a${ASTRAL}b`]) expect(normalizeSeed(seed), seed).toBe(seed);
  });

  it('64 个码位不截，65 个截成 64 个', () => {
    expect(normalizeSeed('a'.repeat(64))).toBe('a'.repeat(64));
    expect(normalizeSeed('a'.repeat(65))).toBe('a'.repeat(64));
    expect(normalizeSeed('b'.repeat(200))).toBe('b'.repeat(64));
  });

  it('按码位截：65 个辅助平面的字符截成 64 个码位（128 个代码单元），不切开代理对', () => {
    const seed = normalizeSeed(ASTRAL.repeat(65));
    expect(seed).toBe(ASTRAL.repeat(64));
    expect(seed?.length).toBe(128);
    expect(Array.from(seed ?? '').length).toBe(64);
  });

  it('截完再去掉末尾空白：第 64 个码位是空格时，得 63 个 a', () => {
    expect(normalizeSeed(`${'a'.repeat(63)} b`)).toBe('a'.repeat(63));
    expect(normalizeSeed(`${'a'.repeat(62)}${IDEOGRAPHIC_SPACE}\tb`)).toBe('a'.repeat(62));
  });

  it('前面的空白先去掉再数码位：前后各有空白的 64 个 a 不截', () => {
    expect(normalizeSeed(`   ${'a'.repeat(64)}   `)).toBe('a'.repeat(64));
  });

  it('已经规范的原样返回', () => {
    for (const seed of ['k7m2qx', 'sim-0', 'a b', '小样 1', 'x'.repeat(64)]) expect(normalizeSeed(seed)).toBe(seed);
  });
});

describe('resolveLink', () => {
  it('带了有效的种子时不调用 makeSeed', () => {
    expect(resolveLink('?seed=k7m2qx&tier=tight', neverMakeSeed)).toEqual({ seed: 'k7m2qx', tier: 'tight' });
    expect(resolveLink('seed=sim-0', neverMakeSeed)).toEqual({ seed: 'sim-0', tier: 'standard' });
  });

  it('没带种子、种子是空的或只有空白：makeSeed 正好调用一次，用它的结果', () => {
    for (const search of ['', '?', '?seed=', '?seed', '?seed=+++', '?seed=%20', '?tier=weekend', '?Seed=abc']) {
      const maker = countingMakeSeed('k7m2qx');
      const link = resolveLink(search, maker.make);
      expect(link.seed, search).toBe('k7m2qx');
      expect(maker.calls(), search).toBe(1);
    }
  });

  it('没带档、档不认识给标准档；档去首尾空白、不分大小写', () => {
    expect(resolveLink('?seed=a', neverMakeSeed).tier).toBe('standard');
    expect(resolveLink('?seed=a&tier=hard', neverMakeSeed).tier).toBe('standard');
    expect(resolveLink('?seed=a&tier=', neverMakeSeed).tier).toBe('standard');
    expect(resolveLink('?seed=a&tier=+Tight+', neverMakeSeed).tier).toBe('tight');
    expect(resolveLink('?seed=a&tier=WEEKEND', neverMakeSeed).tier).toBe('weekend');
    expect(resolveLink('?seed=a&tier=toString', neverMakeSeed).tier).toBe('standard');
  });

  it('解码：加号是空格，%2B 是加号，UTF-8 的中文，不成形的 % 原样，坏的字节是替换字符', () => {
    expect(resolveLink('?seed=a+b', neverMakeSeed).seed).toBe('a b');
    expect(resolveLink('?seed=a%2Bb', neverMakeSeed).seed).toBe('a+b');
    expect(resolveLink('?seed=%E5%B0%8F', neverMakeSeed).seed).toBe('小');
    expect(resolveLink('?seed=%ZZ', neverMakeSeed).seed).toBe('%ZZ');
    expect(resolveLink('?seed=%FF', neverMakeSeed).seed).toBe(REPLACEMENT);
  });

  it('参数名分大小写；同名参数取第一个；前面有没有问号都行；返回的对象键依次是 seed、tier', () => {
    const maker = countingMakeSeed('fresh1');
    expect(resolveLink('?Seed=abc&TIER=tight', maker.make)).toEqual({ seed: 'fresh1', tier: 'standard' });
    expect(maker.calls()).toBe(1);
    expect(resolveLink('?seed=first&seed=second&tier=tight&tier=weekend', neverMakeSeed)).toEqual({
      seed: 'first',
      tier: 'tight',
    });
    expect(resolveLink('seed=abc&tier=tight', neverMakeSeed)).toEqual(resolveLink('?seed=abc&tier=tight', neverMakeSeed));
    expect(Object.keys(resolveLink('?tier=tight&seed=abc', neverMakeSeed))).toEqual(['seed', 'tier']);
  });

  it('第一个 seed 是空的就当没带，不去找后面的', () => {
    const maker = countingMakeSeed('fresh2');
    expect(resolveLink('?seed=&seed=later', maker.make).seed).toBe('fresh2');
    expect(maker.calls()).toBe(1);
  });

  it('种子去掉首尾空白、截到 64 个码位', () => {
    expect(resolveLink('?seed=+abc+', neverMakeSeed).seed).toBe('abc');
    expect(resolveLink(`?seed=${'a'.repeat(70)}`, neverMakeSeed).seed).toBe('a'.repeat(64));
  });
});

const link = (seed: string, tier: Tier = 'standard'): ShiftLink => ({ seed, tier });

describe('linkHref', () => {
  it('路径不变；# 后面（含空的 #）保留', () => {
    for (const path of ['/', '/housekeeping-rush/', '/housekeeping-rush/index.html']) {
      expect(linkHref(`https://example.test${path}`, link('k7m2qx'))).toBe(`https://example.test${path}?seed=k7m2qx&tier=standard`);
      expect(linkHref(`https://example.test${path}#top`, link('k7m2qx'))).toBe(
        `https://example.test${path}?seed=k7m2qx&tier=standard#top`,
      );
      expect(linkHref(`https://example.test${path}#`, link('k7m2qx'))).toBe(`https://example.test${path}?seed=k7m2qx&tier=standard#`);
    }
  });

  it('种子在前、档在后，别的参数按原来的顺序跟在后面；重复的 seed、tier（含排在别的参数后面的）去掉', () => {
    const href = linkHref('https://example.test/?lang=zh&tier=Weekend&seed=+abc+&x=1&seed=zzz&tier=hard&y=2', link('abc', 'weekend'));
    expect(href).toBe('https://example.test/?seed=abc&tier=weekend&lang=zh&x=1&y=2');
    expect(paramsOf(href).map(([name]) => name)).toEqual(['seed', 'tier', 'lang', 'x', 'y']);
  });

  it('名字大小写不同的不是 seed、tier，原样留在后面', () => {
    expect(linkHref('https://example.test/?Seed=a&TIER=b', link('k7m2qx', 'tight'))).toBe(
      'https://example.test/?seed=k7m2qx&tier=tight&Seed=a&TIER=b',
    );
  });

  it('种子带空格、+ & = # / % 和中文：写进去再用 resolveLink 读回来相同', () => {
    for (const seed of ['a b', 'a+b', 'a&b=c', '#1/2', '100%', '小样 1', `x${ASTRAL}y`, 'a  b', '%E5%B0%8F']) {
      for (const tier of TIERS) {
        const href = linkHref('https://example.test/housekeeping-rush/', link(seed, tier));
        expect(resolveLink(new URL(href).search, neverMakeSeed), `${seed} ${tier}`).toEqual(link(seed, tier));
      }
    }
  });

  it('编码交给 URLSearchParams：空格写成加号，加号和中文转义', () => {
    expect(linkHref('https://example.test/', link('a b+小'))).toBe('https://example.test/?seed=a+b%2B%E5%B0%8F&tier=standard');
  });

  it('随机样子的种子原样出现', () => {
    expect(linkHref('https://example.test/', link('k7m2qx', 'tight'))).toBe('https://example.test/?seed=k7m2qx&tier=tight');
  });

  it('对已经规范的网址再调一次，结果逐字相同', () => {
    const canonical = 'https://example.test/housekeeping-rush/?seed=k7m2qx&tier=tight&from=singlemessage#x';
    expect(linkHref(canonical, link('k7m2qx', 'tight'))).toBe(canonical);
    const once = linkHref('https://example.test/?a=%20b&c&tier=x', link('k7m2qx'));
    expect(linkHref(once, link('k7m2qx'))).toBe(once);
  });

  it('别的参数照原来的写法留着，不解码再编码：%20 不改成加号，没有等号的不补等号，别的编码写的 %D6%D0 也不改坏', () => {
    expect(linkHref('https://example.test/?a=%20b&c', link('k7m2qx'))).toBe('https://example.test/?seed=k7m2qx&tier=standard&a=%20b&c');
    expect(linkHref('https://example.test/?from=%D6%D0&seed=abc', link('abc'))).toBe(
      'https://example.test/?seed=abc&tier=standard&from=%D6%D0',
    );
    expect(linkHref('https://example.test/?q=%e5%b0%8f&x=a+b', link('abc'))).toBe('https://example.test/?seed=abc&tier=standard&q=%e5%b0%8f&x=a+b');
  });

  it('seed、tier 按解码以后的名字认（se%65d 也是 seed，和 resolveLink 读的一样）；&& 留下的空段去掉', () => {
    expect(resolveLink('?se%65d=abc', neverMakeSeed).seed).toBe('abc');
    expect(linkHref('https://example.test/?se%65d=abc&x=1', link('abc'))).toBe('https://example.test/?seed=abc&tier=standard&x=1');
    expect(linkHref('https://example.test/?&&x=1&&tier&', link('abc'))).toBe('https://example.test/?seed=abc&tier=standard&x=1');
    expect(linkHref('https://example.test/?=b&+=c', link('abc'))).toBe('https://example.test/?seed=abc&tier=standard&=b&+=c');
  });

  it('防呆：种子不规范（首尾有空白、空串、超过 64 个码位）或者档不认识时抛错', () => {
    for (const seed of [' a', 'a ', '', 'a'.repeat(65)]) {
      expect(errorOf(() => linkHref('https://example.test/', link(seed))), JSON.stringify(seed)).toContain('种子');
    }
    expect(errorOf(() => linkHref('https://example.test/', link('abc', 'hard' as string as Tier)))).toContain('hard');
  });

  it('防呆：种子里有不成对的代理项时抛错（写进网址会变成替换字符，读回来不是同一班）', () => {
    const high = String.fromCharCode(0xd800);
    const low = String.fromCharCode(0xdc00);
    for (const seed of [`a${high}`, `${low}a`, `a${low}${high}b`]) {
      expect(normalizeSeed(seed), JSON.stringify(seed)).toBe(seed);
      expect(errorOf(() => linkHref('https://example.test/', link(seed))), JSON.stringify(seed)).toContain('代理项');
    }
    // 成对的代理项（辅助平面的字符）照常写。
    expect(resolveLink(new URL(linkHref('https://example.test/', link(`a${high}${low}`))).search, neverMakeSeed).seed).toBe(
      `a${high}${low}`,
    );
  });
});

describe('shareHref', () => {
  it('只有 seed 和 tier：没有别的参数、# 后面，也没有用户名和密码；来源和路径不变', () => {
    const base = 'https://example.test/housekeeping-rush/?seed=a&tier=tight&seed=b&from=singlemessage&fbclid=1#x';
    expect(shareHref(base, link('a', 'tight'))).toBe('https://example.test/housekeeping-rush/?seed=a&tier=tight');
    expect(shareHref('https://example.test/#', link('k7m2qx'))).toBe('https://example.test/?seed=k7m2qx&tier=standard');
    expect(shareHref('http://localhost:5173/index.html?lang=zh', link('k7m2qx', 'weekend'))).toBe(
      'http://localhost:5173/index.html?seed=k7m2qx&tier=weekend',
    );
    expect(shareHref('https://user:secret@example.test/x/?a=1#h', link('k7m2qx'))).toBe(
      'https://example.test/x/?seed=k7m2qx&tier=standard',
    );
  });

  it('按传进来的这一班写，不照抄地址栏里的种子和档', () => {
    expect(shareHref('https://example.test/?seed=other&tier=weekend', link('k7m2qx', 'tight'))).toBe(
      'https://example.test/?seed=k7m2qx&tier=tight',
    );
  });

  it('读回来相同', () => {
    for (const seed of ['a b', 'a+b&c', '小样 1', `${ASTRAL}`]) {
      const href = shareHref('https://example.test/?x=1#y', link(seed, 'weekend'));
      expect(resolveLink(new URL(href).search, neverMakeSeed)).toEqual(link(seed, 'weekend'));
      expect(paramsOf(href)).toEqual([
        ['seed', seed],
        ['tier', 'weekend'],
      ]);
    }
  });

  it('防呆同 linkHref', () => {
    expect(errorOf(() => shareHref('https://example.test/', link(' a')))).toContain('种子');
    expect(errorOf(() => shareHref('https://example.test/', link(`a${String.fromCharCode(0xd800)}`)))).toContain('代理项');
    expect(errorOf(() => shareHref('https://example.test/', link('abc', 'Tight' as string as Tier)))).toContain('Tight');
  });
});

describe('randomSeed', () => {
  it('每个整数按除以 30 的余数取字母表里的字符', () => {
    expect(randomSeed(Uint32Array.of(0, 1, 2, 3, 4, 5))).toBe('234567');
    expect(randomSeed(Uint32Array.of(29, 30, 2 ** 32 - 1, 59, 60, 31))).toBe('z2hz23');
  });

  it('0 到 29 逐个取到的 30 个字符互不相同', () => {
    const chars: string[] = [];
    for (let start = 0; start < 30; start += 6) {
      chars.push(...randomSeed(Uint32Array.from({ length: 6 }, (_, index) => start + index)));
    }
    expect(chars).toHaveLength(30);
    expect(new Set(chars).size).toBe(30);
  });

  it('整数不是 6 个时抛错', () => {
    expect(errorOf(() => randomSeed(new Uint32Array(5)))).toContain('5');
    expect(errorOf(() => randomSeed(new Uint32Array(7)))).toContain('7');
    expect(errorOf(() => randomSeed(new Uint32Array(0)))).toContain('0');
  });

  it('随机种子是规范的种子，写进网址原样出现', () => {
    const seed = randomSeed(Uint32Array.of(7, 77, 777, 7777, 77777, 777777));
    expect(normalizeSeed(seed)).toBe(seed);
    expect(linkHref('https://example.test/', link(seed))).toBe(`https://example.test/?seed=${seed}&tier=standard`);
  });
});
