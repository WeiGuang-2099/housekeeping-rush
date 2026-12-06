/**
 * generate 给房间挑描述（src/engine/generate.ts 开头第 5 条）的测试。目录用测试里造的，不用 src/content 的内容包：
 * 引擎只认识 DescriptionEntry 的形状，内容包和标签相符的检查在 tests/content-descriptions.test.ts。
 *
 * 相符的判定 fits 写在这里，不调用引擎里的同名逻辑，两边独立对照：退房房对 departure，续住房和请勿打扰房对 stayover
 * （请勿打扰房摘牌后按续住房处理），再比线索和脏乱档位。
 *
 * 性质测试在三档和 ODD_PARAMS 上都跑，目录是任意的：长度 0 到 40，每条随机取退房或续住的线索和一档脏乱，编号是 c 加下标。
 * 长度要把 fast-check 的 size 设成 'max' 才到得了 40（默认的 size 只生成到 10 条，远短于正式内容包的 27 条）；
 * "只看自己那一组"那条自检确认走到了长目录和"这一组至少两条、目录里还有别组条目"的房间。
 * 一组里按目录的顺序挑（不按编号排），由固定种子那一组里每组倒过来放的那条查。
 */

import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  generate,
  PARAMS,
  type DepartureClue,
  type DescriptionEntry,
  type DescriptionTags,
  type MessLevel,
  type Params,
  type RoomTruth,
  type StayClue,
  type World,
} from '../src/engine';
import { errorOf } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, RUNS, seedArb, TIERS } from './helpers/play';

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

const DEPARTURE_CLUES: readonly DepartureClue[] = ['oneNight', 'threeNightsPlus', 'partyOrFamily'];
const STAY_CLUES: readonly StayClue[] = ['business', 'tourist', 'family', 'longStay'];
const MESS_LEVELS: readonly MessLevel[] = ['tidy', 'normal', 'disaster'];

/** 标签和这间房的真相相符：房型（请勿打扰按续住）、线索、脏乱档位。 */
function fits(tags: DescriptionTags, room: RoomTruth): boolean {
  const kind = room.kind === 'departure' ? 'departure' : 'stayover';
  return tags.kind === kind && tags.clue === room.clue && tags.mess === room.mess;
}

const messArb = fc.constantFrom(...MESS_LEVELS);
const tagsArb: fc.Arbitrary<DescriptionTags> = fc.oneof(
  fc.record({ kind: fc.constant<'departure'>('departure'), clue: fc.constantFrom(...DEPARTURE_CLUES), mess: messArb }),
  fc.record({ kind: fc.constant<'stayover'>('stayover'), clue: fc.constantFrom(...STAY_CLUES), mess: messArb }),
);
/** 任意目录：长度 0 到 40，编号 c0、c1……各不相同。size 设成 'max'，不然 fast-check 只生成到 10 条（见文件开头）。 */
const catalogArb: fc.Arbitrary<DescriptionEntry[]> = fc
  .array(tagsArb, { maxLength: 40, size: 'max' })
  .map((list) => list.map((tags, index): DescriptionEntry => ({ id: `c${index}`, ...tags })));

/**
 * 每组 count 条的目录：21 个组合，编号写成"房型.线索.档位.序号"。reversed 时每组里的条目倒过来放（序号大的在前），
 * 编号和标签都不变，各组条目在目录里的位置也不变。
 */
function catalogOf(count: number, reversed = false): DescriptionEntry[] {
  const entries: DescriptionEntry[] = [];
  for (const mess of MESS_LEVELS) {
    for (let k = 1; k <= count; k++) {
      const n = reversed ? count + 1 - k : k;
      for (const clue of DEPARTURE_CLUES) entries.push({ id: `departure.${clue}.${mess}.${n}`, kind: 'departure', clue, mess });
      for (const clue of STAY_CLUES) entries.push({ id: `stayover.${clue}.${mess}.${n}`, kind: 'stayover', clue, mess });
    }
  }
  return entries;
}

