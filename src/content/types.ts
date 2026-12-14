/**
 * 语言包的形状（硬约束 8：界面文字放语言包，不写死在组件里）。
 *
 * 1. 一种语言是一个 LanguagePack：界面文字 UiText（含房间描述的正文），加上写进 <html lang> 的语言标签。
 *    现在只有中文（zh/），注册表在 languages.ts；组件经 useText()（context.ts，从 index.ts 转出）取当前语言的 UiText。
 *    阶段 3 加英文时照 zh/ 写一个 en/，在 languages.ts 注册，这里的类型逐个键提示漏写的文字。
 * 2. 按引擎的编号写映射类型：难度档、房型、线索、脏乱档位各是"编号到文字"的 Record，语言包漏写一项类型检查就报错。
 *    界面自己的编号（房间的状态、任务单上的已知信息）由组件逐个编号取文案，switch 漏写一个编号同样过不了类型检查。
 *    房间描述按描述目录（descriptions.ts）的编号写成 Record，哪种语言漏写一条同样过不了类型检查。
 * 3. 要带数据的句子写成函数，参数是排好版的字符串和数字：钟点由界面用 clock.ts 换好再传进来，
 *    语言包里不算时间，不读 View，也不读 params。
 * 4. 只从引擎的对外入口和语言包自己的文件导入类型，不导入 React，也不导入界面（tests/ui-boundary.test.ts 检查；
 *    src/content 里只有 context.ts 导入 React）。
 */

import type { Clue, IllegalReasonCode, MessLevel, RoomId, RoomKind, Score, Tier } from '../engine';
import type { DescriptionId } from './descriptions';

/** 一种语言：界面文字（含房间描述），加上写进 <html lang> 的语言标签。 */
export interface LanguagePack {
  /** <html lang> 的语言标签，中文是 zh-CN。 */
  readonly htmlLang: string;
  readonly ui: UiText;
}

/** 一条房间描述的正文。draft 为 true 的是草稿，以后逐条改写（界面不读这个标记）。 */
export interface DescriptionText {
  readonly text: string;
  readonly draft: boolean;
}

/** 一种语言的全部界面文字。 */
export interface UiText {
  /** 游戏名，主界面顶上。 */
  readonly title: string;
  /**
   * 主界面页头下面常驻的一句：目标和计分。vipLate、unfinished 是 params.penalties 里贵宾超时、收工时没做完的
   * 每间罚多少分钟（阶段 1 没有催房，不写催房）。
   */
  readonly goal: (vipLate: number, unfinished: number) => string;
  /** 难度档的名字，主界面顶上。 */
  readonly tier: Readonly<Record<Tier, string>>;
  /** 房型的全称，任务单上用。 */
  readonly kind: Readonly<Record<RoomKind, string>>;
  /** 房型的简称，平面图的房间方块里用。 */
  readonly kindShort: Readonly<Record<RoomKind, string>>;
  /** 线索的全称，任务单上用。 */
  readonly clue: Readonly<Record<Clue, string>>;
  /** 线索的简称，平面图的房间方块里用。 */
  readonly clueShort: Readonly<Record<Clue, string>>;
  /** 脏乱档位，开门后才知道。 */
  readonly mess: Readonly<Record<MessLevel, string>>;
  readonly timeline: TimelineText;
  readonly floorPlan: FloorPlanText;
  readonly taskSheet: TaskSheetText;
  readonly cart: CartText;
  readonly actions: ActionsText;
  readonly preview: PreviewText;
  readonly illegal: IllegalText;
  readonly link: LinkText;
  readonly shortcuts: ShortcutsText;
  readonly settlement: SettlementText;
  readonly home: HomeText;
  readonly guide: GuideText;
  /** 房间描述的正文，按描述目录（descriptions.ts）的编号，开门以后在任务单、平面图的提示文字和动作栏里显示。 */
  readonly descriptions: Readonly<Record<DescriptionId, DescriptionText>>;
}

