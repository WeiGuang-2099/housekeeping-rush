/**
 * 批量模拟（docs/DESIGN.md 的"平衡与评测"）：每一档跑同一批固定的种子，选的每个幽灵各做一班，用 score 计分。
 * 报告的整理和格式在 report.ts，命令行在 scripts/sim.mjs（npm run sim）。
 *
 * 1. 种子。第 i 个种子（从 0 数）是 sim-i，三档用同一批：同一个种子在三档里是同一串随机数，参数不同。
 * 2. 幽灵。能跑的见 SIM_GHOSTS：新手、手写规则（src/policies/rulebook.ts，老手推演用的基础策略）、老手、以新手和手写规则为
 *    基础策略的两个千里眼老手（src/sim/clairvoyant.ts，阶段 2 的评测工具），以及全知。不选时只跑新手和全知（DEFAULT_GHOSTS），
 *    阶段 0 的关口要的就是这两个；老手和千里眼老手每一步都要推演很多次，慢得多，要量时再选。
 * 3. 每一局。generate(种子, PARAMS[档]) 得到世界，选的幽灵各用共用驱动函数 runShift 从开工做到班次结束
 *    （只看 View 的策略每一步只拿到 observe 的结果和 world.params，全知和千里眼老手拿 world 和 state，
 *    见 src/engine/drive.ts），再用 score 计分。
 * 4. 诊断用的间数：错过时限的贵宾房（晚于时限做完或者没做完）、超时的催房房间（同样）和未完成的房间。按每间罚
 *    1 分钟再用 score 算一遍，罚时的合计就是间数，口径和 score 完全相同，不在这里另写一份。另数这一班发生了几个事件
 *    （state.fired 的个数：到点没催的催房、没去的房间上的事件不算），调事件的概率时看。
 *    老手另数决定（GhostShift 的 decisions）：有两个以上候选的一步算一个决定，其中最好的候选比第二好的平均早
 *    TELLING_MINUTES 分钟以上的有几个。这就是 docs/DESIGN.md 的"决策含金量"；多半选什么都差不多的话，玩起来就没什么可想。
 *    每个幽灵还记着是不是被 17:00 强制下班（state.ended 是 'hardStop'），看班次的轻重时用。
 * 5. 今天要赶的车（ShiftResult 的 line）：完成度数的是老手赶没赶上它。它和界面上定的是同一班（src/policies/odds.ts 的 busLine，
 *    照开工的 View 定，松紧用第一张考勤卡的 BUS_PACE），不看真实的世界。定一次要推演 params.bus.scenarios 遍，每局多十几毫秒，
 *    所以跑了老手才定，默认的新手和全知用不着它。
 * 6. 这里只返回结果，不打印、不计时、不读命令行参数，那些在 scripts/sim.mjs 里。这里的代码不用 Node 的 API，
 *    在浏览器里也能跑。没有随机数，不读系统时间：同样的选项给出同样的结果。
 */

import {
  generate,
  initial,
  observe,
  PARAMS,
  runShift,
  score,
  type BusPace,
  type Ghost,
  type Minute,
  type Params,
  type Policy,
  type Score,
  type State,
  type Tier,
  type World,
} from '../engine';
import { novice } from '../policies/novice';
import { busLine, finishes } from '../policies/odds';
import { oracle } from '../policies/oracle';
import { rulebook } from '../policies/rulebook';
import { bestChoice, veteran, veteranChoices, type Choice } from '../policies/veteran';
import { clairvoyant } from './clairvoyant';

/** 模拟器能跑的幽灵，也是报告里各列的顺序（见文件开头第 2 条）。 */
export const SIM_GHOSTS = ['novice', 'rulebook', 'veteran', 'clairvoyantNovice', 'clairvoyantRulebook', 'oracle'] as const;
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
  veteran: { kind: 'view', policy: veteran },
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

/** 最好的候选比第二好的平均早这么多分钟以上，这个决定才算有含金量（docs/DESIGN.md 的"平衡与评测"）。 */
export const TELLING_MINUTES = 2;

/**
 * 定今天要赶的车用的松紧（文件开头第 5 条）：玩家的第一张考勤卡，也就是 src/ui/card.ts 的 FIRST_CARD。这里不导入界面，
 * 两边一样由 tests/sim.test.ts 查。
 */
export const BUS_PACE: BusPace = 'normal';

/** 老手一班做的决定（文件开头第 4 条）。 */
export interface Decisions {
  /** 有两个以上候选的步数。 */
  readonly total: number;
  /** 其中有含金量的步数。 */
  readonly telling: number;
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
  /** 被 17:00 强制下班：到了 17:00 还没收工，之后只能还车。 */
  readonly forced: boolean;
  /** 老手这一班的决定；别的幽灵不比较候选，为 null。 */
  readonly decisions: Decisions | null;
}

/** 一局：一个种子在一档里，选的每个幽灵各做一班。没选的幽灵没有这个键。 */
export interface ShiftResult {
  readonly seed: string;
  /** 今天要赶的那班车的钟点（文件开头第 5 条）；没跑老手就不定，为 null。 */
  readonly line: Minute | null;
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
      const result: ShiftResult = {
        seed,
        line: ghosts.includes('veteran') ? lineOf(world) : null,
        ghosts: Object.fromEntries(ghosts.map((ghost) => [ghost, runGhost(world, ghost)])),
      };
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

/** 今天要赶的那班车（文件开头第 5 条）：照开工的 View 定，和真实的世界无关。 */
function lineOf(world: World): Minute {
  return busLine(finishes(observe(world, initial(world)), world.params), world.params, BUS_PACE);
}

/** 一局里的一个幽灵：从开工做到班次结束，计分，再数出诊断用的间数（文件开头第 3、4 条）。 */
export function runGhost(world: World, ghost: SimGhost): GhostShift {
  const leads: Minute[] = [];
  const { final } = runShift(world, ghost === 'veteran' ? watchedVeteran(leads) : GHOSTS[ghost]);
  const decisions =
    ghost === 'veteran' ? { total: leads.length, telling: leads.filter((lead) => lead >= TELLING_MINUTES).length } : null;
  return {
    score: score(world, final),
    ...countRooms(world, final),
    events: final.fired.length,
    forced: final.ended === 'hardStop',
    decisions,
  };
}

/** 老手，顺带把每个决定里最好的候选比第二好的平均早几分钟记进 leads。走法和 veteran 相同，只是不用为了数决定再推演一遍。 */
function watchedVeteran(leads: Minute[]): Ghost {
  return {
    kind: 'view',
    policy: (view, params) => {
      if (view.prompts.length > 0) return veteran(view, params);
      const choices = veteranChoices(view, params);
      if (choices.length > 1) leads.push(leadOfBest(choices));
      return bestChoice(choices, params).action;
    },
  };
}

/** 平均最早的候选比第二早的早几分钟。choices 至少有两个。 */
function leadOfBest(choices: readonly Choice[]): Minute {
  const means = choices.map(({ finishes }) => finishes.reduce((sum, finish) => sum + finish, 0) / finishes.length);
  const [best = Number.NaN, second = Number.NaN] = means.sort((a, b) => a - b);
  return second - best;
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
