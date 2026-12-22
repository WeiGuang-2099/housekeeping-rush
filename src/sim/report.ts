/**
 * 把 runSim 的结果整理成评测表，输出 Markdown 文本，scripts/sim.mjs 把它打印出来。指标的出处是 docs/DESIGN.md 的
 * "平衡与评测"和 docs/TASKS.md 阶段 0 的关口。口径同样写在报告的末尾，引用数字时连同口径一起看。
 *
 * 1. 成绩是 score 的等效下班时间：还车完成的时刻加全部罚时，越早越好。单位是分钟，从 08:30 起算；钟点由 toClock 换算，
 *    四舍五入到分钟。
 * 2. 每档、每个跑了的幽灵：平均等效下班时间；赶上今天那班车的局数比例（每一局有自己的一班，见 run.ts 开头第 5 条；没跑老手就
 *    没定车，不写这一行）；等效下班时间不晚于 16:00（params.shift.targetFinish，恰好 16:00 也算）的局数比例和被 17:00 强制下班的
 *    局数比例，这两行只作记录，看班次的轻重：活多了，要赶的车跟着变晚，赶上的比例看不出来；
 *    等效下班时间的总体标准差（除以局数），也就是同一个幽灵在不同种子之间的运气幅度；
 *    调参看的诊断，都是每班平均：错过的贵宾时限、超时的催房、未完成的房间、步行分钟、发生的事件。跑了全知时，每个别的幽灵还有平均落后全知的
 *    分钟数（每一局这个幽灵减全知，取平均）；千里眼老手的这个数就是算力的价格（src/sim/clairvoyant.ts 开头第 2 条）。
 * 3. 新手落后全知：每一局新手减全知的等效下班时间，取平均。全知不如新手的局数也列出来：全知是束搜索的近似，
 *    不保证每一局都不比新手差。千里眼老手和它的基础策略都跑了时，列出千里眼老手比基础策略晚的局数：照策略改进的道理
 *    应该是 0，不是 0 说明千里眼老手或者基础策略有毛病。
 * 4. 关口（GATE，docs/TASKS.md 阶段 0，2026-11-16 定的口径）：标准、紧、周末三档各跑 1000 个种子，每一档新手平均都落后
 *    全知至少 30 分钟，这一档才算过；三档都过才算过关。报告按档判断过没过，最后给总结论（judgeGate）：三档都跑了、
 *    每档都是 1000 个种子、新手和全知都跑了时才下结论，否则写明缺什么，按这次的数说一句，只作参考。
 *    关口还要求测试全部通过，那一条不归模拟器判断，报告里提醒用 npm test 另查。
 * 5. 指标（TARGETS，docs/DESIGN.md 的"平衡与评测"）：跑了老手时，每一档写完成度（老手赶上今天那班车的比例）、基础深度（新手
 *    落后老手）、不知情的代价（老手落后全知）和决策含金量，各自的目标，达没达到。缺哪个幽灵，那一项就不写。
 * 6. 纯函数，不读系统时间：同样的结果给出同样的文本。
 */

import { toClock, type Minute, type Tier } from '../engine';
import {
  BUS_PACE,
  CLAIRVOYANT_BASES,
  SIM_GHOSTS,
  SIM_TIERS,
  TELLING_MINUTES,
  type ClairvoyantGhost,
  type GhostShift,
  type ShiftResult,
  type SimGhost,
  type TierResult,
} from './run';

/**
 * docs/TASKS.md 阶段 0 的关口（文件开头第 4 条）：这几档（标准、紧、周末三档）各跑 seeds 个种子，每一档新手平均都落后
 * 全知至少 gapMinutes 分钟，三档都过才算过关。
 */
export const GATE = { tiers: SIM_TIERS, seeds: 1000, gapMinutes: 30 } as const;

