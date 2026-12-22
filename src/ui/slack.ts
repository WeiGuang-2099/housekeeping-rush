/**
 * 余量（docs/DESIGN.md 的"成败：每班赶一班车"）：要赶的那班车的钟点，减去"从现在起一点不耽误的话，最早几点还完车"，就是还经得起
 * 耽误几分钟。这里算"最早"。主界面那一条的大字写它（BusBar.tsx），时间轴上画它到那班车之间的一段。
 *
 * 1. 只读 View 和 params，整数的加减法，不抽样，玩家照着任务单自己也加得出来。纯函数。
 * 2. "最早"是现在的钟点加这几项（SlackParts）：
 *    - clean，剩下的打扫：开过门的照真的分钟数减去做过的；没开过的照客人类型的平均，取整到分钟。还不知道摘牌的请勿打扰房，照
 *      它以后还会摘牌的概率折算（liftOdds），今天不会摘牌了的是 0；
 *    - walk，走路：从现在的地方起，每层走到最远的一间还能做的房间，再回服务间，几层先后怎么排最近就怎么排；
 *    - rest，还没休的休息；restock，车里的布草不够还没动手的那几间用，要补几次货；back，还车；
 *    - wait，已经知道躲不掉的等：客人说了几点以后再来的、写着延迟退房的，进门以前做别的也填不满的那几分钟；有能做的房间到
 *      17:00 做不完时，还要等到 17:00，在那以前不许收工（rules.ts 的 finish）；
 *    - fine，已经躲不掉的罚时：超了时限的，现在直奔过去、开出整洁也赶不上时限的；到 17:00 做不完的几间，照没做完的罚
 *      （哪几间做得完见 doable）。
 * 3. 不算的：还不知道会不会碰上的等人、敲门被拒，打电话，意外，专程回去补货、休息多走的路。所以它是"最早"，这些花掉的时间都从
 *    余量里扣：碰上了、绕了路，余量就少几分钟，开出来比平均干净，就多几分钟。上午的余量因此看着宽，旁边写着把握（bus.ts）。
 * 4. 能做的都做完了，"最早"就是现在走回去还车的等效下班时间（还不知道摘没摘牌的请勿打扰房照折算的算）：余量最后就是成绩离
 *    那班车的分钟数（tests/ui-slack.property.test.ts）。
 */

import {
  cleanMinutes,
  MESS_LEVELS,
  messDistribution,
  recall,
  walkMinutes,
  type Minute,
  type Params,
  type Place,
  type RoomView,
  type View,
} from '../engine';

/** "最早"里现在的钟点以外的几项，分钟数，含义见文件开头第 2 条。 */
export interface SlackParts {
  readonly clean: Minute;
  readonly walk: Minute;
  readonly rest: Minute;
  readonly restock: Minute;
  readonly back: Minute;
  readonly wait: Minute;
  readonly fine: Minute;
}

/** 一点不耽误的话最早几点还完车，罚时算在里面；at 是现在的钟点加 parts 各项。 */
export interface Earliest {
  readonly at: Minute;
  readonly parts: SlackParts;
}

/** 一间还没做完的房间：还要打扫几分钟，几点以后才进得去（不知道的为 null），没做完要罚几分钟，开没开工。 */
interface Job {
  readonly room: RoomView;
  readonly left: Minute;
  readonly from: Minute | null;
  readonly unfinished: Minute;
  /** 还不知道摘牌：不为它走路，不为它备布草。 */
  readonly hung: boolean;
}

/** 一步以后余量多了（正数）、少了（负数）几分钟；before 是这一步以前的 View，没有就是 0。 */
export function slackChange(before: View | null, view: View, params: Params): Minute {
  return before === null ? 0 : earliestFinish(before, params).at - earliestFinish(view, params).at;
}