/** 页头的复制链接（docs/DESIGN.md 技术架构的"网址"）。 */
export interface LinkText {
  /** 按钮上的字。 */
  readonly copy: string;
  /** 按钮旁边那一行：复制成功、复制失败。平常是空的，不用文字。 */
  readonly copied: string;
  readonly copyFailed: string;
}

/** 键盘的快捷键（src/ui/shortcuts.ts）：正在预览时 Enter 确认、Esc 取消。写在动作栏确认、取消按钮的提示文字（title）里。 */
export interface ShortcutsText {
  readonly confirm: string;
  readonly cancel: string;
}

/**
 * 结算页（docs/DESIGN.md 的屏幕清单）：班次结束以后，你和新手的成绩，加上轨迹图。阶段 1 只和新手比，星级和遗憾值
 * 等阶段 2。钟点由界面用 clock.ts 换好再传进来；"你""新手"的字由界面从这一节取了再传进句子（who）。
 */
export interface SettlementText {
  /** 页头的"结算"。 */
  readonly title: string;
  /** 班次结束后主界面动作栏里去结算页的按钮；结算页回到主界面的按钮。 */
  readonly open: string;
  readonly back: string;
  /** 两边的名字：成绩表的列名，图例和提示文字里的"谁"。 */
  readonly you: string;
  readonly novice: string;
  /** 结论：比新手早、晚多少分钟，一样。minutes 不是负数。 */
  readonly ahead: (minutes: number) => string;
  readonly behind: (minutes: number) => string;
  readonly even: string;
  /** 结论下面三句：两边的等效下班时间；等效下班时间怎么算；新手是谁。 */
  readonly headline: (you: string, novice: string) => string;
  readonly formula: string;
  readonly noviceAbout: string;
  /** 成绩表的标题（表格的 caption）。 */
  readonly tableLabel: string;
  /** 成绩表的行：还完车的时刻；强制下班时那一格后面的说明，hardStop 是 17:00。 */
  readonly returned: string;
  readonly forced: (hardStop: string) => string;
  /** 罚时的三类，按引擎 Score.penalties 的键，漏写一类过不了类型检查。 */
  readonly penaltyKind: Readonly<Record<keyof Score['penalties'], string>>;
  /** 一类罚时的一格：罚在哪几间（按 world.rooms 的顺序），这一类一共罚多少分钟。 */
  readonly penalty: (rooms: readonly RoomId[], minutes: number) => string;
  /** 这一类没罚过的那一格。 */
  readonly noPenalty: string;
  /** 两边一类罚时都没有时，只列一行罚时，行头是它。 */
  readonly penalties: string;
  /** 有没做完的房间时，表下的说明：请勿打扰房按真相算。 */
  readonly unfinishedNote: string;
  /** 你没做、到你收工时还挂着请勿打扰的房间（按 world.rooms 的顺序）：不算没做完。有这样的房间时写在表下。 */
  readonly hungNote: (rooms: readonly RoomId[]) => string;
  readonly equivalentFinish: string;
  readonly walked: string;
  /** 步行那一格：多少分钟。 */
  readonly minutes: (minutes: number) => string;
  /** 轨迹图的标题、无障碍名称，显示切换那一组的无障碍名称和三个按钮。 */
  readonly routeTitle: string;
  readonly routeLabel: string;
  readonly shownLabel: string;
  readonly shownBoth: string;
  readonly shownYou: string;
  readonly shownNovice: string;
  /** 图例：一条线（who 是你或新手），打扫的结，做到 17:00 停下的结（hardStop 是 17:00），敲门被拒，等待。 */
  readonly line: (who: string) => string;
  readonly knot: string;
  readonly cut: (hardStop: string) => string;
  readonly cross: string;
  readonly wait: string;
  /** 记号的提示文字（鼠标停在上面时显示）。from、to、clock 是钟点。 */
  readonly knotTitle: (who: string, room: RoomId, from: string, to: string) => string;
  readonly cutTitle: (who: string, room: RoomId, from: string, to: string) => string;
  readonly crossTitle: (who: string, room: RoomId, clock: string) => string;
  readonly waitTitle: (who: string, minutes: number) => string;
  /** 再玩这一局（同一个种子和难度档）、换一局（新的种子）、回首页（在那里换难度）。复制链接的字在 link 那一节。 */
  readonly replay: string;
  readonly newShift: string;
  readonly home: string;
}

