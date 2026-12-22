/**
 * 推演：在一个抽出来的世界里先做一个动作，再照手写规则做到下班，给出等效下班时间（docs/DESIGN.md 的"老手"）。
 * 老手（veteran.ts）和赶车的把握（odds.ts）都用它。
 *
 * 1. 为什么不用 apply。老手一班要推演一万次左右，每次二十来步。用 apply 加手写规则（rulebook.ts）一步步走，每一步都要新建
 *    State、View 和日志，一班要好几秒。这里只用数字（时刻、位置、布草、每间房几个数），一次几微秒。
 *
 * 2. 代价是规则多写了一份：动作怎么结算照 src/engine/rules.ts，罚时照 src/engine/score.ts，每一步怎么决定照 rulebook.ts
 *    （下面 (1) 到 (5) 是它文件开头第 2 条的编号），改了那三处，这里要跟着改。tests/rollout.property.test.ts 守着：随机可达的
 *    局面上，每个合法动作、每个抽出来的世界，都和用 stateOfView 还原 State、再用 apply 加 rulebook 走完的 score 比，
 *    差一分钟就失败，三档和测试用的几套参数都跑，带事件。
 *
 * 3. 不查合法性。第一个动作由调用方保证合法，后面的只有手写规则会做的。从等着回应的局面起步时，先按规矩回应完再往下走，
 *    这时不能指定第一个动作。
 *
 * 4. 布草车补满以后，总够做随便哪一间（标准档 8 份、另外两档 6 份，一间房至多 2 份），所以挑房间时不查这一条。
 *
 * 5. Rollout 里存着推演时的局面，每次 play 都从头装一遍，所以前后几次互不影响，同样的参数给出同样的结果。策略每个决策点
 *    新建一个，不在决策之间留着（docs/DESIGN.md 的"策略的契约"）。
 */

import {
  cleanMinutes,
  eventKeyOf,
  properResponse,
  recall,
  type Action,
  type Clue,
  type EventPrompt,
  type Minute,
  type Params,
  type RoomId,
  type RoomKind,
  type StayClue,
  type View,
  type World,
} from '../engine';

/** 没有这个时刻（没做完、没有时限、没被告知过回来时间、没打过电话）。比哪个时刻都早。 */
const NONE = -1;
/** 不会发生。比哪个时刻都晚；取这个数是因为它还装得进引擎的小整数，比用正无穷快。 */
const NEVER = 1_000_000_000;

/** 抽出来的世界里，一间房推演要用的真相。 */
interface RoomLuck {
  /** 客人出门、退房的时刻。 */
  readonly availableFrom: Minute;
  /** 摘牌的时刻，整班不摘是 NEVER。 */
  readonly liftsAt: Minute;
  /** 打扫的总分钟数。 */
  readonly total: Minute;
  /** 第一次要开门时会听到淋浴声。 */
  shower: boolean;
  /** 累计做到这一分钟时客人回来，说请稍后再来；不会是 NONE。说请继续的不影响什么，不记。 */
  pauseAt: Minute;
  /** 做完时报修、登记失物花的分钟数，没有是 0。 */
  repair: Minute;
  lost: Minute;
}

/** 抽出来的一个世界里，推演要用的真相；由 scenarioOf 构造。已经发生过的事件不在里面。 */
export interface Scenario {
  /** 按 view.rooms 的顺序。 */
  readonly rooms: readonly RoomLuck[];
  /** 还会发生的前台催房催的是哪一间，不会发生时没有用。下面三个时刻，不会发生是 NEVER。 */
  readonly rushRoom: RoomId;
  readonly rushAt: Minute;
  readonly towelsAt: Minute;
  readonly impostorAt: Minute;
}

