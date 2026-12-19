/**
 * 引擎的核心类型（初稿）。
 *
 * 字段可以按实现需要增减，但两条硬约束不能动：
 * 1. 引擎里没有随机数。所有随机性在 generate 里一次用完，写进 World。apply 是纯函数。
 * 2. 公平性由类型保证：新手和老手只拿到 View，拿不到 World；只有全知策略能拿到 World。
 *    类型防的是无意的偷看，不防有意枚举种子；类型之外还有几道检查，各防什么见 docs/DESIGN.md 的公平性约束。
 *
 * 规则和数值的出处是 docs/DESIGN.md。
 */

import type { Params } from './params';

/** 开工后第几分钟，08:30 记为 0。换算见 clock.ts。 */
export type Minute = number;

/** 房号，例如 1204。 */
export type RoomId = number;

/** 位置：楼层加门位。门位 0 是电梯厅，1 到 4 是走廊上的门位，一个门位对着两间房。 */
export interface Place {
  readonly floor: number;
  readonly door: number;
}

/** 任务单上的房型：退房房、续住房、请勿打扰。 */
export type RoomKind = 'departure' | 'stayover' | 'dnd';

/** 续住房线索：商务、游客、家庭、长住。请勿打扰房也带一条续住线索。 */
export type StayClue = 'business' | 'tourist' | 'family' | 'longStay';

/** 退房房线索：住一晚、住三晚以上、聚会或家庭。 */
export type DepartureClue = 'oneNight' | 'threeNightsPlus' | 'partyOrFamily';

export type Clue = StayClue | DepartureClue;

/** 脏乱档位：整洁、普通、灾难。对应的时间系数在 params.messMultiplier。 */
export type MessLevel = 'tidy' | 'normal' | 'disaster';

/** 描述按哪种房型写：退房房，或者续住房。请勿打扰房摘牌后按续住房处理，用续住房的描述。 */
export type DescriptionKind = 'departure' | 'stayover';

/**
 * 一条房间描述的标签：房型、线索、脏乱档位。前两样印在任务单上，脏乱档位开门时揭晓，和描述是同一刻，
 * 所以描述不比脏乱档位多透露任何东西。线索要属于这种房型，写错了类型检查就报错。
 */
export type DescriptionTags =
  | { readonly kind: 'departure'; readonly clue: DepartureClue; readonly mess: MessLevel }
  | { readonly kind: 'stayover'; readonly clue: StayClue; readonly mess: MessLevel };

/** 描述目录里的一条：编号加标签。目录在 src/content/descriptions.ts，和语言无关；generate 按标签挑（见 generate.ts）。 */
export type DescriptionEntry = { readonly id: string } & DescriptionTags;

// ---------------------------------------------------------------------------
// World：隐藏的真相，生成时一次掷好，之后不再变化
// ---------------------------------------------------------------------------

export interface RoomTruth {
  id: RoomId;
  place: Place;
  kind: RoomKind;
  clue: Clue;
  mess: MessLevel;
  /**
   * 退房房是客人退房的时刻，续住房和请勿打扰房是客人出门的时刻；负数表示开工前就已经退房或出门；
   * 请勿打扰房实际最早可进的时刻是 max(dndLiftsAt, availableFrom)，摘牌不等于客人已出门。
   */
  availableFrom: Minute;
  /** 延迟退房。这一项印在任务单上，玩家开工就知道。 */
  lateCheckout: boolean;
  /** 贵宾提前入住的时限，印在任务单上；没有则为 null。 */
  vipDeadline: Minute | null;
  /** 仅请勿打扰房：摘牌的时刻；null 表示整班不摘。 */
  dndLiftsAt: Minute | null;
  /**
   * 房间描述在内容包里的编号。generate 按房型（请勿打扰按续住）、线索、脏乱档位从描述目录里挑；
   * 没给目录、或者目录里没有相符的条目时为 null。开门后界面才显示。
   */
  descriptionId: string | null;
}