/**
 * 首页（src/ui/HomeScreen.tsx）：开工前领到的一张派房单。表头一行格子（楼层、房间、接班、下班、难度，最后一格是开工），
 * 下面开场一段话，再下面是"怎么玩"（guide 那一节，和主界面共用）。钟点由界面用 clock.ts 换好，数字从 params 取好再传进来。
 */
export interface HomeText {
  /**
   * 表头的四格，左边的词是格子的标题，text 是格子里写的：floors 是各层的楼号（按 params 里楼层的顺序），rooms 是一共
   * 几间房，clock 是开工的钟点。
   */
  readonly facts: {
    readonly floors: RuleText<[floors: readonly number[]]>;
    readonly rooms: RuleText<[rooms: number]>;
    readonly clockIn: RuleText<[clock: string]>;
    readonly clockOut: RuleText<[]>;
  };
  /** 表头下面那一段：开工时不知道什么，由你排什么，和谁比。 */
  readonly intro: string;
  /** 难度那一格的标题：网址没带种子时是那一组单选按钮的标题，带了种子时下面只写这一班的档名。 */
  readonly pickTitle: string;
  /**
   * 一档的说明。capacity 是布草车装几份，vips 是几间贵宾，leaveDelay 是客人出门普遍晚几分钟（0 就不写），
   * moreInRoom 是开工时在房里的客人比平常多。
   */
  readonly tierNote: (capacity: number, vips: number, leaveDelay: number, moreInRoom: boolean) => string;
  /** 开工的按钮。 */
  readonly start: string;
}

/** 一条规矩：左边一个词，右边一两句。text 的参数是从 params 取好的数字。 */
export interface RuleText<Args extends readonly unknown[]> {
  readonly term: string;
  readonly text: (...args: Args) => string;
}

/**
 * "怎么玩"（src/ui/Guide.tsx）：首页的主体，主界面页头下面也能展开看。三块：一班的时间（宽的时候是时间轴，窄的时候是
 * 竖的时间表，src/ui/outline.ts 定画什么），三种房间（每种房下面是它的客人类型），其余的规矩。钟点由界面用 clock.ts 换好
 * 再传进来。
 */