/** 四个指标的目标范围，两端都算达到（文件开头第 5 条）。比例是 0 到 1，别的是分钟。 */
export const TARGETS = {
  caught: { from: 0.7, to: 0.9 },
  depth: { from: 25, to: Number.POSITIVE_INFINITY },
  notKnowing: { from: 8, to: 20 },
  telling: { from: 1 / 3, to: 1 },
} as const;

const TIER_NAMES: Readonly<Record<Tier, string>> = { standard: '标准档', tight: '紧档', weekend: '周末档' };

/** 报告里各个幽灵的名字。 */
export const GHOST_NAMES: Readonly<Record<SimGhost, string>> = {
  novice: '新手',
  rulebook: '手写规则',
  veteran: '老手',
  clairvoyantNovice: '千里眼（新手）',
  clairvoyantRulebook: '千里眼（手写规则）',
  oracle: '全知',
};

const CLAIRVOYANT_GHOSTS = Object.keys(CLAIRVOYANT_BASES) as ClairvoyantGhost[];

/** 一个幽灵在一档里的统计（文件开头第 2 条）。分钟都从 08:30 起算。 */
export interface GhostStats {
  /** 平均等效下班时间。 */
  readonly meanFinish: Minute;
  /** 等效下班时间的总体标准差，分钟。 */
  readonly sdFinish: number;
  /** 等效下班时间不晚于今天那班车的局数比例，0 到 1；没跑老手、没定车时为 null。 */
  readonly caughtShare: number | null;
  /** 等效下班时间不晚于 16:00（params.shift.targetFinish）的局数比例，0 到 1。 */
  readonly onTargetShare: number;
  /** 被 17:00 强制下班的局数比例，0 到 1。 */
  readonly forcedShare: number;
  /** 每班平均错过的贵宾时限个数。 */
  readonly lateVips: number;
  /** 每班平均超时的催房房间数。 */
  readonly lateRushes: number;
  /** 每班平均未完成的房间数。 */
  readonly unfinishedRooms: number;
  /** 每班平均步行分钟。 */
  readonly walkedMinutes: number;
  /** 每班平均发生的事件个数。 */
  readonly events: number;
}

/** 一档的统计。 */
export interface TierSummary {
  readonly tier: Tier;
  /** 局数。 */
  readonly shifts: number;
  /** 16:00，params.shift.targetFinish。 */
  readonly targetFinish: Minute;
  /** 17:00，params.shift.hardStop。 */
  readonly hardStop: Minute;
  /** 这次跑了哪几个幽灵，按 SIM_GHOSTS 的顺序。 */
  readonly ran: readonly SimGhost[];
  /** 跑了的幽灵各自的统计。 */
  readonly ghosts: Readonly<Partial<Record<SimGhost, GhostStats>>>;
  /** 跑了全知时，别的每个跑了的幽灵平均落后全知的分钟数：每一局这个幽灵减全知，取平均。全知自己不列。 */
  readonly behindOracle: Readonly<Partial<Record<SimGhost, number>>>;
  /** 新手落后全知的平均分钟数，也就是 behindOracle.novice；没跑新手或全知时为 null。 */
  readonly gap: number | null;
  /** gap 不少于 GATE.gapMinutes。gap 为 null 时为 false。 */
  readonly passesGate: boolean;
  /** 全知的等效下班时间比新手晚的局数；没跑新手或全知时为 null。 */
  readonly oracleWorse: number | null;
  /** 千里眼老手和它的基础策略都跑了时，千里眼老手的等效下班时间比基础策略晚的局数。 */
  readonly clairvoyantWorse: Readonly<Partial<Record<ClairvoyantGhost, number>>>;
  /** 新手落后老手的平均分钟数；没跑新手或老手时为 null。 */
  readonly depth: number | null;
  /** 全部局里老手的决定，有含金量的占几成，0 到 1；没跑老手，或者一个决定都没有时为 null。 */
  readonly tellingShare: number | null;
}