/** 事件的类型，七种（docs/DESIGN.md 的"事件"）。 */
export type EventType = ScheduledEvent['type'];

/** 绑定房间的四种事件：每间房至多一个，标识带房号。 */
export type RoomEventType = 'showerNoise' | 'guestReturns' | 'maintenance' | 'lostProperty';

/**
 * 事件的标识：绑定房间的四种是类型加房号（例如 'lostProperty:1204'），每班至多一个的三种只写类型。
 * 只含公开的内容，没有事件表的下标：一个事件发生了，标识才进 State，所以两个世界只差还没发生的事件时，
 * 同一串动作走出来的 State 完全相同。generate 保证同一个标识至多一个。
 */
export type EventKey = `${RoomEventType}:${RoomId}` | 'rushRequest' | 'extraTowels' | 'impostor';

/**
 * 事件同样在生成时掷好，不受玩家动作影响（docs/DESIGN.md 的"事件"）。绑定房间的事件谁打扫那间房谁遇到；
 * 前台催房掷定房间和时刻，到点时那间没做完才催；加送毛巾和冒充者掷定一个时刻，落在这以后第一个碰上的时机。
 * 要玩家选的只有失物和冒充者两种，都在一步动作结束的那一刻弹出；其余五种发生了就生效。
 */
export type ScheduledEvent =
  /** 续住房和请勿打扰房：敲门这一关过了（客人不在）、第一次要开门时，听到淋浴声。 */
  | { type: 'showerNoise'; room: RoomId }
  /**
   * 续住房和请勿打扰房：打扫到第 afterWork 分钟（这间房累计做掉的分钟数）时客人回来，说 outcome。
   * 0 < afterWork < 这间房的打扫总时长。
   */
  | { type: 'guestReturns'; room: RoomId; afterWork: Minute; outcome: 'continue' | 'comeBackLater' }
  /**
   * 前台催房：到 at 时 room 还没做完才催。room 是退房房，不是贵宾房，退房时刻不晚于 at。0 < at < 17:00：
   * 开工那一刻没有在那以前开始的动作，催不到；17:00 以后不再发生事件（rules.ts 对这两种都不催）。
   */
  | { type: 'rushRequest'; room: RoomId; at: Minute }
  /** 加送毛巾：at 以后，步行途中第一次到一个有房间的门位（门位不是 0）时。 */
  | { type: 'extraTowels'; at: Minute }
  /** 发现维修问题：做完这间房时。 */
  | { type: 'maintenance'; room: RoomId }
  /** 捡到失物：做完这间退房房时弹出。valuable 是贵重物品，弹出时揭晓。 */
  | { type: 'lostProperty'; room: RoomId; valuable: boolean }
  /** 自称客人的人请你开门：at 以后第一次做完一间房时弹出。 */
  | { type: 'impostor'; at: Minute };

export interface World {
  seed: string;
  params: Params;
  rooms: RoomTruth[];
  events: ScheduledEvent[];
}

// ---------------------------------------------------------------------------
// Action：玩家和算法共用的同一套动作
// ---------------------------------------------------------------------------

export type Action =
  | { readonly type: 'service'; readonly room: RoomId }
  | { readonly type: 'restock' }
  | { readonly type: 'call' }
  | { readonly type: 'break' }
  /**
   * minutes 是整数，1 <= minutes <= min(waitStepMinutes, hardStop - minute)。这一刻能等待时（合法动作的列表里有等待），
   * 这个范围里的每个值都合法。legalActions 和 legalActionsForView 只列上限这一个值，这是候选的列法，不是合法动作的全部。
   */
  | { readonly type: 'wait'; readonly minutes: Minute }
  | { readonly type: 'respond'; readonly option: string }
  | { readonly type: 'finish' };

// ---------------------------------------------------------------------------
// IllegalReason：非法动作的原因
// ---------------------------------------------------------------------------