export interface GuideText {
  /** 主界面上展开它的那一行。 */
  readonly title: string;
  /** 一班的时间。 */
  readonly timeTitle: string;
  /** 小旗上钟点下面的字，竖的时间表里也用（延迟退房那一条除外）。 */
  readonly start: string;
  readonly lateCheckout: string;
  readonly vip: string;
  readonly targetFinish: string;
  readonly hardStop: string;
  /** 竖的时间表里延迟退房那一条：比小旗上的字长，说清是客人走。 */
  readonly lateCheckoutLong: string;
  /** 时间轴下面可以休息的那一段：from 是最早几点，minutes 是休息几分钟。 */
  readonly restBand: (from: string, minutes: number) => string;
  /** 竖的时间表里最早能休息的那一条（钟点写在左边）。 */
  readonly restFrom: (minutes: number) => string;
  /** 时间轴下面请勿打扰摘牌的那一段。 */
  readonly liftBand: (from: string, to: string) => string;
  /** 竖的时间表里摘牌时段的头和尾。 */
  readonly liftFrom: string;
  readonly liftTo: string;
  /** 最晚几点还没休息就只能休息：时间轴上写在那条线下面（前面是钟点），竖的时间表里写在钟点后面。 */
  readonly breakLatest: string;
  /** 三种房间。 */
  readonly roomsTitle: string;
  /**
   * 三种房间各一句。callMinutes 是打一次电话几分钟，lateCheckout 是延迟退房的客人几点走，refusedMinutes 是敲门被拒
   * 算几分钟，min、max 是打扫最少、最多几分钟（三档脏乱），linen 是用几份布草。
   */
  readonly departure: (callMinutes: number, lateCheckout: string, min: number, max: number, linen: number) => string;
  readonly stayover: (refusedMinutes: number, min: number, max: number, linen: number) => string;
  readonly dnd: string;
  /**
   * 退房、续住那句话下面，客人类型一种一行（src/ui/outline.ts 的 clueHints；线索的名字由界面从 clue 那一节取）。
   * 续住房的一种：inRoom 是开工时客人在房里的百分数（0 到 100 的整数，0 是都不在，100 是都在），在房里的客人在 from 到 to
   * 之间出门（from 为 null 时出门的时段从开工就开始，只说 to 以前），mess 是 messLean 里的一个词。
   */
  readonly stayClue: (inRoom: number, from: string | null, to: string, mess: string) => string;
  /** 退房房的一种：退房房的线索只管脏乱，mess 是 messLean 里的一个词。 */
  readonly departureClue: (mess: string) => string;
  /** 房里乱不乱，从整洁到乱四档（outline.ts 的 MessLean）：按打扫时间的期望比普通那一档长短分。 */
  readonly messLean: { readonly tidier: string; readonly usual: string; readonly messier: string; readonly messy: string };
  /** 请勿打扰那句话下面的一行：客人类型和续住房一样看。 */
  readonly sameClues: string;
  /** 其余的规矩那一栏的标题。 */
  readonly notesTitle: string;
  /** 其余的规矩，按这个顺序排。 */
  readonly cleaning: RuleText<[]>;
  /** capacity 是车上最多几份，restockMinutes 是补一次货几分钟。 */
  readonly linen: RuleText<[capacity: number, restockMinutes: number]>;
  /** liftMinutes 是坐一趟电梯几分钟。 */
  readonly walking: RuleText<[liftMinutes: number]>;
  /** floor 是服务间在几楼。 */
  readonly servicePoint: RuleText<[floor: number]>;
  /** vipLate、unfinished 是贵宾房超时、收工时没做完的每间罚几分钟。 */
  readonly score: RuleText<[vipLate: number, unfinished: number]>;
  readonly controls: RuleText<[]>;
}

/** 五个动作按钮（打扫是点房间）。 */
export interface ActionsText {
  /** 按钮那一组的无障碍名称。 */
  readonly label: string;
  readonly restock: string;
  readonly call: string;
  readonly break: string;
  readonly wait: string;
  readonly finish: string;
}

/**
 * 动作预览（docs/DESIGN.md 的"动作预览"）：点房间或按钮以后、确认之前显示的代价。钟点由界面换好再传进来；
 * 一样的两个钟点或分钟数（没有范围）由这里决定怎么写。
 */