/** 每档的统计，按 results 的顺序。有一档一局都没有，或者有一局缺了跑了的幽灵的结果时抛错。 */
export function summarize(results: readonly TierResult[]): TierSummary[] {
  return results.map((result): TierSummary => {
    const { shifts, tier, ghosts: ran } = result;
    if (shifts.length === 0) throw new Error(`report: ${tier} 一局都没有`);
    const { targetFinish, hardStop } = result.params.shift;
    const finishesOf = (ghost: SimGhost): number[] => shifts.map((shift) => ghostOf(shift, ghost).score.equivalentFinish);
    const ghosts: Partial<Record<SimGhost, GhostStats>> = {};
    for (const ghost of ran) {
      ghosts[ghost] = statsOf(
        shifts.map((shift) => ghostOf(shift, ghost)),
        shifts.map((shift) => shift.line),
        targetFinish,
      );
    }
    const behindOracle: Partial<Record<SimGhost, number>> = {};
    let oracleWorse: number | null = null;
    if (ran.includes('oracle')) {
      const oracleFinishes = finishesOf('oracle');
      for (const ghost of ran) {
        if (ghost === 'oracle') continue;
        const gaps = finishesOf(ghost).map((finish, index) => finish - at(oracleFinishes, index));
        behindOracle[ghost] = mean(gaps);
        if (ghost === 'novice') oracleWorse = gaps.filter((value) => value < 0).length;
      }
    }
    const clairvoyantWorse: Partial<Record<ClairvoyantGhost, number>> = {};
    for (const ghost of CLAIRVOYANT_GHOSTS) {
      const base = CLAIRVOYANT_BASES[ghost];
      if (!ran.includes(ghost) || !ran.includes(base)) continue;
      const baseFinishes = finishesOf(base);
      clairvoyantWorse[ghost] = finishesOf(ghost).filter((finish, index) => finish > at(baseFinishes, index)).length;
    }
    const gap = behindOracle.novice ?? null;
    let depth: number | null = null;
    if (ran.includes('novice') && ran.includes('veteran')) {
      const veteranFinishes = finishesOf('veteran');
      depth = mean(finishesOf('novice').map((finish, index) => finish - at(veteranFinishes, index)));
    }
    const decisions = ran.includes('veteran') ? shifts.flatMap((shift) => ghostOf(shift, 'veteran').decisions ?? []) : [];
    const total = decisions.reduce((sum, { total }) => sum + total, 0);
    const telling = decisions.reduce((sum, { telling }) => sum + telling, 0);
    return {
      tier,
      shifts: shifts.length,
      targetFinish,
      hardStop,
      ran,
      ghosts,
      behindOracle,
      gap,
      passesGate: gap !== null && gap >= GATE.gapMinutes,
      oracleWorse,
      clairvoyantWorse,
      depth,
      tellingShare: total === 0 ? null : telling / total,
    };
  });
}

/** 一局里一个幽灵的结果；这一局没有它就抛错。 */
function ghostOf(shift: ShiftResult, ghost: SimGhost): GhostShift {
  const result = shift.ghosts[ghost];
  if (result === undefined) throw new Error(`report: ${shift.seed} 没有 ${ghost} 的结果`);
  return result;
}

/** 评测表的 Markdown 文本，以换行结尾。内容见文件开头。 */
export function formatReport(results: readonly TierResult[]): string {
  const summaries = summarize(results);
  const first = results[0]?.shifts;
  const firstSeed = first?.[0]?.seed;
  const lastSeed = first?.at(-1)?.seed;
  if (first === undefined || firstSeed === undefined || lastSeed === undefined) throw new Error('report: 没有结果');
  const seedCounts = new Set(summaries.map((summary) => summary.shifts));
  const ran = SIM_GHOSTS.filter((ghost) => summaries.some((summary) => summary.ran.includes(ghost)));
  const lines: string[] = [
    '# 批量模拟',
    '',
    `每档 ${[...seedCounts].join('、')} 个种子（${firstSeed} 到 ${lastSeed}，各档用同一批），` +
      `${ran.map((ghost) => GHOST_NAMES[ghost]).join('、')}各做一班。成绩是等效下班时间（含罚时），越早越好。`,
  ];
  for (const summary of summaries) lines.push('', ...tierSection(summary));
  lines.push('', ...gateSection(summaries), '', ...definitions(results, summaries));
  return `${lines.join('\n')}\n`;
}