/**
 * 一个动作为什么不合法：编号 code，加上写成一句话要用的数据。数据只来自玩家已知的信息：任务单、玩家已经得知的进度、
 * 公开的参数和提交的动作本身。时刻是开工后第几分钟，显示时再用 clock.ts 换成钟点。
 * 判定只给出第一条原因，优先级是：班次结束、待回应的事件、17:00 之后、强制休息，然后是各动作自己的条件（见 rules.ts）。
 * apply 把它写成中文报错抛出；界面按编号从语言包（src/content）取文案，不用引擎的报错文字。
 */
export type IllegalReason =
  /** 班次已经结束，没有合法动作。 */
  | { readonly code: 'ended' }
  /** 有待回应的事件，只能回应。 */
  | { readonly code: 'mustRespond' }
  /** 回应时选了待回应的事件里没有的选项。option 是提交的选项编号。 */
  | { readonly code: 'noSuchOption'; readonly option: string }
  /** 到了 17:00（hardStop），只能还车。 */
  | { readonly code: 'afterHardStop'; readonly hardStop: Minute }
  /** 到了 14:30（breakLatest）还没休息，只能休息。 */
  | { readonly code: 'mustBreak'; readonly breakLatest: Minute }
  /** 补货：走回服务间再补完，要晚于 17:00。 */
  | { readonly code: 'restockTooLate'; readonly hardStop: Minute }
  /** 打给主管：打完要晚于 17:00。 */
  | { readonly code: 'callTooLate'; readonly hardStop: Minute }
  /** 休息：已经休息过了。 */
  | { readonly code: 'breakAlreadyTaken' }
  /** 休息：现在去服务间，到达的时刻 arrival 早于 10:30（breakEarliest）。 */
  | { readonly code: 'breakTooEarly'; readonly breakEarliest: Minute; readonly arrival: Minute }
  /** 等待：分钟数不是 1 到 limit 之间的整数。limit 是这一刻的上限 min(waitStepMinutes, hardStop - minute)。 */
  | { readonly code: 'badWait'; readonly limit: Minute }
  /** 回应：现在没有要回应的事件。 */
  | { readonly code: 'noPrompt' }
  /** 没有这种动作（类型不认识）。 */
  | { readonly code: 'unknownAction' }
  /** 打扫：楼层里没有这个房号。room 是提交的房号。 */
  | { readonly code: 'noSuchRoom'; readonly room: RoomId }
  /** 打扫：这间房已经做完了。 */
  | { readonly code: 'roomDone'; readonly room: RoomId }
  /** 打扫：退房房还没被主管标记为已退。 */
  | { readonly code: 'notFlagged'; readonly room: RoomId }
  /** 打扫：请勿打扰房还没得知摘牌。 */
  | { readonly code: 'dndNotLifted'; readonly room: RoomId }
  /** 打扫：到了门口再敲一次门，要晚于 17:00。 */
  | { readonly code: 'cannotReachInTime'; readonly room: RoomId; readonly hardStop: Minute }
  /** 打扫：客人说过 comeBackAt 以后再来，现在出发，到达的时刻 arrival 早于它。 */
  | { readonly code: 'comeBackLater'; readonly room: RoomId; readonly comeBackAt: Minute; readonly arrival: Minute }
  /** 打扫：第一次开门要扣 needed 份布草，车里只剩 cart 份。 */
  | { readonly code: 'linenShort'; readonly room: RoomId; readonly needed: number; readonly cart: number }
  /** 收工：还没休息。 */
  | { readonly code: 'breakNotTaken' }
  /** 收工：还有房间没做完，按 world.rooms 的顺序。还不知道摘牌的请勿打扰房不算。 */
  | { readonly code: 'roomsLeft'; readonly rooms: readonly RoomId[] };

/** 非法动作原因的编号，共 21 个。 */
export type IllegalReasonCode = IllegalReason['code'];

// ---------------------------------------------------------------------------
// State：随动作变化的进度
// ---------------------------------------------------------------------------