/** 从抽出来的世界里取推演要用的真相。world 是从 view 抽出来的（sampling.ts 的 sampleWorld）。 */
export function scenarioOf(world: World, view: View): Scenario {
  const { params } = world;
  const rooms = world.rooms.map(
    (truth): RoomLuck => ({
      availableFrom: truth.availableFrom,
      liftsAt: truth.dndLiftsAt ?? NEVER,
      total: cleanMinutes(truth.kind, truth.mess, params),
      shower: false,
      pauseAt: NONE,
      repair: 0,
      lost: 0,
    }),
  );
  const luckOf = (id: RoomId): RoomLuck => {
    const luck = rooms[world.rooms.findIndex((truth) => truth.id === id)];
    if (luck === undefined) throw new Error(`推演：世界里没有房间 ${id}`);
    return luck;
  };
  let rushRoom: RoomId = NONE;
  let rushAt = NEVER;
  let towelsAt = NEVER;
  let impostorAt = NEVER;
  for (const event of world.events) {
    if (view.fired.includes(eventKeyOf(event))) continue;
    switch (event.type) {
      case 'showerNoise':
        luckOf(event.room).shower = true;
        break;
      case 'guestReturns':
        if (event.outcome === 'comeBackLater') luckOf(event.room).pauseAt = event.afterWork;
        break;
      case 'maintenance':
        luckOf(event.room).repair = params.events.maintenance.minutes;
        break;
      case 'lostProperty':
        luckOf(event.room).lost = event.valuable
          ? params.events.lostProperty.valuableMinutes
          : params.events.lostProperty.minutes;
        break;
      case 'rushRequest':
        // 时刻已经过了还没催，是到点时那间已经做完，再也不会催。
        if (event.at > view.minute) {
          rushRoom = event.room;
          rushAt = event.at;
        }
        break;
      case 'extraTowels':
        towelsAt = event.at;
        break;
      case 'impostor':
        impostorAt = event.at;
        break;
    }
  }
  return { rooms, rushRoom, rushAt, towelsAt, impostorAt };
}

/** 推演里的一间房。 */
interface Room {
  // 任务单和参数定的，不变。
  readonly id: RoomId;
  readonly kind: RoomKind;
  readonly floor: number;
  readonly door: number;
  readonly linen: number;
  readonly vipDeadline: Minute;
  readonly lateCheckout: boolean;
  /** 开工时客人在房里的概率，和出门的时段 [leaveFrom, leaveTo)；退房房用不着。 */
  readonly inRoomAtStart: number;
  readonly leaveFrom: Minute;
  readonly leaveTo: Minute;
  /** View 里的进度，每次推演从这里起步。 */
  readonly start: RoomNow;
  // 推演时的进度。
  now: RoomNow;
  luck: RoomLuck;
}

/** 一间房的进度，意思和 types.ts 的 RoomProgress 相同。 */
interface RoomNow {
  doneAt: Minute;
  workDone: Minute;
  /** 可以去了：退房房已经标记已退，请勿打扰房已经得知摘牌，续住房一直为真。 */
  open: boolean;
  comeBackAt: Minute;
  rushDeadline: Minute;
  /**
   * 还不能去的房间，最近一次确认还不能去的时刻：没标记的退房房是最近一通电话的挂断时刻，请勿打扰房是最近一次确认仍挂牌的
   * 时刻（recall）。还没确认过是 NONE。
   */
  confirmedAt: Minute;
  /** 还没听到过的淋浴声。 */
  shower: boolean;
}

/** 从一个 View 起的推演，见文件开头。 */
export class Rollout {
  private readonly rooms: readonly Room[];
  private readonly dnd: readonly Room[];
  /** 到某一分钟已经退房（不是延迟退房的）、已经摘牌的概率，下标是 0 到 17:00 的分钟，算法见 rulebook.ts 文件开头第 4 条。 */
  private readonly checkedOutBy: Float64Array;
  private readonly liftedBy: Float64Array;
  /** 等着回应的事件，按规矩回应各花几分钟。 */
  private readonly responses: readonly Minute[];

  // 推演时的局面，每次 play 从头装。
  private minute: Minute = 0;
  private floor = 0;
  private door = 0;
  private cart = 0;
  private breakTaken = false;
  /** 上一个动作是打电话。 */
  private justCalled = false;
  private rushRoom: RoomId = NONE;
  private rushAt: Minute = NEVER;
  private towelsAt: Minute = NEVER;
  private impostorAt: Minute = NEVER;
  /** 收工的时刻；还没收工是 NONE。 */
  private quitAt: Minute = NONE;
  private doorOpened = false;