/** 一档的表格和表格下面的几行。 */
function tierSection(summary: TierSummary): string[] {
  const { ran } = summary;
  const row = (label: string, cell: (ghost: SimGhost) => string): string =>
    `| ${label} | ${ran.map((ghost) => cell(ghost)).join(' | ')} |`;
  const stat = (cell: (stats: GhostStats) => string) => (ghost: SimGhost): string => {
    const stats = summary.ghosts[ghost];
    if (stats === undefined) throw new Error(`report: ${summary.tier} 没有 ${ghost} 的统计`);
    return cell(stats);
  };
  const percent = (value: number): string => `${fixed(value * 100, 1)}%`;
  const lines = [
    `## ${TIER_NAMES[summary.tier]}（${summary.shifts} 局）`,
    '',
    `| 指标 | ${ran.map((ghost) => GHOST_NAMES[ghost]).join(' | ')} |`,
    `| --- | ${ran.map(() => '---').join(' | ')} |`,
    row('平均等效下班时间', stat((stats) => `${toClock(stats.meanFinish)}（${fixed(stats.meanFinish, 1)} 分钟）`)),
    ...(hasLine(summary) ? [row('赶上今天那班车的比例', stat(({ caughtShare }) => (caughtShare === null ? '-' : percent(caughtShare))))] : []),
    row(`不晚于 ${toClock(summary.targetFinish)} 的比例`, stat((stats) => percent(stats.onTargetShare))),
    row(`被 ${toClock(summary.hardStop)} 强制下班的比例`, stat((stats) => percent(stats.forcedShare))),
    row('标准差（运气幅度）', stat((stats) => `${fixed(stats.sdFinish, 1)} 分钟`)),
    row('每班错过的贵宾时限', stat((stats) => `${fixed(stats.lateVips, 2)} 个`)),
    row('每班超时的催房', stat((stats) => `${fixed(stats.lateRushes, 2)} 间`)),
    row('每班未完成的房间', stat((stats) => `${fixed(stats.unfinishedRooms, 2)} 间`)),
    row('每班步行', stat((stats) => `${fixed(stats.walkedMinutes, 1)} 分钟`)),
    row('每班发生的事件', stat((stats) => `${fixed(stats.events, 2)} 个`)),
  ];
  if (ran.includes('oracle') && ran.length > 1) {
    lines.push(
      row('平均落后全知', (ghost) => {
        const behind = summary.behindOracle[ghost];
        return behind === undefined ? '-' : `${fixed(behind, 1)} 分钟`;
      }),
    );
  }
  lines.push('');
  if (summary.gap === null || summary.oracleWorse === null) {
    lines.push('没跑新手或全知，这一档不判关口。');
  } else {
    lines.push(
      `新手平均落后全知 ${fixed(summary.gap, 1)} 分钟，关口 ${GATE.gapMinutes} 分钟：${verdict(summary)}。` +
        `全知不如新手的局数：${summary.oracleWorse}。`,
    );
  }
  const worse = CLAIRVOYANT_GHOSTS.flatMap((ghost) => {
    const count = summary.clairvoyantWorse[ghost];
    return count === undefined ? [] : [`${GHOST_NAMES[ghost]}${count} 局`];
  });
  if (worse.length > 0) lines.push('', `千里眼老手不如自己的基础策略的局数：${worse.join('，')}。`);
  const targets = targetLines(summary);
  if (targets.length > 0) lines.push('', ...targets);
  return lines;
}