export interface RoomProgress {
  id: RoomId;
  /** 打扫完成的时刻；没完成为 null。被 17:00 截断的房间也是 null。 */
  doneAt: Minute | null;
  /**
   * 已经做掉的打扫分钟数。开门开始打扫时扣布草；完成时等于总时长。
   * 停在 17:00，或者客人回来说请稍后再来以后，保留已做的分钟数；续做耗时为总时长减它，续做时不再扣、也不再检查布草。
   */
  workDone: Minute;
  /** 退房房：是否已标记"已退"。由打电话设置，前台催房也会顺带设置；其他房型恒为 false。 */
  flaggedDeparted: boolean;
  /**
   * 客人告知的回来时间（已向上取整）。有约束力：到达时刻早于它时，这间房不是合法的打扫目标。
   * 由敲门被拒、淋浴声和客人回来说请稍后再来写入；延迟退房不预填。null 表示没有这项限制。
   */
  knownAvailableFrom: Minute | null;
  /** 是否开过门。开过门才知道脏乱档位。 */
  messRevealed: boolean;
  /** 请勿打扰房：是否已得知摘牌（打电话，或路过、停留在该门位时看到）。为真之后才能作为打扫目标。 */
  dndLiftKnown: boolean;
  /** 前台催房产生的时限；没有则为 null。 */
  rushDeadline: Minute | null;
}

/** 待回应事件的一个选项。 */
export interface EventOption {
  /** 回应时提交的编号，在同一个事件的选项里不重复。 */
  readonly id: string;
  /** 选了花多少分钟。 */
  readonly minutes: Minute;
  /** 选了会被记违规，本班不计星。 */
  readonly violation: boolean;
  /** 选了班次立即结束并判负。 */
  readonly endsShift: boolean;
}

/**
 * 弹出后必须先回应的事件：只有两种操守事件，都在一步动作结束的那一刻弹出。只含弹出时已经揭晓的内容，
 * State 和 View 里是同一份。at 是弹出的时刻，room 是在哪间房（失物：捡到它的退房房；冒充者：刚做完、站在门口的那间）。
 */
export type EventPrompt =
  | {
      readonly key: EventKey;
      readonly type: 'lostProperty';
      readonly at: Minute;
      readonly room: RoomId;
      readonly valuable: boolean;
      readonly options: readonly EventOption[];
    }
  | {
      readonly key: EventKey;
      readonly type: 'impostor';
      readonly at: Minute;
      readonly room: RoomId;
      readonly options: readonly EventOption[];
    };

/**
 * 日志里记的一个事件：这一步里发生的，只有发生时已经公开的细节，at 是发生（弹出）的时刻。
 * 加送毛巾记在哪个门位、花了几分钟、实际给了几份：这一步里那个门位以后的门位，到达时刻都往后挪这么多
 * （recall 和轨迹图靠它还原）。前台催房到点时那间已经做完、掷到了却没碰上的事件，都不记。
 */
export type EventRecord =
  | { readonly type: 'showerNoise'; readonly at: Minute; readonly room: RoomId; readonly comeBackAt: Minute }
  | {
      readonly type: 'guestReturns';
      readonly at: Minute;
      readonly room: RoomId;
      readonly outcome: 'continue' | 'comeBackLater';
      /** 说请 30 分钟后再来时，几点以后能再来；说请继续时为 null。 */
      readonly comeBackAt: Minute | null;
    }
  | { readonly type: 'rushRequest'; readonly at: Minute; readonly room: RoomId; readonly deadline: Minute }
  | {
      readonly type: 'extraTowels';
      readonly at: Minute;
      readonly place: Place;
      readonly minutes: Minute;
      /** 实际给出的份数：车里够就是 params 里的份数，不够就是车里剩的。 */
      readonly linen: number;
    }
  | { readonly type: 'maintenance'; readonly at: Minute; readonly room: RoomId; readonly minutes: Minute }
  /** 弹出，等回应。 */
  | { readonly type: 'lostProperty'; readonly at: Minute; readonly room: RoomId; readonly valuable: boolean }
  /** 弹出，等回应。 */
  | { readonly type: 'impostor'; readonly at: Minute; readonly room: RoomId };