export interface PreviewText {
  /** 预览那一块的无障碍名称。 */
  readonly label: string;
  /** 还没选动作时的提示。 */
  readonly hint: string;
  /** 还没选动作、上一个动作开门打扫了一间房时，写在提示的位置上：开门看到的房间描述。 */
  readonly opened: (room: RoomId, description: string) => string;
  /** 同上，上一个动作敲门被拒：客人说几点以后再来（comeBackAt 是钟点）。 */
  readonly refused: (room: RoomId, comeBackAt: string) => string;
  /**
   * 同上，上一个动作打给主管：这次新报的已退房间和已摘牌的请勿打扰房（各按 view.rooms 的顺序），两样都可能是空的。
   * 电话只报新的变化，已经知道的不再报。
   */
  readonly called: (departed: readonly RoomId[], lifted: readonly RoomId[]) => string;
  /** 同上，上一个动作补货：clock 是补完的时刻，cart 是车里现在的份数（补满了）。 */
  readonly restocked: (clock: string, cart: number) => string;
  /** 同上，上一个动作休息：clock 是休息完的时刻。 */
  readonly rested: (clock: string) => string;
  /**
   * 同上，上一个动作路过或停留在门口时看到摘了牌的请勿打扰房（按 view.rooms 的顺序，至少一间）。哪种动作都可能有，
   * 写在动作本身的那一句后面。打电话报的摘牌写在 called 里，不在这里。
   */
  readonly noticed: (rooms: readonly RoomId[]) => string;
  /** 班次已经结束（还完车）。clock 是还完车的时刻。 */
  readonly ended: (clock: string) => string;
  /** 各个动作的标题。 */
  readonly service: (room: RoomId) => string;
  readonly restock: string;
  readonly call: string;
  readonly break: string;
  readonly wait: string;
  readonly finish: string;
  /** 走过去：步行几分钟、几点到。minutes 为 0 时是已经在那里。 */
  readonly walk: (minutes: number, clock: string) => string;
  /** 打扫要多久：最少到最多；开过门的只有一个数。 */
  readonly cleaning: (from: number, to: number) => string;
  /** 接着做被 17:00 截断的房间：已经做了的分钟数。 */
  readonly resume: (done: number) => string;
  /** 几点做完：最早到最晚。 */
  readonly finishAt: (from: string, to: string) => string;
  /** 17:00 前可能做不完、一定做不完。clock 是 17:00。 */
  readonly cutMaybe: (clock: string) => string;
  readonly cutSure: (clock: string) => string;
  /** 没敲过门，客人可能在：在的话几点敲完门，这一步就结束（人留在门口），客人会说几点以后再来。 */
  readonly mayBeRefused: (clock: string) => string;
  /**
   * 还没休息时，这一步结束的时刻一定、可能不早于 14:30（clock 是 params.shift.breakLatest）：到了那一刻，
   * 接下来只能休息。
   */
  readonly breakNextSure: (clock: string) => string;
  readonly breakNextMaybe: (clock: string) => string;
  /** 布草：这一步用几份、用完车里剩几份；接着做的房间不再用布草。 */
  readonly linen: (used: number, left: number) => string;
  readonly noLinen: string;
  /** 这间房的时限赶不赶得上。kind 是 vip 或 rush 的字。 */
  readonly vip: string;
  readonly rush: string;
  readonly onTime: (kind: string, clock: string) => string;
  readonly maybeLate: (kind: string, clock: string) => string;
  readonly late: (kind: string, clock: string) => string;
  /** 补货：几点补完，车里补满到几份。 */
  readonly restockPlan: (clock: string, capacity: number) => string;
  /** 打电话：几点挂断，主管报的是挂断那一刻的房态。 */
  readonly callPlan: (clock: string) => string;
  /**
   * 休息：几点开始（到达服务间的时刻），几点休息完；休息的规矩（每班必须休息一次，休息过才能收工）。
   * 已经在服务间时不写步行那一句（walk 的"就在这里，几点开始"），这一句就写了几点开始。
   */
  readonly breakPlan: (start: string, end: string) => string;
  readonly breakRule: string;
  /** 等待：等几分钟，到几点；选分钟数的那一排按钮的说明。 */
  readonly waitPlan: (minutes: number, clock: string) => string;
  readonly waitPick: string;
  /** 收工还车：几点还完车；17:00 以后是强制下班，clock 是 17:00。 */
  readonly finishPlan: (clock: string) => string;
  readonly forced: (clock: string) => string;
  /**
   * 收工还车时还不知道摘牌、也说不准今天会不会摘牌的请勿打扰房（recall 的 stillHung 里 hungForGood 不成立的，
   * 按 view.rooms 的顺序）：不挡收工；收工时已经摘牌却没做的，每间罚 penalty 分钟（params.penalties.unfinished）。
   */
  readonly finishHung: (rooms: readonly RoomId[], penalty: number) => string;
  /** 收工还车时今天不会摘牌了的请勿打扰房（hungForGood 成立的，按 view.rooms 的顺序）：不挡收工，也不算没做完。 */
  readonly finishForGood: (rooms: readonly RoomId[]) => string;
  /** 不合法时原因前面的字。 */
  readonly cannot: string;
  /**
   * 点了今天不会摘牌了的请勿打扰房时，代替引擎原因 dndNotLifted 的那一句（illegal.dndNotLifted 叫人打电话或路过去看，
   * 这时问不出新消息）。
   */
  readonly cannotForGood: (room: RoomId) => string;
  readonly confirm: string;
  readonly cancel: string;
}