  /** 上一次 play 指定的第一个动作里，有没有第一次开一间房的门（没被拒、没听到淋浴声、没在门口回头）。 */
  opened = false;

  constructor(
    private readonly view: View,
    private readonly params: Params,
  ) {
    if (view.ended !== null) throw new Error('推演：班次已经结束');
    const known = recall(view, params);
    this.responses = view.prompts.map(properMinutes);
    this.rooms = view.rooms.map((room): Room => {
      const spec = room.kind === 'departure' ? params.rooms.departure : params.rooms.stayover;
      const confirmedAt = room.kind === 'dnd' ? known.stillHung.find((hung) => hung.room === room.id)?.confirmedAt : known.lastCallAt;
      const start: RoomNow = {
        doneAt: room.doneAt ?? NONE,
        workDone: room.workDone,
        open: room.kind === 'departure' ? room.flaggedDeparted : room.kind === 'dnd' ? room.dndLifted : true,
        comeBackAt: room.knownAvailableFrom ?? NONE,
        rushDeadline: room.rushDeadline ?? NONE,
        confirmedAt: confirmedAt ?? NONE,
        shower: false,
      };
      return {
        id: room.id,
        kind: room.kind,
        floor: room.place.floor,
        door: room.place.door,
        linen: spec.linen,
        vipDeadline: room.vipDeadline ?? NONE,
        lateCheckout: room.lateCheckout,
        ...leaving(room.kind, room.clue, params),
        start,
        now: { ...start },
        luck: NO_LUCK,
      };
    });
    this.dnd = this.rooms.filter((room) => room.kind === 'dnd');

    const { beforeStart, early, late } = params.checkout;
    const onTime = beforeStart.share + early.share + late.share;
    const { liftChance, liftFrom, liftTo } = params.dnd;
    this.checkedOutBy = byMinute(params, (minute) =>
      onTime > 0
        ? (beforeStart.share +
            early.share * reached(minute, early.from, early.to) +
            late.share * reached(minute, late.from, late.to)) /
          onTime
        : 0,
    );
    this.liftedBy = byMinute(params, (minute) => liftChance * reached(minute, liftFrom, liftTo));
  }

  /**
   * 在 scenario 里推演一次：先做 first（null 就不先做什么），再照手写规则做到下班，返回等效下班时间。
   * View 里有等着回应的事件时，先按规矩回应完，这时 first 要是 null。
   */
  play(scenario: Scenario, first: Action | null): Minute {
    this.load(scenario);
    for (const minutes of this.responses) {
      this.minute += minutes;
      this.close();
    }
    if (first !== null) this.act(first);
    this.opened = this.doorOpened;
    // 每一步至少推进一分钟，17:00 以后只收工，所以走不满这么多步；走满了就是这里和规则对不上，报错，不卡住页面。
    for (let left = this.params.shift.hardStop + 1; this.quitAt === NONE; left--) {
      if (left === 0) throw new Error('推演：走满了步数，班次还没结束');
      this.step();
    }
    return this.equivalentFinish();
  }

  private load(scenario: Scenario): void {
    const { view, rooms } = this;
    this.minute = view.minute;
    this.floor = view.place.floor;
    this.door = view.place.door;
    this.cart = view.cart;
    this.breakTaken = view.breakTaken;
    this.justCalled = view.log.at(-1)?.action.type === 'call';
    this.rushRoom = scenario.rushRoom;
    this.rushAt = scenario.rushAt;
    this.towelsAt = scenario.towelsAt;
    this.impostorAt = scenario.impostorAt;
    this.quitAt = NONE;
    this.doorOpened = false;
    for (let index = 0; index < rooms.length; index++) {
      const room = rooms[index];
      const luck = scenario.rooms[index];
      if (room === undefined || luck === undefined) throw new Error('推演：世界和 View 的房间对不上');
      const { start, now } = room;
      now.doneAt = start.doneAt;
      now.workDone = start.workDone;
      now.open = start.open;
      now.comeBackAt = start.comeBackAt;
      now.rushDeadline = start.rushDeadline;
      now.confirmedAt = start.confirmedAt;
      now.shower = luck.shower;
      room.luck = luck;
    }
  }