export type Outcome =
  /** minutes：本次动作里打扫的分钟数，不含步行。 */
  | { readonly type: 'cleaned'; readonly room: RoomId; readonly minutes: Minute }
  | { readonly type: 'knockRefused'; readonly room: RoomId; readonly comeBackAt: Minute }
  /** workDone：这间房累计已做的分钟数。停在 17:00，或者客人回来说请 30 分钟后再来。 */
  | {
      readonly type: 'interrupted';
      readonly room: RoomId;
      readonly workDone: Minute;
      readonly reason: 'hardStop' | 'guestReturns';
    }
  /**
   * 到了门口没进去，这一步在门口结束：听到淋浴声；加送毛巾以后车里的布草不够这一间第一次开门要扣的份数（linenShort），
   * 或者已经来不及在 17:00 前敲一次门（hardStop）。后两种只在这一步里加送过毛巾时发生。敲门被拒照旧是 knockRefused。
   */
  | { readonly type: 'turnedBack'; readonly room: RoomId; readonly reason: 'showerNoise' | 'linenShort' | 'hardStop' }
  | { readonly type: 'restocked' }
  /** 两个列表都只列这通电话新得知的房间，按 world.rooms 的顺序。房态的截止时刻是这条日志的 end。 */
  | { readonly type: 'called'; readonly newlyDeparted: readonly RoomId[]; readonly newlyLifted: readonly RoomId[] }
  | { readonly type: 'breakTaken' }
  | { readonly type: 'waited'; readonly minutes: Minute }
  /** 回应了待回应的第一个事件 event，选了 option。 */
  | { readonly type: 'responded'; readonly event: EventKey; readonly option: string }
  | { readonly type: 'finished' };

/**
 * 一条动作记录。回放、轨迹图和分享卡片都从这份日志重建。
 * 每次 apply 恰好追加一条，引擎从不自动追加记录。
 */
export interface LogEntry {
  /** 动作开始的时刻，即动作前的 state.minute。 */
  readonly start: Minute;
  /** 动作结束的时刻，即动作后的 state.minute。 */
  readonly end: Minute;
  /** 动作前的位置。 */
  readonly from: Place;
  /** 动作后的位置。 */
  readonly to: Place;
  /** 提交的动作按类型重建的副本：只留这个类型的字段，键的顺序固定。 */
  readonly action: Action;
  readonly outcome: Outcome;
  /** 这条动作实际走过的分钟数，不含加送毛巾停下的分钟数。打电话、等待和回应为 0。 */
  readonly walk: Minute;
  /** 本动作中路过或停留时新得知已摘牌的请勿打扰房，按 world.rooms 的顺序。电话得知的记在 called 里，不在这里。 */
  readonly noticedLifted: readonly RoomId[];
  /** 这一步里发生的事件，按时刻先后（同一分钟按 docs/DESIGN.md 事件表里的顺序）。和 State.fired 一一对应。 */
  readonly events: readonly EventRecord[];
}

/**
 * 'returned' 是 17:00 前自己收工并还车；'hardStop' 是到了 17:00 之后只能还车，还完车结束；
 * 'failed' 是判负：自称客人的人请你开门时帮忙开了门，班次立即结束，最后一条日志是那次回应，没有成绩。
 */
export type ShiftEnd = 'returned' | 'hardStop' | 'failed';

/**
 * 随动作变化的进度。每个字段都是玩家已经知道的（事件用公开的内容标识，不用事件表的下标），
 * 所以 stateOfView（observe.ts）能从 View 原样还原 State。
 */
export interface State {
  /** 当前时刻。班次以 'returned' 或 'hardStop' 结束时，等于还车完成的时刻，也就是最后一条日志的 end。 */
  minute: Minute;
  place: Place;
  /** 布草车里剩余的份数。 */
  cart: number;
  breakTaken: boolean;
  rooms: RoomProgress[];
  /** 待回应的事件，按弹出的先后；不为空时只能回应第一个。只在一步动作结束的那一刻弹出。 */
  prompts: EventPrompt[];
  /** 已经发生的事件的标识，按发生的先后，和日志里各条的 events 一一对应。 */
  fired: EventKey[];
  /** 本班有没有违规（回应时选了违规的选项）。 */
  violation: boolean;
  /** 班次是否结束以及怎么结束的；进行中为 null。 */
  ended: ShiftEnd | null;
  log: LogEntry[];
}