/** 四个指标各一行（文件开头第 5 条）；缺了要用的幽灵的那几个不写。 */
function targetLines(summary: TierSummary): string[] {
  const minutes = (value: number): string => `${fixed(value, 1)} 分钟`;
  const percent = (value: number): string => `${fixed(value * 100, 1)}%`;
  const line = (
    name: string,
    value: number | null | undefined,
    { from, to }: { readonly from: number; readonly to: number },
    show: (value: number) => string,
  ): string[] => {
    if (value === null || value === undefined) return [];
    const goal =
      to === Number.POSITIVE_INFINITY || to === 1 ? `至少 ${show(from)}` : ` ${show(from).replace(' 分钟', '')} 到 ${show(to)}`;
    return [`- ${name}：${show(value)}，目标${goal}，${value >= from && value <= to ? '达到' : '没达到'}。`];
  };
  return [
    ...line('完成度', summary.ghosts.veteran?.caughtShare, TARGETS.caught, percent),
    ...line('基础深度', summary.depth, TARGETS.depth, minutes),
    ...line('不知情的代价', summary.behindOracle.veteran, TARGETS.notKnowing, minutes),
    ...line('决策含金量', summary.tellingShare, TARGETS.telling, percent),
  ];
}

/** 关口的总结论（文件开头第 4 条）。 */
export interface GateVerdict {
  /** 能下结论：GATE.tiers 的每一档都跑了，每档都是 GATE.seeds 个种子，并且新手和全知都跑了。 */
  readonly complete: boolean;
  /** 过关：能下结论，并且每一档都过。 */
  readonly passed: boolean;
  /** 判了但没过的档，按跑的顺序。 */
  readonly failedTiers: readonly Tier[];
  /** 关口要、这次却没跑的档，按 GATE.tiers 的顺序。 */
  readonly missingTiers: readonly Tier[];
  /** 跑了、却没跑新手或全知、判不了的档，按跑的顺序。 */
  readonly unjudgedTiers: readonly Tier[];
}

/** 关口的总结论：三档都跑了、每档都是 GATE.seeds 个种子、新手和全知都跑了才下结论，三档都过才算过关。 */
export function judgeGate(summaries: readonly TierSummary[]): GateVerdict {
  const ran = new Set(summaries.map((summary) => summary.tier));
  const missingTiers = GATE.tiers.filter((tier) => !ran.has(tier));
  const unjudgedTiers = summaries.filter((summary) => summary.gap === null).map((summary) => summary.tier);
  const failedTiers = summaries
    .filter((summary) => summary.gap !== null && !summary.passesGate)
    .map((summary) => summary.tier);
  const complete =
    missingTiers.length === 0 &&
    unjudgedTiers.length === 0 &&
    summaries.every((summary) => summary.shifts === GATE.seeds);
  return { complete, passed: complete && failedTiers.length === 0, failedTiers, missingTiers, unjudgedTiers };
}

/** 关口一节：口径、每档过没过、总结论。 */
function gateSection(summaries: readonly TierSummary[]): string[] {
  const perTier = summaries.map((summary) =>
    summary.gap === null
      ? `${TIER_NAMES[summary.tier]}没判`
      : `${TIER_NAMES[summary.tier]} ${fixed(summary.gap, 1)} 分钟，${verdict(summary)}`,
  );
  return [
    '## 关口',
    '',
    `口径（docs/TASKS.md 阶段 0）：${tierNames(GATE.tiers)}各跑 ${GATE.seeds} 个种子，每一档新手平均都落后全知至少 ` +
      `${GATE.gapMinutes} 分钟，这一档才算过；三档都过才算过关。关口还要求测试全部通过，那一条用 npm test 另查。`,
    '',
    `各档：${perTier.join('；')}。`,
    '',
    conclusion(judgeGate(summaries), summaries),
  ];
}