describe.each(PARAM_SETS)('generate 挑描述：%s', (_name, params) => {
  it('性质：除了 descriptionId，世界和不带目录时完全相同', () => {
    fc.assert(
      fc.property(seedArb, catalogArb, (seed, catalog) => {
        const plain = generate(seed, params);
        const described = generate(seed, params, catalog);
        expect(described.seed).toBe(plain.seed);
        expect(described.params).toBe(plain.params);
        expect(described.events).toStrictEqual(plain.events);
        expect(described.rooms.map((room) => ({ ...room, descriptionId: null }))).toStrictEqual(plain.rooms);
      }),
      { numRuns: RUNS },
    );
  });

  it('性质：挑到的编号都在目录里，标签和这间房相符；为 null 当且仅当目录里没有一条和这间房相符', () => {
    fc.assert(
      fc.property(seedArb, catalogArb, (seed, catalog) => {
        const byId = new Map(catalog.map((entry) => [entry.id, entry]));
        for (const room of generate(seed, params, catalog).rooms) {
          const label = `${room.id} ${room.kind} ${room.clue} ${room.mess}`;
          expect(room.descriptionId === null, label).toBe(!catalog.some((entry) => fits(entry, room)));
          if (room.descriptionId === null) continue;
          const entry = byId.get(room.descriptionId);
          if (entry === undefined) throw new Error(`${label}：编号 ${room.descriptionId} 不在目录里`);
          expect(fits(entry, room), `${label} 挑到 ${JSON.stringify(entry)}`).toBe(true);
        }
      }),
      { numRuns: RUNS },
    );
  });

  it('性质：同一个种子、同一份目录，结果完全相同', () => {
    fc.assert(
      fc.property(seedArb, catalogArb, (seed, catalog) => {
        expect(generate(seed, params, catalog)).toStrictEqual(generate(seed, params, catalog));
      }),
      { numRuns: RUNS },
    );
  });

  it('性质：只看自己那一组：目录只留和这间房相符的条目（顺序不变），这间房挑到的编号不变', () => {
    // 自检：走到了"这一组至少两条、目录里还有别组条目"的房间，也走到了长目录，免得这条只在小目录上空过。
    let shared = 0;
    let longest = 0;
    fc.assert(
      fc.property(seedArb, catalogArb, (seed, catalog) => {
        longest = Math.max(longest, catalog.length);
        const rooms = generate(seed, params, catalog).rooms;
        for (const [index, room] of rooms.entries()) {
          const own = catalog.filter((entry) => fits(entry, room));
          if (own.length >= 2 && own.length < catalog.length) shared++;
          const alone = generate(seed, params, own).rooms[index];
          expect(alone?.descriptionId, `${room.id}`).toBe(room.descriptionId);
        }
      }),
      { numRuns: RUNS },
    );
    expect(shared).toBeGreaterThan(0);
    expect(longest).toBeGreaterThanOrEqual(30);
  });
});

describe('generate 挑描述：单元', () => {
  const params = PARAMS.standard;
  const catalog = catalogOf(2);

  it('空目录和不带目录完全相同', () => {
    for (const seed of ['empty-0', 'empty-1', 'empty-2']) {
      expect(generate(seed, params, [])).toStrictEqual(generate(seed, params));
    }
  });

  it('目录深度冻结以后照样能生成，目录的内容不变', () => {
    const frozen = deepFreeze(catalogOf(2));
    const before = JSON.stringify(frozen);
    expect(generate('frozen', params, frozen)).toStrictEqual(generate('frozen', params, catalog));
    expect(JSON.stringify(frozen)).toBe(before);
  });

  it('编号重复或者是空串时报错，报错里有"描述目录"', () => {
    const [first, second] = catalog;
    if (first === undefined || second === undefined) throw new Error('目录不够两条');
    expect(errorOf(() => generate('dup', params, [first, { ...second, id: first.id }]))).toContain('描述目录');
    expect(errorOf(() => generate('empty', params, [first, { ...second, id: '' }]))).toContain('描述目录');
    expect(errorOf(() => generate('empty', params, [{ ...first, id: '' }]))).toContain('描述目录');
  });
});

/** 频率检验的容差：4 个标准差，写法同 tests/generate.test.ts。 */
const SIGMAS = 4;

function expectRate(hits: number, total: number, p: number, label: string): void {
  expect(total, label).toBeGreaterThan(0);
  const tolerance = SIGMAS * Math.sqrt((p * (1 - p)) / total);
  expect(Math.abs(hits / total - p), `${label}：${hits}/${total}，期望 ${p}`).toBeLessThanOrEqual(tolerance);
}

describe('generate 挑描述：统计，标准档 1000 个固定种子', () => {
  // 只给"续住 商务 整洁"三条：这一组的房间约 1500 间（9 间带续住线索 × 三分之一商务 × 一半整洁 × 1000 班）。
  const trio: DescriptionEntry[] = [1, 2, 3].map((n) => ({
    id: `stayover.business.tidy.${n}`,
    kind: 'stayover',
    clue: 'business',
    mess: 'tidy',
  }));
  let worlds: World[] = [];

  // 放在 beforeAll 里生成：generate 抛错时报在这组测试上，而不是让整个文件收集失败。
  beforeAll(() => {
    worlds = Array.from({ length: 1000 }, (_, i) => generate(`describe-stats-${i}`, PARAMS.standard, trio));
  });

  it('这一组的房间挑中每一条的比例接近 1/3；别的房间都是 null', () => {
    const rooms = worlds.flatMap((world) => world.rooms);
    const group = rooms.filter((room) => room.kind !== 'departure' && room.clue === 'business' && room.mess === 'tidy');
    expect(group.length).toBeGreaterThan(1200);
    for (const { id } of trio) {
      expectRate(group.filter((room) => room.descriptionId === id).length, group.length, 1 / 3, id);
    }
    const others = rooms.filter((room) => !group.includes(room));
    expect(others.every((room) => room.descriptionId === null)).toBe(true);
  });

  it('不去重：同一班里这一组的两间房，拿到同一条的比例也接近 1/3', () => {
    // 三间房各自等概率挑，任意两对"相同"之间两两独立，所以按对数算的方差和独立的一样。
    let pairs = 0;
    let same = 0;
    for (const world of worlds) {
      const ids = world.rooms
        .filter((room) => room.kind !== 'departure' && room.clue === 'business' && room.mess === 'tidy')
        .map((room) => room.descriptionId);
      for (const [i, a] of ids.entries()) {
        for (const b of ids.slice(i + 1)) {
          pairs++;
          if (a === b) same++;
        }
      }
    }
    expect(pairs).toBeGreaterThan(500);
    expectRate(same, pairs, 1 / 3, '同一班里同一组的两间房拿到同一条');
  });
});