/**
 * 非法动作的原因（引擎的 IllegalReason），每个编号一句。参数是原因里的数据，时刻已经换成钟点。
 * 编号和引擎的 IllegalReasonCode 一一对应，多一个或少一个编号都过不了下面的类型检查。
 */
export interface IllegalText {
  readonly ended: string;
  readonly mustRespond: string;
  readonly noSuchOption: (option: string) => string;
  readonly afterHardStop: (hardStop: string) => string;
  readonly mustBreak: (breakLatest: string) => string;
  readonly restockTooLate: (hardStop: string) => string;
  readonly callTooLate: (hardStop: string) => string;
  readonly breakAlreadyTaken: string;
  readonly breakTooEarly: (breakEarliest: string, arrival: string) => string;
  readonly badWait: (limit: number) => string;
  readonly noPrompt: string;
  readonly unknownAction: string;
  readonly noSuchRoom: (room: RoomId) => string;
  readonly roomDone: (room: RoomId) => string;
  readonly notFlagged: (room: RoomId) => string;
  readonly dndNotLifted: (room: RoomId) => string;
  readonly cannotReachInTime: (room: RoomId, hardStop: string) => string;
  readonly comeBackLater: (room: RoomId, comeBackAt: string, arrival: string) => string;
  readonly linenShort: (room: RoomId, needed: number, cart: number) => string;
  readonly breakNotTaken: string;
  readonly roomsLeft: (rooms: readonly RoomId[]) => string;
}

/** IllegalText 的键和引擎的编号正好相同：任何一边多出来的编号都会让这一行过不了类型检查。 */
type Exactly<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : false;
type MustBeTrue<T extends true> = T;
export type IllegalTextCoversEveryCode = MustBeTrue<Exactly<keyof IllegalText, IllegalReasonCode>>;

/** 时间轴（docs/DESIGN.md 的"主界面的四个部件"）。 */
export interface TimelineText {
  /** 整条时间轴的无障碍名称。 */
  readonly label: string;
  /** 指针上方的当前时刻。 */
  readonly now: (clock: string) => string;
  /** 浅色带的说明：从这时起可以开始休息（按到达服务间的时刻算）。 */
  readonly breakWindow: string;
  /** 14:30 那条线的说明：还没休息的话，从这里起只能休息。 */
  readonly breakLatest: string;
  /** 16:00、17:00 两个刻度下面的说明：目标下班时间、强制下班时间。窄屏上不写。 */
  readonly targetFinish: string;
  readonly hardStop: string;
  /** 已经休息过的那一段。 */
  readonly breakTaken: string;
  /** 小旗上房号后面的字：贵宾时限。窄屏上只留房号。 */
  readonly vip: string;
  /** 小旗上房号后面的字：前台催房的时限（阶段 2 的事件）。 */
  readonly rush: string;
  /** 小旗的提示文字，鼠标停在上面时显示。overdue 是已经赶不上或者做完时已经晚了。 */
  readonly vipTitle: (room: RoomId, clock: string, overdue: boolean) => string;
  readonly rushTitle: (room: RoomId, clock: string, overdue: boolean) => string;
  /** 客人告知的回来时间那个小点的提示文字。 */
  readonly comeBackTitle: (room: RoomId, clock: string) => string;
  /** 预览动作时，指针前方虚影的终点：最晚做完的时刻。 */
  readonly previewTo: (clock: string) => string;
}