  /** 罚时照 score.ts。 */
  private equivalentFinish(): Minute {
    const { penalties } = this.params;
    let total = this.minute;
    for (const { kind, vipDeadline, now, luck } of this.rooms) {
      const { doneAt, rushDeadline } = now;
      if (vipDeadline !== NONE && (doneAt === NONE || doneAt > vipDeadline)) total += penalties.vipLate;
      if (rushDeadline !== NONE && (doneAt === NONE || doneAt > rushDeadline)) total += penalties.rushLate;
      if (doneAt === NONE && (kind !== 'dnd' || luck.liftsAt <= this.quitAt)) total += penalties.unfinished;
    }
    return total;
  }

  // -------------------------------------------------------------------------
  // 手写规则的一步（rulebook.ts 文件开头第 2 条）
  // -------------------------------------------------------------------------

  private step(): void {
    const { params, minute } = this;
    const { hardStop, breakEarliest, breakLatest } = params.shift;
    // (1) 17:00 起只能还车。(2) 14:30 起还没休息，只能休息。
    if (minute >= hardStop) return this.doFinish();
    if (!this.breakTaken && minute >= breakLatest) return this.doBreak();

    // (3) 期望能问出的新消息够多，就先打电话。刚打过、来不及打完，就当问不出。
    const hangUp = minute + params.callMinutes;
    const news = this.justCalled || hangUp > hardStop ? 0 : this.expectedNews(hangUp);
    if (news > 0 && news >= params.rulebook.callNews) return this.doCall();

    // (4) 有能做的房间：挑一间；人在服务间、补货能少补一次就先补。
    const toService = this.walkMinutes(params.layout.servicePoint.floor, params.layout.servicePoint.door);
    const canRestock = minute + toService + params.cart.restockMinutes <= hardStop;
    const target = this.chooseRoom(canRestock);
    if (target !== null) {
      if (canRestock && this.atServicePoint() && this.restockSaves()) return this.doRestock();
      return target.now.workDone > 0 || this.cart >= target.linen ? this.doService(target) : this.doRestock();
    }

    // (5) 没房可做：问得出就打电话，不然休息、补货（能少补一次）、收工，再不然原地等待。
    if (news > 0) return this.doCall();
    if (!this.breakTaken && minute + toService >= breakEarliest) return this.doBreak();
    if (canRestock && this.restockSaves()) return this.doRestock();
    if (this.breakTaken && !this.roomsLeft()) return this.doFinish();
    this.doWait(Math.min(params.waitStepMinutes, hardStop - minute));
  }

  /**
   * 能做的房间里挑一间：有还没到的时限的，挑时限最早的；不然在到门口时客人多半已经走了的里挑最近的；再不然挑最近的。
   * 一样时取排在前面的。没有能做的为 null。
   */
  private chooseRoom(canRestock: boolean): Room | null {
    const { params, minute } = this;
    let urgent: Room | null = null;
    let urgentBy = NEVER;
    let safe: Room | null = null;
    let safeWalk = NEVER;
    let nearest: Room | null = null;
    let nearestWalk = NEVER;
    for (const room of this.rooms) {
      const { now } = room;
      if (now.doneAt !== NONE || !now.open) continue;
      const walk = this.walkMinutes(room.floor, room.door);
      const arrival = minute + walk;
      if (arrival + params.knockRefusedMinutes > params.shift.hardStop || arrival < now.comeBackAt) continue;
      if (now.workDone === 0 && this.cart < room.linen && !canRestock) continue;
      const deadline = Math.min(
        room.vipDeadline > minute ? room.vipDeadline : NEVER,
        now.rushDeadline > minute ? now.rushDeadline : NEVER,
      );
      if (deadline < urgentBy) {
        urgent = room;
        urgentBy = deadline;
      }
      if (walk < nearestWalk) {
        nearest = room;
        nearestWalk = walk;
      }
      if (walk < safeWalk && guestStillIn(room, arrival) <= params.rulebook.maxRisk) {
        safe = room;
        safeWalk = walk;
      }
    }
    return urgent ?? safe ?? nearest;
  }