/**
 * 钉住：每组两条的固定目录（catalogOf(2)），在两个固定种子上每间房挑到的编号，写成"房号 编号"。
 * 防止描述的随机流的名字（room:房号:description）或挑法被无意中改掉；按目录里的顺序挑、挑之前不排序，由每组倒过来放的
 * 那条查。这两个种子生成的别的隐藏信息钉在 tests/generate.test.ts 的 PINNED_WORLDS 里。有意改了挑法以后照新的输出改，
 * 并在 docs/TASKS.md 里记下。
 */
const PINNED: Record<string, readonly [Params, readonly string[]]> = {
  // 1203 和 1208 是请勿打扰房，挑的是续住的描述；1201 和 1302 同一组，挑到了同一条（不去重）。
  'pin-standard-0': [
    PARAMS.standard,
    [
      '1201 stayover.tourist.normal.2',
      '1202 departure.oneNight.tidy.1',
      '1203 stayover.tourist.disaster.1',
      '1204 departure.oneNight.normal.2',
      '1205 stayover.longStay.tidy.1',
      '1206 departure.threeNightsPlus.normal.2',
      '1207 stayover.business.normal.1',
      '1208 stayover.business.normal.2',
      '1301 stayover.longStay.tidy.1',
      '1302 stayover.tourist.normal.2',
      '1303 stayover.family.normal.1',
      '1304 departure.oneNight.normal.1',
      '1305 stayover.family.tidy.1',
      '1306 departure.threeNightsPlus.normal.1',
      '1307 departure.partyOrFamily.disaster.2',
    ],
  ],
  // 1206 和 1302 是请勿打扰房。
  'pin-weekend-1': [
    PARAMS.weekend,
    [
      '1201 departure.threeNightsPlus.tidy.2',
      '1202 stayover.family.disaster.1',
      '1203 departure.oneNight.normal.2',
      '1204 stayover.family.disaster.2',
      '1205 departure.oneNight.normal.1',
      '1206 stayover.longStay.normal.1',
      '1207 stayover.tourist.disaster.2',
      '1208 stayover.business.tidy.1',
      '1301 departure.oneNight.tidy.2',
      '1302 stayover.business.normal.1',
      '1303 stayover.tourist.normal.2',
      '1304 stayover.tourist.tidy.2',
      '1305 departure.partyOrFamily.disaster.1',
      '1306 stayover.business.normal.2',
      '1307 departure.threeNightsPlus.tidy.2',
    ],
  ],
};

/** 按编号排序用。 */
function byId(a: DescriptionEntry, b: DescriptionEntry): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

describe('generate 挑描述：固定种子', () => {
  it.each(Object.entries(PINNED))('%s：每间房挑到的编号和钉住的相同', (seed, [params, expected]) => {
    const lines = generate(seed, params, catalogOf(2)).rooms.map((room) => `${room.id} ${room.descriptionId}`);
    expect(lines).toEqual(expected);
  });

  // 一组里条目的先后决定挑到哪一条（generate.ts 开头第 5 条）。钉住用的目录每组恰好按编号的字典序放，
  // 挑之前先按编号排序的写法在上面那条里看不出来，以后一组到了 .10（字典序排在 .2 前面）同一个种子挑到的就会悄悄变。
  it.each(Object.entries(PINNED))(
    '%s：每组里的两条倒过来放（编号不变），挑到的跟着换成组里的另一条：按目录里的顺序挑，不按编号排',
    (seed, [params, expected]) => {
      const reversed = catalogOf(2, true);
      // 自检：倒过来放的目录只是每组里的先后反了，条目还是那些。
      expect(reversed).not.toEqual(catalogOf(2));
      expect([...reversed].sort(byId)).toEqual([...catalogOf(2)].sort(byId));
      const swapped = expected.map((line) => line.replace(/\.([12])$/, (_match, n: string) => (n === '1' ? '.2' : '.1')));
      const lines = generate(seed, params, reversed).rooms.map((room) => `${room.id} ${room.descriptionId}`);
      expect(lines).toEqual(swapped);
    },
  );
});