/** 平面图。 */
export interface FloorPlanText {
  /** 整张平面图的无障碍名称。 */
  readonly label: string;
  readonly floor: (floor: number) => string;
  readonly lift: string;
  readonly servicePoint: string;
  /** 玩家的圆点旁边的字。 */
  readonly you: string;
  /** 房间方块第二行房型简称后面的说明，按 rooms.ts 的顺序挑一种：回来时间、贵宾时限、催房时限，都没有就写线索简称。 */
  readonly laterTag: (clock: string) => string;
  readonly vipTag: (clock: string) => string;
  readonly rushTag: (clock: string) => string;
  /** 图例：三种和"看起来能进"不同的状态。 */
  readonly legend: { readonly done: string; readonly locked: string; readonly later: string };
  /** 图例：预览中的目标。 */
  readonly target: string;
  /** 能点的房间方块的无障碍名称：点了预览去这间房打扫。 */
  readonly pick: (room: RoomId) => string;
}

/** 任务单。 */
export interface TaskSheetText {
  readonly title: string;
  /** 顶上一行：最近一次打给主管的挂断时刻，主管报的房态截至这一刻。 */
  readonly lastCall: (clock: string) => string;
  readonly noCallYet: string;
  /** 已知信息，一条一句（rooms.ts 的 RoomFact，按编号取）。 */
  readonly vip: (clock: string, overdue: boolean) => string;
  readonly rush: (clock: string, overdue: boolean) => string;
  /** 延迟退房：clock 是客人几点走（params.checkout.lateCheckout.at，公开的规则）。 */
  readonly lateCheckout: (clock: string) => string;
  readonly departed: string;
  readonly notDeparted: string;
  readonly comeBack: (clock: string) => string;
  readonly notKnocked: string;
  /** 还不知道摘牌的请勿打扰房：最近一次确认仍挂牌的时刻（recall 的 confirmedAt）。 */
  readonly stillHung: (clock: string) => string;
  /** 同上，本班还没确认过（confirmedAt 为 null）。 */
  readonly neverConfirmed: string;
  /**
   * 同上，确认仍挂牌的时刻（clock）已经到了摘牌时段的最后一分钟，今天不会摘牌了（src/ui/rooms.ts 的 hungForGood）。
   */
  readonly hungForGood: (clock: string) => string;
  /**
   * 还不知道摘牌的请勿打扰房那一组下面的一行：摘牌只在 from 到 to 之间（params.dnd 的 liftFrom、liftTo，界面换成钟点）。
   * 这是公开的概率表里的一条，线索手册做出来以前先写在任务单上（2026-12-10 用户定）。
   */
  readonly liftWindow: (from: string, to: string) => string;
  readonly lifted: string;
  readonly mess: (mess: string, minutes: number) => string;
  readonly workDone: (done: number, total: number) => string;
  readonly done: (clock: string) => string;
  /**
   * 一间房的完整说明，平面图上鼠标停在房间方块上时显示。facts 是排好的已知信息；
   * description 是开门看到的房间描述，没开过门（或者没有描述）为 null。
   */
  readonly summary: (
    room: RoomId,
    kind: string,
    clue: string,
    facts: readonly string[],
    description: string | null,
  ) => string;
  /** 能点的房号按钮的无障碍名称：点了预览去这间房打扫。 */
  readonly pick: (room: RoomId) => string;
}

/** 布草车。 */
export interface CartText {
  readonly title: string;
  readonly count: (left: number, capacity: number) => string;
  /** 无障碍名称：格子本身不读出来，用这一句代替。 */
  readonly label: (left: number, capacity: number) => string;
  /** 预览时高亮的格子的提示文字：这一步要用掉几份，或者补货补回几份。 */
  readonly use: (count: number) => string;
  readonly refill: (count: number) => string;
}