  /** 到 hangUp 挂断的电话，期望能问出几间的新消息。逐间相加的顺序和 rulebook.ts 一样，浮点数才会一样。 */
  private expectedNews(hangUp: Minute): number {
    let total = 0;
    for (const { kind, lateCheckout, now } of this.rooms) {
      if (now.open || now.doneAt !== NONE) continue;
      if (lateCheckout) total += hangUp >= this.params.checkout.lateCheckout.at ? 1 : 0;
      else total += newlyBy(kind === 'dnd' ? this.liftedBy : this.checkedOutBy, now.confirmedAt, hangUp);
    }
    return total;
  }

  /** 补货能少补一次（rulebook.ts 文件开头第 5 条）。 */
  private restockSaves(): boolean {
    let need = 0;
    for (const { kind, linen, now } of this.rooms) {
      if (now.doneAt === NONE && now.workDone === 0 && (kind !== 'dnd' || now.open)) need += linen;
    }
    const { capacity } = this.params.cart;
    return Math.max(0, Math.ceil((need - this.cart) / capacity)) > Math.max(0, Math.ceil((need - capacity) / capacity));
  }

  /** 还有挡着收工的房间。还不知道摘牌的请勿打扰房不挡。 */
  private roomsLeft(): boolean {
    return this.rooms.some(({ kind, now }) => now.doneAt === NONE && (kind !== 'dnd' || now.open));
  }

  private atServicePoint(): boolean {
    const { floor, door } = this.params.layout.servicePoint;
    return this.floor === floor && this.door === door;
  }

  // -------------------------------------------------------------------------
  // 动作的结算（rules.ts）
  // -------------------------------------------------------------------------

  private act(action: Action): void {
    switch (action.type) {
      case 'service': {
        const room = this.rooms.find((candidate) => candidate.id === action.room);
        if (room === undefined) throw new Error(`推演：没有房间 ${action.room}`);
        return this.doService(room);
      }
      case 'restock':
        return this.doRestock();
      case 'call':
        return this.doCall();
      case 'break':
        return this.doBreak();
      case 'wait':
        return this.doWait(action.minutes);
      case 'finish':
        return this.doFinish();
      case 'respond':
        throw new Error('推演：等着回应的事件按规矩回应，不能指定');
    }
  }

  private doService(room: Room): void {
    const { params } = this;
    const { hardStop } = params.shift;
    const { now, luck } = room;
    this.walkTo(room.floor, room.door);

    // 到了门口进不去：来不及敲门，布草不够，客人还在，听到淋浴声。
    const first = now.workDone === 0;
    if (this.minute + params.knockRefusedMinutes > hardStop) return this.close();
    if (first && this.cart < room.linen) return this.close();
    if (room.kind !== 'departure' && this.minute < luck.availableFrom) {
      now.comeBackAt = Math.ceil(luck.availableFrom / params.comeBackRounding) * params.comeBackRounding;
      this.minute += params.knockRefusedMinutes;
      return this.close();
    }
    if (first && now.shower) {
      now.shower = false;
      now.comeBackAt = this.minute + params.events.showerNoise.retryAfter;
      this.minute += params.events.showerNoise.minutes;
      return this.close();
    }

    // 进门打扫：客人回来说请稍后再来就停在那一刻，做不完就停在 17:00。
    if (first) {
      this.cart -= room.linen;
      this.doorOpened = true;
    }
    if (luck.pauseAt > now.workDone && luck.pauseAt < luck.total) {
      const at = this.minute + luck.pauseAt - now.workDone;
      if (at < hardStop) {
        this.minute = at;
        now.workDone = luck.pauseAt;
        now.comeBackAt = at + params.events.guestReturns.comeBackAfter;
        return this.close();
      }
    }
    const doneAt = this.minute + luck.total - now.workDone;
    if (doneAt > hardStop) {
      now.workDone += hardStop - this.minute;
      this.minute = hardStop;
      return this.close();
    }

    // 做完：报修，再按规矩回应失物、冒充者，每次回应都是单独的一步。
    this.minute = doneAt;
    now.doneAt = doneAt;
    now.workDone = luck.total;
    this.minute += luck.repair;
    this.close();
    if (luck.lost > 0) {
      this.minute += luck.lost;
      this.close();
    }
    if (this.impostorAt <= doneAt) {
      this.impostorAt = NEVER;
      this.minute += params.events.impostor.minutes;
      this.close();
    }
  }

