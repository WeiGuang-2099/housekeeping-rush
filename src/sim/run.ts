/**
 * 批量模拟（docs/DESIGN.md 的"平衡与评测"）：每一档跑同一批固定的种子，选的每个幽灵各做一班，用 score 计分。
 * 报告的整理和格式在 report.ts，命令行在 scripts/sim.mjs（npm run sim）。
 *
 * 1. 种子。第 i 个种子（从 0 数）是 sim-i，三档用同一批：同一个种子在三档里是同一串随机数，参数不同。
 * 2. 幽灵。能跑的见 SIM_GHOSTS：新手、手写规则（src/policies/rulebook.ts）、以新手和手写规则为基础策略的两个千里眼老手
 *    （src/sim/clairvoyant.ts，阶段 2 的评测工具），以及全知。不选时只跑新手和全知（DEFAULT_GHOSTS），
 *    阶段 0 的关口要的就是这两个；千里眼老手每一步都要推演十几次，慢得多，要量时再选。
 * 3. 每一局。generate(种子, PARAMS[档]) 得到世界，选的幽灵各用共用驱动函数 runShift 从开工做到班次结束
 *    （只看 View 的策略每一步只拿到 observe 的结果和 world.params，全知和千里眼老手拿 world 和 state，
 *    见 src/engine/drive.ts），再用 score 计分。
 * 4. 诊断用的间数：错过时限的贵宾房（晚于时限做完或者没做完）、超时的催房房间（同样）和未完成的房间。按每间罚
 *    1 分钟再用 score 算一遍，罚时的合计就是间数，口径和 score 完全相同，不在这里另写一份。另数这一班发生了几个事件
 *    （state.fired 的个数：到点没催的催房、没去的房间上的事件不算），调事件的概率时看。
 * 5. 这里只返回结果，不打印、不计时、不读命令行参数，那些在 scripts/sim.mjs 里。这里的代码不用 Node 的 API，
 *    在浏览器里也能跑。没有随机数，不读系统时间：同样的选项给出同样的结果。
 */

import {
  generate,
  PARAMS,
  runShift,
  score,
  type Ghost,
  type Params,
  type Policy,
  type Score,
  type State,
  type Tier,
  type World,
} from '../engine';
import { novice } from '../policies/novice';
import { oracle } from '../policies/oracle';
import { rulebook } from '../policies/rulebook';
import { clairvoyant } from './clairvoyant';

/** 模拟器能跑的幽灵，也是报告里各列的顺序（见文件开头第 2 条）。 */
export const SIM_GHOSTS = ['novice', 'rulebook', 'clairvoyantNovice', 'clairvoyantRulebook', 'oracle'] as const;
export type SimGhost = (typeof SIM_GHOSTS)[number];

/** 不选时跑的幽灵：新手和全知。 */
export const DEFAULT_GHOSTS: readonly SimGhost[] = ['novice', 'oracle'];

/** 千里眼老手和它的基础策略。报告里比两者：照策略改进的道理，千里眼老手不比它的基础策略差（src/sim/clairvoyant.ts）。 */
export const CLAIRVOYANT_BASES = {
  clairvoyantNovice: 'novice',
  clairvoyantRulebook: 'rulebook',
} as const satisfies Partial<Record<SimGhost, SimGhost>>;
export type ClairvoyantGhost = keyof typeof CLAIRVOYANT_BASES;

/** 只看 View 的幽灵，也是千里眼老手能用的基础策略。 */
const VIEW_POLICIES = { novice, rulebook } as const satisfies Partial<Record<SimGhost, Policy>>;

/**
 * 每个幽灵交给 runShift 的写法：新手和手写规则只看 View，千里眼老手和全知拿 World。千里眼老手的基础策略按
 * CLAIRVOYANT_BASES 取，只在那里写一处。
 */
const GHOSTS: Readonly<Record<SimGhost, Ghost>> = {
  novice: { kind: 'view', policy: VIEW_POLICIES.novice },
  rulebook: { kind: 'view', policy: VIEW_POLICIES.rulebook },
  clairvoyantNovice: { kind: 'oracle', policy: clairvoyant(VIEW_POLICIES[CLAIRVOYANT_BASES.clairvoyantNovice]) },
  clairvoyantRulebook: { kind: 'oracle', policy: clairvoyant(VIEW_POLICIES[CLAIRVOYANT_BASES.clairvoyantRulebook]) },
  oracle: { kind: 'oracle', policy: oracle },
};

/** 模拟器能跑的档，也是默认跑的档和报告里的顺序。 */
export const SIM_TIERS: readonly Tier[] = ['standard', 'tight', 'weekend'];

export interface SimOptions {
  /** 跑哪几档，按这个顺序，不能重复。 */
  readonly tiers: readonly Tier[];
  /** 每档跑多少个种子：sim-0 到 sim-(seeds - 1)。 */
  readonly seeds: number;
  /** 跑哪几个幽灵，不能重复；结果和报告里按 SIM_GHOSTS 的顺序。不给就是 DEFAULT_GHOSTS。 */
  readonly ghosts?: readonly SimGhost[];
  /** 每做完一局（选的幽灵各一班）调用一次，给出已做完的局数和总局数。scripts/sim.mjs 用它显示进度。 */
  readonly onProgress?: (done: number, total: number) => void;
}