/** 总结论那一句。下不了结论时写明缺什么，再按这次的数说一句，只作参考。 */
function conclusion(gate: GateVerdict, summaries: readonly TierSummary[]): string {
  if (gate.complete) {
    return gate.passed ? '结论：过关，三档都过了。' : `结论：没过关，没过的档：${tierNames(gate.failedTiers)}。`;
  }
  const lacking: string[] = [];
  if (gate.missingTiers.length > 0) lacking.push(`没跑${tierNames(gate.missingTiers)}`);
  const counts = [...new Set(summaries.map((summary) => summary.shifts))];
  if (counts.some((count) => count !== GATE.seeds)) lacking.push(`每档跑了 ${counts.join('、')} 个种子`);
  if (gate.unjudgedTiers.length > 0) lacking.push('没跑新手或全知');
  if (gate.unjudgedTiers.length === summaries.length) {
    return `结论：这次不下结论。关口要三档各跑 ${GATE.seeds} 个种子、比新手和全知，这次${lacking.join('，')}。`;
  }
  const soFar = gate.failedTiers.length === 0 ? '判了的档都过了' : `没过的档：${tierNames(gate.failedTiers)}`;
  return `结论：这次不下结论。关口要三档各跑 ${GATE.seeds} 个种子，这次${lacking.join('，')}。按这次的数，${soFar}，只作参考。`;
}

function tierNames(tiers: readonly Tier[]): string {
  return tiers.map((tier) => TIER_NAMES[tier]).join('、');
}

/** 口径一节（文件开头第 1 到 3 条）。 */
function definitions(results: readonly TierResult[], summaries: readonly TierSummary[]): string[] {
  const each = (show: (result: TierResult) => string): string => [...new Set(results.map(show))].join('、');
  const targets = each(({ params }) => toClock(params.shift.targetFinish));
  const stops = each(({ params }) => toClock(params.shift.hardStop));
  const ran = new Set(summaries.flatMap((summary) => summary.ran));
  // 只写印出来了的那几行：新手落后全知那一句要新手和全知都跑了，平均落后全知那一行要跑了全知和别的幽灵（tierSection）。
  const judged = summaries.some((summary) => summary.gap !== null);
  const behindRow = summaries.some((summary) => summary.ran.includes('oracle') && summary.ran.length > 1);
  const compared = summaries.some((summary) => Object.keys(summary.clairvoyantWorse).length > 0);
  const lines = [
    '## 口径',
    '',
    '- 成绩是 score 的等效下班时间：还车完成的时刻加全部罚时。分钟从 08:30 起算，钟点四舍五入到分钟。平均是这一档全部局的算术平均。',
  ];
  if (summaries.some(hasLine)) {
    const shares = each(({ params }) => `${fixed(params.bus.share[BUS_PACE] * 100, 0)}%`);
    lines.push(
      '- 赶上今天那班车的比例：等效下班时间不晚于这一班要赶的车的局数占这一档局数的比例，恰好那个钟点也算。车每局各定各的，' +
        `和游戏里定的是同一班：开工时照任务单抽一批可能的世界，照手写规则各做到下班，至少 ${shares} 赶得上的最早一班` +
        '（src/policies/odds.ts，松紧用第一张考勤卡的）。幽灵都按规矩做事，不会因为违规不算。',
    );
  }
  lines.push(
    `- 不晚于 ${targets} 的比例：等效下班时间不晚于 ${targets}（params.shift.targetFinish）的局数占这一档局数的比例，恰好 ${targets} 也算。` +
      `被 ${stops} 强制下班的比例：到了 ${stops} 还没收工、之后只能还车的局数占这一档局数的比例。这两行没有目标，只记下班次的轻重。`,
    '- 标准差是等效下班时间的总体标准差（除以局数），说明同一个幽灵在不同种子之间成绩差多少，也就是运气幅度。',
  );
  if (judged) {
    lines.push('- 新手落后全知：每一局新手减全知的等效下班时间，取平均。平均落后全知那一行对每个幽灵也这样算。');
  } else if (behindRow) {
    lines.push('- 平均落后全知：每一局这个幽灵减全知的等效下班时间，取平均。');
  }
  lines.push(
    '- 错过的贵宾时限是晚于时限做完或者没做完的贵宾房间数；超时的催房同样数前台催过的房间；未完成的房间按 score 的口径，' +
      '被 17:00 截断的算，收工时已经摘牌却没做的请勿打扰房也算（不管知不知道摘牌）；步行是全班走路的分钟数；' +
      '发生的事件是这一班真的发生了的事件个数（到点时已经做完、没有催的催房不算）。五项都是每班平均。',
  );
  if (judged) {
    lines.push(
      '- 全知不如新手的局数：全知的等效下班时间比新手晚的局数。全知是束搜索的近似（src/policies/oracle.ts），不保证每一局都不比新手差。',
    );
  }
  if (ran.has('rulebook')) {
    lines.push('- 手写规则：老手推演用的基础策略，只看 View（src/policies/rulebook.ts）。');
  }
  if (ran.has('veteran')) {
    lines.push(
      '- 老手：只看 View，每一步抽一批和已知信息对得上的世界，把每个合法动作各推演到下班（src/policies/veteran.ts）。' +
        `完成度是老手赶上今天那班车的比例；基础深度是每一局新手减老手，取平均；不知情的代价是每一局老手减全知，取平均；` +
        `决策含金量是有两个以上候选的决定里，最好的候选比第二好的平均早 ${TELLING_MINUTES} 分钟以上的占几成。目标见 docs/DESIGN.md 的"平衡与评测"。`,
    );
  }
  if (CLAIRVOYANT_GHOSTS.some((ghost) => ran.has(ghost))) {
    lines.push(
      '- 千里眼老手（src/sim/clairvoyant.ts，括号里是它的基础策略）：每一步把基础策略自己的动作和全部合法动作各推演到下班，' +
        '推演看的是真实世界，挑等效下班时间最早的。它知道真相，只用于评测；它落后全知的分钟数约等于算力的价格。' +
        (compared ? '千里眼老手不如自己的基础策略的局数照道理应该是 0。' : ''),
    );
  }
  return lines;
}