// ---------------------------------------------------------------------------
// View：玩家和只看 View 的策略（新手、老手）能看到的全部
// ---------------------------------------------------------------------------

/**
 * 一间房在玩家眼里的样子。任务单上的公开信息，加上玩家已经得知的进度。
 * 隐藏的退房时刻、出门时刻、摘牌时刻不以任何形式出现；脏乱档位和房间描述开门后才有。
 */
export interface RoomView {
  readonly id: RoomId;
  readonly place: Place;
  readonly kind: RoomKind;
  readonly clue: Clue;
  readonly lateCheckout: boolean;
  readonly vipDeadline: Minute | null;
  readonly rushDeadline: Minute | null;
  /** 打扫完成的时刻；没完成为 null。 */
  readonly doneAt: Minute | null;
  /** 已经做掉的打扫分钟数。 */
  readonly workDone: Minute;
  readonly flaggedDeparted: boolean;
  readonly knownAvailableFrom: Minute | null;
  /** 开门前为 null。 */
  readonly mess: MessLevel | null;
  /** 玩家是否已得知摘牌（打电话，或路过、停留在该门位时看到）。 */
  readonly dndLifted: boolean;
  /** 开门前为 null。 */
  readonly descriptionId: string | null;
}

/**
 * 玩家和只看 View 的策略能看到的全部，由 observe 按白名单逐字段构造。
 * 不含种子、参数和事件表；不和 World、params 共用对象，日志条目和待回应的事件和 State 共用。
 * 字段都是只读的；策略不能修改 View（测试和共用驱动函数 runShift 会把交给策略的 View 深度冻结）。
 */
export interface View {
  readonly minute: Minute;
  readonly place: Place;
  readonly cart: number;
  readonly breakTaken: boolean;
  /** 按 world.rooms 的顺序。 */
  readonly rooms: readonly RoomView[];
  /** 待回应的事件，和 State 的相同（同一份对象）。 */
  readonly prompts: readonly EventPrompt[];
  /** 已经发生的事件的标识，和 State 的相同。 */
  readonly fired: readonly EventKey[];
  readonly violation: boolean;
  readonly ended: ShiftEnd | null;
  /** State 的完整日志：每次 apply 一条，记着动作（按类型重建的副本）和结果。策略需要的历史从这里推。 */
  readonly log: readonly LogEntry[];
}

// ---------------------------------------------------------------------------
// Recall：从日志推出的关键事实
// ---------------------------------------------------------------------------

/**
 * 从 View 的日志能推出、界面要替玩家记着的关键事实（docs/DESIGN.md 的"记性"），由 recall（recall.ts）推出。
 * 幽灵从日志里记得一切，玩家要靠自己记，界面显示这些，"信息和玩家相同"才成立。时刻是开工后第几分钟。
 */
export interface Recall {
  /** 最近一次打给主管的挂断时刻：主管报的房态（退房房的已退标记、请勿打扰房的摘牌）截至这一刻。本班还没打过为 null。 */
  readonly lastCallAt: Minute | null;
  /** 还不知道摘牌的请勿打扰房，按 view.rooms 的顺序，每间一项。已经得知摘牌的不列。 */
  readonly stillHung: readonly HungDnd[];
}

/** 一间还不知道摘牌的请勿打扰房。 */
export interface HungDnd {
  readonly room: RoomId;
  /**
   * 最近一次确认它仍挂着牌的时刻：打给主管的挂断时刻，或者路过、停留在它的门位的那一分钟，取最晚的一次。
   * 本班还没确认过为 null；开工时任务单上标着请勿打扰，不算一次确认。
   */
  readonly confirmedAt: Minute | null;
}

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------