  private doRestock(): void {
    const { cart, layout } = this.params;
    this.walkTo(layout.servicePoint.floor, layout.servicePoint.door);
    this.minute += cart.restockMinutes;
    this.cart = cart.capacity;
    this.close();
  }

  private doBreak(): void {
    const { shift, layout } = this.params;
    this.walkTo(layout.servicePoint.floor, layout.servicePoint.door);
    this.minute += shift.breakMinutes;
    this.breakTaken = true;
    this.close();
  }

  private doWait(minutes: Minute): void {
    this.minute += minutes;
    this.close();
  }

  private doCall(): void {
    const hangUp = this.minute + this.params.callMinutes;
    this.rushRequest(hangUp);
    for (const { kind, now, luck } of this.rooms) {
      if (now.open) continue;
      if ((kind === 'departure' ? luck.availableFrom : luck.liftsAt) <= hangUp) now.open = true;
      else now.confirmedAt = hangUp;
    }
    this.minute = hangUp;
    this.close();
    this.justCalled = true;
  }

  private doFinish(): void {
    const { shift, layout } = this.params;
    this.quitAt = Math.min(this.minute, shift.hardStop);
    this.walkTo(layout.servicePoint.floor, layout.servicePoint.door);
    this.minute += shift.returnCartMinutes;
  }

  /** 每个动作的收尾：前台催房到没到点，再看一眼所在的门位。 */
  private close(): void {
    this.rushRequest(this.minute);
    this.look();
    this.justCalled = false;
  }

  /** 前台催房：掷好的时刻到了（不晚于 until），那间到那一刻还没做完就催，加时限，顺带标成已退。 */
  private rushRequest(until: Minute): void {
    const at = this.rushAt;
    if (at > until || at >= this.params.shift.hardStop) return;
    this.rushAt = NEVER;
    for (const { id, now } of this.rooms) {
      if (id !== this.rushRoom || (now.doneAt !== NONE && now.doneAt <= at)) continue;
      now.rushDeadline = at + this.params.events.rushRequest.minutesAllowed;
      now.open = true;
    }
  }

  /** 走到 (floor, door)：沿走廊逐个门位走，跨层先走到电梯。 */
  private walkTo(floor: number, door: number): void {
    const { walkMinutesPerDoor, liftMinutes } = this.params.layout;
    this.arrive();
    if (this.floor !== floor) {
      while (this.door !== 0) {
        this.door -= 1;
        this.minute += walkMinutesPerDoor;
        this.arrive();
      }
      this.floor = floor;
      this.minute += liftMinutes;
      this.arrive();
    }
    while (this.door !== door) {
      this.door += this.door < door ? 1 : -1;
      this.minute += walkMinutesPerDoor;
      this.arrive();
    }
  }

  /** 步行途中到了一个门位（起点也算）：看一眼摘没摘牌，再看会不会被叫住加送毛巾。 */
  private arrive(): void {
    this.look();
    if (this.door === 0 || this.minute < this.towelsAt || this.minute >= this.params.shift.hardStop) return;
    const { minutes, linen } = this.params.events.extraTowels;
    this.towelsAt = NEVER;
    this.cart -= Math.min(linen, this.cart);
    this.minute += minutes;
  }