/** 一个幽灵做完一班的结果。 */
export interface GhostShift {
  readonly score: Score;
  /** 错过时限的贵宾房间数：晚于时限做完，或者没做完。 */
  readonly lateVips: number;
  /** 超时的催房房间数：前台催过，晚于催房时限做完，或者没做完。 */
  readonly lateRushes: number;
  /** 未完成的房间数，score 的口径（见 src/engine/score.ts 开头第 3 条）。 */
  readonly unfinishedRooms: number;
  /** 这一班发生的事件个数（state.fired 的长度）。 */
  readonly events: number;
}

/** 一局：一个种子在一档里，选的每个幽灵各做一班。没选的幽灵没有这个键。 */
export interface ShiftResult {
  readonly seed: string;
  readonly ghosts: Readonly<Partial<Record<SimGhost, GhostShift>>>;
}

/** 一档的全部局，按种子的顺序。 */
export interface TierResult {
  readonly tier: Tier;
  /** 这一档的参数，就是 PARAMS[tier]。 */
  readonly params: Params;
  /** 这次跑了哪几个幽灵，按 SIM_GHOSTS 的顺序。每一局都有它们的结果。 */
  readonly ghosts: readonly SimGhost[];
  readonly shifts: readonly ShiftResult[];
}

/** 前 count 个种子：sim-0 到 sim-(count - 1)。 */
export function simSeeds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `sim-${index}`);
}

/**
 * 按选项跑完全部局，规则见文件开头。种子数不是正整数、没有选档、档重复或者不认识、幽灵是空的、重复或者不认识时抛错。
 */
export function runSim(options: SimOptions): TierResult[] {
  const { tiers, seeds, ghosts } = checkOptions(options);
  const total = tiers.length * seeds.length;
  let done = 0;
  return tiers.map((tier): TierResult => {
    const params = PARAMS[tier];
    const shifts = seeds.map((seed): ShiftResult => {
      const world = generate(seed, params);
      const result: ShiftResult = { seed, ghosts: Object.fromEntries(ghosts.map((ghost) => [ghost, runGhost(world, ghost)])) };
      done += 1;
      options.onProgress?.(done, total);
      return result;
    });
    return { tier, params, ghosts, shifts };
  });
}

/** 选项不合法就抛错，合法就返回要跑的档、种子和幽灵（幽灵按 SIM_GHOSTS 的顺序）。 */
function checkOptions(options: SimOptions): { tiers: readonly Tier[]; seeds: string[]; ghosts: readonly SimGhost[] } {
  const { tiers, seeds, ghosts = DEFAULT_GHOSTS } = options;
  if (!Number.isInteger(seeds) || seeds < 1) throw new Error(`sim: 种子数要是正整数，收到的是 ${String(seeds)}`);
  if (tiers.length === 0) throw new Error('sim: 至少要选一档');
  for (const tier of tiers) {
    if (!SIM_TIERS.includes(tier)) throw new Error(`sim: 没有 ${String(tier)} 这一档，可选的是 ${SIM_TIERS.join('、')}`);
  }
  if (new Set(tiers).size !== tiers.length) throw new Error(`sim: 档重复了：${tiers.join('、')}`);
  if (ghosts.length === 0) throw new Error('sim: 至少要选一个幽灵');
  const known: readonly string[] = SIM_GHOSTS;
  for (const ghost of ghosts) {
    if (!known.includes(ghost)) throw new Error(`sim: 没有 ${String(ghost)} 这个幽灵，可选的是 ${SIM_GHOSTS.join('、')}`);
  }
  if (new Set(ghosts).size !== ghosts.length) throw new Error(`sim: 幽灵重复了：${ghosts.join('、')}`);
  return { tiers, seeds: simSeeds(seeds), ghosts: SIM_GHOSTS.filter((ghost) => ghosts.includes(ghost)) };
}

/** 一局里的一个幽灵：从开工做到班次结束，计分，再数出诊断用的间数（文件开头第 3、4 条）。 */
export function runGhost(world: World, ghost: SimGhost): GhostShift {
  const { final } = runShift(world, GHOSTS[ghost]);
  return { score: score(world, final), ...countRooms(world, final), events: final.fired.length };
}

/** 每间罚 1 分钟：用它计分，每项罚时的合计就是间数。 */
const UNIT_PENALTIES: Params['penalties'] = { vipLate: 1, rushLate: 1, unfinished: 1 };

/** 错过时限的贵宾房、超时的催房房间和未完成的房间各几间，按每间罚 1 分钟用 score 再算一遍（见文件开头第 4 条）。 */
function countRooms(world: World, final: State): { lateVips: number; lateRushes: number; unfinishedRooms: number } {
  const counted = score({ ...world, params: { ...world.params, penalties: UNIT_PENALTIES } }, final);
  return {
    lateVips: counted.penalties.vipLate,
    lateRushes: counted.penalties.rushLate,
    unfinishedRooms: counted.penalties.unfinished,
  };
}