/** 一个结束的班次的成绩，由 score 计算，规则见 score.ts 和 docs/DESIGN.md 的"计分"。只有数字和布尔值。 */
export interface Score {
  /** 还车完成的时刻，即最后一条日志（收工还车）的 end。 */
  finishMinute: Minute;
  /**
   * 各项罚时的合计，单位分钟：超时的贵宾房、超时的催房房间、未完成的房间，各按间数乘 params.penalties 里的每间罚时。
   * 没做完的贵宾房和催房房间既算超时又算未完成，两项叠加。
   */
  penalties: { vipLate: Minute; rushLate: Minute; unfinished: Minute };
  /** 等效下班时间：finishMinute 加全部罚时。越小越好，是唯一的成绩。 */
  equivalentFinish: Minute;
  /** 做完的房间数（doneAt 不为 null），含请勿打扰房。 */
  roomsDone: number;
  /** 全班走路的分钟数，各条日志的 walk 之和。 */
  walkedMinutes: Minute;
  /** 本班有没有违规（阶段 2 的操守事件）。违规的班次不计星，不加罚时。 */
  violation: boolean;
  /** 判负。恒为 false：判负的班次没有成绩，score 直接抛错（docs/DESIGN.md 的"计分"）。 */
  failed: boolean;
}

// ---------------------------------------------------------------------------
// 引擎接口与策略
// ---------------------------------------------------------------------------

export interface Engine {
  /** 唯一允许使用随机数的地方。descriptions 是描述目录，不给就不挑描述（descriptionId 都是 null）。 */
  generate(seed: string, params: Params, descriptions?: readonly DescriptionEntry[]): World;
  initial(world: World): State;
  legalActions(world: World, state: State): Action[];
  /** 纯函数，无随机数，不修改传入的 state。 */
  apply(world: World, state: State, action: Action): State;
  /** 隐藏所有还没揭晓的信息。 */
  observe(world: World, state: State): View;
  /** observe 的反面：State 的字段都是玩家知道的，从 View 原样还原。对任意可达的状态，stateOfView(observe(world, state), world.params) 等于 state。 */
  stateOfView(view: View, params: Params): State;
  /**
   * 按 View 判定的合法动作，和 legalActions 共用同一份判定；对任意状态 legalActionsForView(observe(world, state), world.params)
   * 与 legalActions(world, state) 相同。两者的等待都只列上限那一档，1 到上限之间的整数分钟同样合法。
   */
  legalActionsForView(view: View, params: Params): Action[];
  /**
   * 按 View 判定一个动作：合法返回 null，非法返回原因（编号加数据，只含玩家已知的信息）。和 legalActions、apply 共用同一个判定；
   * 对任意状态，illegalReasonForView(observe(world, state), world.params, action) 为 null 当且仅当 apply 接受这个动作。
   */
  illegalReasonForView(view: View, params: Params, action: Action): IllegalReason | null;
  /** 从 View 的日志推出界面要替玩家记着的关键事实：最近一次打电话的时刻，还不知道摘牌的请勿打扰房最近一次确认仍挂牌的时刻。 */
  recall(view: View, params: Params): Recall;
  /** 结束的班次的成绩。纯函数；state 和 world 的房间对不上、班次还没结束、判负，或者最后一条日志不是收工还车时抛错。 */
  score(world: World, state: State): Score;
}

/**
 * 新手和老手：只能看到 View。必须是无记忆的纯函数：不在决策之间记东西，同一个 View 永远给出同一个动作，
 * 不修改 View，只返回合法动作：legalActionsForView 列出的动作，或者分钟数是 1 到列表里那个等待的分钟数之间
 * 整数的等待，和玩家一样，也就是 illegalReasonForView 返回 null 的动作。需要的历史从 view.log 推。传入的 params 就是 world.params，由调用策略的驱动函数
 * （runShift，见 drive.ts）保证。
 */
export type Policy = (view: View, params: Params) => Action;

/** 全知：可以看到 World。 */
export type OraclePolicy = (world: World, state: State) => Action;