function verdict(summary: TierSummary): string {
  return summary.passesGate ? '过' : '没过';
}

/** 这一档定了要赶的车，有"赶上今天那班车的比例"。 */
function hasLine(summary: TierSummary): boolean {
  return Object.values(summary.ghosts).some((stats) => stats.caughtShare !== null);
}

/** 一个幽灵在一档里的统计（文件开头第 2 条）。runs 不能是空的，lines 是同样那些局各自要赶的车，有一局没定就都不算。 */
function statsOf(runs: readonly GhostShift[], lines: readonly (Minute | null)[], targetFinish: Minute): GhostStats {
  const finishes = runs.map((run) => run.score.equivalentFinish);
  const meanFinish = mean(finishes);
  const caught = finishes.map((finish, index) => {
    const line = lines[index] ?? null;
    return line === null ? null : finish <= line;
  });
  return {
    meanFinish,
    sdFinish: Math.sqrt(mean(finishes.map((value) => (value - meanFinish) ** 2))),
    caughtShare: caught.includes(null) ? null : caught.filter((value) => value === true).length / finishes.length,
    onTargetShare: finishes.filter((value) => value <= targetFinish).length / finishes.length,
    forcedShare: runs.filter((run) => run.forced).length / runs.length,
    lateVips: mean(runs.map((run) => run.lateVips)),
    lateRushes: mean(runs.map((run) => run.lateRushes)),
    unfinishedRooms: mean(runs.map((run) => run.unfinishedRooms)),
    walkedMinutes: mean(runs.map((run) => run.score.walkedMinutes)),
    events: mean(runs.map((run) => run.events)),
  };
}

/** list[index]，越界就抛错。 */
function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) throw new Error(`report: 下标 ${index} 越界`);
  return value;
}

/** 算术平均。values 不能是空的。 */
function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 保留 digits 位小数；四舍五入以后是零的负数（例如 -0.04 保留一位）写成不带负号的零。 */
function fixed(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
}