/** 从现在起一点不耽误，最早几点还完车（文件开头第 2 条）。 */
export function earliestFinish(view: View, params: Params): Earliest {
  const { hardStop, returnCartMinutes: back } = params.shift;
  const rest = restOf(view, params);
  const all = jobsOf(view, params);
  const jobs = doable(view, all, params);
  const given = all.filter((job) => !jobs.includes(job));
  const { clean, walk, restock } = workOf(view, jobs, params);
  const busy = view.minute + clean + walk + rest + restock + back;
  // 几点以前到不了服务间、还不了车：等客人的那几间，和做不完的那几间（文件开头第 2 条的 wait）。
  const until = Math.max(waitsUntil(view, jobs, params).home, given.some((job) => !job.hung) ? hardStop : 0);
  const wait = Math.max(0, until + back - busy);
  const fine = deadlineFines(view, params) + given.reduce((sum, job) => sum + job.unfinished, 0);
  return { at: busy + wait + fine, parts: { clean, walk, rest, restock, back, wait, fine } };
}

function restOf(view: View, params: Params): Minute {
  return view.breakTaken ? 0 : params.shift.breakMinutes;
}

/**
 * 到 17:00 做得完的几间。都做得完就是全部。做不完时一间一间往里放，放不下了为止：每次在还放得下的里面挑没做完罚得最多的，一样
 * 多时挑多花时间最少的（打扫加走路、补货）。能做的每间罚的一样多，所以做完的间数尽量多；还不知道摘牌的折算以后罚得少，排在后面，
 * 不会把能做的挤掉。不是把放弃哪几间全试一遍（剩得多时太慢），偶尔会少放一间，只会算晚，不会算早。
 */
function doable(view: View, jobs: readonly Job[], params: Params): readonly Job[] {
  const { hardStop } = params.shift;
  const lastDone = (some: readonly Job[]): Minute => {
    const { clean, out, restock } = workOf(view, some, params);
    return view.minute + clean + out + restock + restOf(view, params);
  };
  const fits = (some: readonly Job[]): boolean => lastDone(some) <= hardStop && waitsUntil(view, some, params).done <= hardStop;
  if (fits(jobs)) return jobs;
  let kept: readonly Job[] = [];
  let options = jobs.filter((job) => fits([job]));
  while (options.length > 0) {
    const most = Math.max(...options.map((job) => job.unfinished));
    const next = options
      .filter((job) => job.unfinished === most)
      .reduce((best, job) => (lastDone([...kept, job]) < lastDone([...kept, best]) ? job : best));
    kept = [...kept, next];
    options = options.filter((job) => job !== next && fits([...kept, job]));
  }
  return kept;
}

function jobsOf(view: View, params: Params): Job[] {
  const confirmed = new Map(recall(view, params).stillHung.map(({ room, confirmedAt }) => [room, confirmedAt]));
  const { unfinished } = params.penalties;
  return view.rooms.flatMap((room): Job[] => {
    if (room.doneAt !== null) return [];
    const left = expectedMinutes(room, params) - room.workDone;
    const confirmedAt = confirmed.get(room.id);
    if (confirmedAt !== undefined) {
      const odds = liftOdds(confirmedAt, params);
      return [{ room, left: Math.round(odds * left), from: null, unfinished: Math.round(odds * unfinished), hung: true }];
    }
    const late = room.lateCheckout && !room.flaggedDeparted ? params.checkout.lateCheckout.at : null;
    return [{ room, left, from: room.knownAvailableFrom ?? late, unfinished, hung: false }];
  });
}

/** 一间房要打扫几分钟：开过门的照真的，没开过的照客人类型的平均，取整到分钟。 */
export function expectedMinutes(room: Pick<RoomView, 'kind' | 'clue' | 'mess'>, params: Params): Minute {
  if (room.mess !== null) return cleanMinutes(room.kind, room.mess, params);
  const chances = messDistribution(room.clue, params);
  return Math.round(MESS_LEVELS.reduce((sum, mess) => sum + chances[mess] * cleanMinutes(room.kind, mess, params), 0));
}

/**
 * 还不知道摘牌的请勿打扰房，以后还会摘牌（或者已经摘了、还没人看到）的概率。摘牌的那一分钟在 [liftFrom, liftTo) 里等概率
 * （generate.ts），最近一次确认仍挂牌是 confirmedAt：那一刻和更早的分钟都排除了。没确认过就是任务单上说的那个概率。
 */
export function liftOdds(confirmedAt: Minute | null, params: Params): number {
  const { liftChance, liftFrom, liftTo } = params.dnd;
  const passed = confirmedAt === null ? 0 : Math.min(1, Math.max(0, (confirmedAt + 1 - liftFrom) / (liftTo - liftFrom)));
  const later = liftChance * (1 - passed);
  return later === 0 ? 0 : later / (1 - liftChance * passed);
}