  /** 看一眼所在的门位：摘了牌就得知，没摘就是又确认了一次仍挂牌。 */
  private look(): void {
    for (const { floor, door, now, luck } of this.dnd) {
      if (now.open || door !== this.door || floor !== this.floor) continue;
      if (luck.liftsAt <= this.minute) now.open = true;
      else now.confirmedAt = this.minute;
    }
  }

  /** 从现在的位置走过去的分钟数（layout.ts 的 walkMinutes）。 */
  private walkMinutes(floor: number, door: number): Minute {
    const { walkMinutesPerDoor, liftMinutes } = this.params.layout;
    if (floor === this.floor) return Math.abs(door - this.door) * walkMinutesPerDoor;
    return (door + this.door) * walkMinutesPerDoor + liftMinutes;
  }
}

/** 还没装过世界的房间占位用，play 一开始就换掉。 */
const NO_LUCK: RoomLuck = { availableFrom: NEVER, liftsAt: NEVER, total: 0, shower: false, pauseAt: NONE, repair: 0, lost: 0 };

/** 按规矩回应一个弹出的事件花的分钟数。 */
function properMinutes(prompt: EventPrompt): Minute {
  const action = properResponse([prompt]);
  const option = prompt.options.find((candidate) => action.type === 'respond' && candidate.id === action.option);
  if (option === undefined) throw new Error('推演：按规矩的回应不在选项里');
  return option.minutes;
}

/** 续住房和请勿打扰房：开工时客人在房里的概率，和出门的时段。退房房能去的时候客人已经走了，概率是 0。 */
function leaving(kind: RoomKind, clue: Clue, params: Params): Pick<Room, 'inRoomAtStart' | 'leaveFrom' | 'leaveTo'> {
  if (kind === 'departure') return { inRoomAtStart: 0, leaveFrom: 0, leaveTo: 1 };
  const table: Partial<Record<Clue, Params['stayClues'][StayClue]>> = params.stayClues;
  const spec = table[clue];
  if (spec === undefined) throw new Error(`推演：${clue} 不是续住线索`);
  const { inRoomBoost, leaveDelay } = params.guests;
  return {
    inRoomAtStart: Math.min(1, spec.inRoomAtStart + inRoomBoost),
    leaveFrom: spec.leaveFrom + leaveDelay,
    leaveTo: spec.leaveTo + leaveDelay,
  };
}

/** 到门口（arrival）时客人还在的概率（rulebook.ts 文件开头第 4 条）；知道了回来时间的，能去就是已经走了。 */
function guestStillIn({ inRoomAtStart, leaveFrom, leaveTo, now }: Room, arrival: Minute): number {
  if (now.comeBackAt !== NONE) return 0;
  const later = Math.min(leaveTo - leaveFrom, Math.max(0, leaveTo - 1 - arrival));
  return (inRoomAtStart * later) / (leaveTo - leaveFrom);
}

/** 0 到 17:00 每一分钟的概率。 */
function byMinute(params: Params, chance: (minute: Minute) => number): Float64Array {
  return Float64Array.from({ length: params.shift.hardStop + 1 }, (_, minute) => chance(minute));
}

/** 在 [from, to) 里等概率取的整数分钟，不晚于 minute 的概率。 */
function reached(minute: Minute, from: Minute, to: Minute): number {
  return Math.min(1, Math.max(0, (minute - from + 1) / (to - from)));
}

/** 按 chances，在 since 那一刻还没发生的条件下，到 until 已经发生的概率；since 是 NONE 就不加条件。 */
function newlyBy(chances: Float64Array, since: Minute, until: Minute): number {
  const before = since === NONE ? 0 : chances[since];
  const after = chances[until];
  if (before === undefined || after === undefined) throw new Error(`推演：时刻 ${since} 或 ${until} 不在 08:30 到 17:00 里`);
  return before >= 1 ? 0 : Math.max(0, (after - before) / (1 - before));
}