/** 做完这几间要的打扫、走路和补货；walk 走完回到服务间，out 只走到最后一间。 */
function workOf(view: View, jobs: readonly Job[], params: Params) {
  const known = jobs.filter((job) => !job.hung);
  const linen = known.reduce((sum, { room }) => sum + (room.workDone > 0 ? 0 : linenOf(room, params)), 0);
  const { capacity, restockMinutes } = params.cart;
  return {
    clean: jobs.reduce((sum, job) => sum + job.left, 0),
    ...tour(view.place, known.map(({ room }) => room.place), params),
    restock: Math.max(0, Math.ceil((linen - view.cart) / capacity)) * restockMinutes,
  };
}

function linenOf(room: RoomView, params: Params): number {
  return params.rooms[room.kind === 'departure' ? 'departure' : 'stayover'].linen;
}

/**
 * 从 from 出发把这几处都走到，最少走几分钟：walk 走完再回服务间，out 走到最后一处为止。两样各取各的最短，楼层的先后可以不同。
 * 一层是一条走廊，一头是电梯厅：之后还要去别处的，走到最里面那一处再回头，别的都顺路；最后一层不用回头，先去近的一头。
 */
function tour(from: Place, places: readonly Place[], params: Params): { walk: Minute; out: Minute } {
  if (places.length === 0) return { walk: walkMinutes(from, params.layout.servicePoint, params), out: 0 };
  let best = { walk: Infinity, out: Infinity };
  for (const floor of new Set(places.map((place) => place.floor))) {
    const doors = places.filter((place) => place.floor === floor).map((place) => place.door);
    const near: Place = { floor, door: Math.min(...doors) };
    const far: Place = { floor, door: Math.max(...doors) };
    const others = places.filter((place) => place.floor !== floor);
    // 已经在这一层、比最里面那一处还靠里：往回走的时候都顺路。
    const turn = from.floor === floor && from.door >= far.door ? from : far;
    const inward = walkMinutes(from, turn, params);
    const onward = tour(turn, others, params);
    const across = Math.min(walkMinutes(from, near, params), walkMinutes(from, far, params)) + walkMinutes(near, far, params);
    best = {
      walk: Math.min(best.walk, inward + onward.walk),
      out: Math.min(best.out, others.length > 0 ? inward + onward.out : across),
    };
  }
  return best;
}

/**
 * 已经知道几点以后才进得去的房间，最早几点能都做完（done）、几点能走回服务间（home，文件开头第 2 条的 wait）；没有这样的房间
 * 就是现在。
 */
function waitsUntil(view: View, jobs: readonly Job[], params: Params): { done: Minute; home: Minute } {
  let until = { done: view.minute, home: view.minute };
  for (const { from } of jobs) {
    if (from === null) continue;
    // 这一刻和更晚才进得去的几间，都得从这一刻起一间一间做；最后从离服务间最近的那一间走回去。
    const later = jobs.filter((job) => job.from !== null && job.from >= from);
    const done = from + later.reduce((sum, job) => sum + job.left, 0);
    const home = Math.min(...later.map(({ room }) => walkMinutes(room.place, params.layout.servicePoint, params)));
    until = { done: Math.max(until.done, done), home: Math.max(until.home, done + home) };
  }
  return until;
}

/** 已经躲不掉的时限罚时：做完了的看几点做完；没做完的，现在直奔过去、开出整洁也赶不上的。 */
function deadlineFines(view: View, params: Params): Minute {
  const { vipLate, rushLate } = params.penalties;
  let fine = 0;
  for (const room of view.rooms) {
    if (room.vipDeadline === null && room.rushDeadline === null) continue;
    const soonest = room.doneAt ?? soonestDone(view, room, params);
    if (room.vipDeadline !== null && soonest > room.vipDeadline) fine += vipLate;
    if (room.rushDeadline !== null && soonest > room.rushDeadline) fine += rushLate;
  }
  return fine;
}

function soonestDone(view: View, room: RoomView, params: Params): Minute {
  const arrive = Math.max(view.minute + walkMinutes(view.place, room.place, params), room.knownAvailableFrom ?? 0);
  return arrive + cleanMinutes(room.kind, room.mess ?? 'tidy', params) - room.workDone;
}
