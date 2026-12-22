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
import type { NoteDeed, NoteId } from './notes';

/** 一种语言：界面文字（含房间描述），加上写进 <html lang> 的语言标签。 */
export interface LanguagePack {
  /** <html lang> 的语言标签，中文是 zh-CN。 */
  readonly htmlLang: string;
  readonly ui: UiText;
}

/** 一条房间描述或者一张留言卡的正文。draft 为 true 的是草稿，以后逐条改写（界面不读这个标记）。 */
export interface DescriptionText {
  readonly text: string;
  readonly draft: boolean;
}

/** 一种语言的全部界面文字。 */
export interface UiText {
  /** 游戏名，主界面顶上。 */
  readonly title: string;
  /**
   * 主界面页头下面常驻的一句：目标和计分。clock 是今天要赶的那班车；vipLate、rushLate、unfinished 是 params.penalties 里
   * 贵宾超时、前台催房超时、收工时没做完的每间罚多少分钟。
   */
  readonly goal: (clock: string, vipLate: number, rushLate: number, unfinished: number) => string;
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
  readonly events: EventsText;
  readonly link: LinkText;
  readonly challenge: ChallengeText;
  readonly shortcuts: ShortcutsText;
  /** 页头的声音开关，按现在开没开写。 */
  readonly sound: { readonly on: string; readonly off: string };
  readonly bus: BusText;
  readonly settlement: SettlementText;
  readonly replay: ReplayText;
  readonly card: CardText;
  readonly compare: CompareText;
  readonly records: RecordsText;
  readonly home: HomeText;
  readonly guide: GuideText;
  /** 房间描述的正文，按描述目录（descriptions.ts）的编号，开门以后在任务单、平面图的提示文字和动作栏里显示。 */
  readonly descriptions: Readonly<Record<DescriptionId, DescriptionText>>;
  readonly note: NoteUiText;
  /** 留言卡的正文，按目录（notes.ts）的编号。 */
  readonly notes: Readonly<Record<NoteId, DescriptionText>>;
}

/** 页头的复制链接（docs/DESIGN.md 技术架构的"网址"）。 */
export interface LinkText {
  /** 按钮上的字。 */
  readonly copy: string;
  /** 按钮旁边那一行：复制成功、复制失败。平常是空的，不用文字。 */
  readonly copied: string;
  readonly copyFailed: string;
}

/**
 * 结算页的复制挑战（docs/DESIGN.md 技术架构的"本机成绩"）：按钮的字和复制以后那一行提示同 link（和复制链接共用那一行，
 * 后点的那个说了算），再加复制出去的那段话。
 */
export interface ChallengeText extends LinkText {
  /**
   * 赶车的半句，放在复制出去的话的开头：clock 是要赶的那班车，没赶上另写差几分钟。对方那张考勤卡的松紧可能不一样，打开同一班
   * 要赶的就可能是另一班车，所以要写明。
   */
  readonly bus: {
    readonly caught: (clock: string) => string;
    readonly missed: (clock: string, minutes: number) => string;
    readonly violation: (clock: string) => string;
    readonly failed: (clock: string) => string;
  };
  /**
   * 复制出去的一段话加链接。tier 是档名；bus 是赶车的半句（上面那几种之一）；finish 是你的等效下班时间（钟点）；rating 是
   * 几颗星（"二星"），记了违规的是"违规，不计星"；veteran、oracle 是和老手、全知比的半句，由界面拼好（同结算页的"比老手早
   * 12 分钟""离全知还差 30 分钟"）；play 是这是你第几次玩完这一班，大于 1 是练习，要写明；href 是这一班的链接（只带 seed 和
   * tier），放在最后。
   */
  readonly text: (
    tier: string,
    bus: string,
    finish: string,
    rating: string,
    veteran: string,
    oracle: string,
    play: number,
    href: string,
  ) => string;
  /** 这一次判负了（没有成绩）：tier、bus、play、href 同 text。 */
  readonly failedText: (tier: string, bus: string, play: number, href: string) => string;
}

/** 键盘的快捷键（src/ui/shortcuts.ts）：正在预览时 Enter 确认、Esc 取消。写在动作栏确认、取消按钮的提示文字（title）里。 */
export interface ShortcutsText {
  readonly confirm: string;
  readonly cancel: string;
}

/** 句子里有一个大字的数：数前面、后面各写什么。 */
export interface AroundNumber {
  readonly before: string;
  readonly after: string;
}

/**
 * 主界面贴顶的那一条（src/ui/BusBar.tsx）：大字写余量，小字写把握。clock 是今天要赶的那班车；今天那班定了以后改说别的一班，
 * next 是那一班。tenths 是几成把握，1 到 9（lost 的那一班可以是 10，稳了）。
 */
export interface BusBarText {
  /** 这一条的无障碍名称。 */
  readonly label: string;
  /** 今天那班定了以后，大字前面写说的是哪一班（窄屏上不写，小字里有）。 */
  readonly towards: (clock: string) => string;
  /** 余量：还有几分钟，一分钟都没有了，照预想要晚几分钟。 */
  readonly spare: AroundNumber;
  readonly exact: string;
  readonly short: AroundNumber;
  /** 刚才这一步余量多了（正数）、少了（负数）几分钟：写在带正负号的数前面的字，和提示文字。 */
  readonly change: string;
  readonly changeTitle: (minutes: number) => string;
  /** 小字：今天那班还说不准；稳了（safeNext 是前面还有一班说不准的）；赶不上了，往后看哪一班。 */
  readonly open: (clock: string, tenths: number) => string;
  readonly safe: (clock: string) => string;
  readonly safeNext: (clock: string, next: string, tenths: number) => string;
  readonly lost: (clock: string, next: string, tenths: number) => string;
  /** 违规了：写在大字的位置，不写余量和把握。 */
  readonly violation: string;
  /**
   * 大字的提示文字，"最早"是怎么加出来的：now 是现在，items 是加的几项（下面几句，是 0 的不写），clock 是最早几点。wait 是等
   * 客人，或者有房间做不完、等到 17:00 才许收工。
   */
  readonly sum: (now: string, items: readonly string[], clock: string) => string;
  readonly items: Readonly<
    Record<'clean' | 'walk' | 'rest' | 'restock' | 'back' | 'wait' | 'fine', (minutes: number) => string>
  >;
}

/** 每班赶一班车（docs/DESIGN.md 的"成败"）的文字。clock 都是钟点。 */
export interface BusText {
  readonly bar: BusBarText;
  /**
   * 结算页最上面的章：盖的字，按赶上、没赶上、违规、判负。章的前面写等效下班时间（判负的没有），后面跟一句：正好踩着点、
   * 早了几班、车几分钟前开走了、违规和判负的不算赶上；一般的赶上后面不跟。
   */
  readonly stamp: Readonly<Record<'caught' | 'missed' | 'violation' | 'failed', string>>;
  readonly caughtJust: string;
  readonly caughtEarly: (buses: number) => string;
  readonly missedBy: (minutes: number) => string;
  readonly violationNote: string;
  readonly failedNote: string;
  /** 章下面一句：今天要赶的是几点的车。 */
  readonly line: (clock: string) => string;
  /** 接着一句，老手赶没赶上：finish 是它的等效下班时间，alike 是和你一样（都赶上或者都没赶上）。 */
  readonly veteran: (finish: string, caught: boolean, alike: boolean) => string;
  /** 定成败的那扇门（src/ui/door.ts）。tenths 是几成把握：0 是赶不上了，10 是稳了。 */
  readonly door: {
    /** 牌子上，房号、房型和线索后面的一句。 */
    readonly stake: string;
    /** 牌子右上角：每一档下面写的几成是什么。clock 是今天要赶的车。 */
    readonly legend: (clock: string) => string;
    /** 门还没开时动作栏里的一句。 */
    readonly knocking: (room: RoomId) => string;
    /** 牌子上每一档下面的把握。 */
    readonly chance: (tenths: number) => string;
    /** 揭晓以后动作栏里的一句：mess 是脏乱档位，minutes 是打扫的分钟数，others 是另外两档各还有几成（otherwise 各一句）。 */
    readonly told: (mess: string, minutes: number, others: readonly string[]) => string;
    readonly otherwise: (mess: string, tenths: number) => string;
  };
}

/**
 * 结算页（docs/DESIGN.md 的屏幕清单）：班次结束以后，你、老手、新手和全知的成绩，星级，离全知还差多少（遗憾值），事后看，
 * 加上回放和轨迹图。判负、违规和事后看里事件的说法是事件进界面时加的（阶段 2 事件一项的第三步）。钟点由界面用 clock.ts 换好
 * 再传进来；"你""老手"这些字由界面从这一节取了再传进句子（who、rival）。
 */
export interface SettlementText {
  /** 页头的"结算"。 */
  readonly title: string;
  /** 班次结束后主界面动作栏里去结算页的按钮；结算页回到主界面的按钮。 */
  readonly open: string;
  readonly back: string;
  /**
   * 每一边的名字：成绩表的列名，对手切换的按钮，图例和提示文字里的"谁"。last 是上一局的你（同一个种子重玩过才有），只当
   * 对手，不进成绩表。
   */
  readonly you: string;
  readonly last: string;
  readonly veteran: string;
  readonly novice: string;
  readonly oracle: string;
  /** 和 who（老手、新手……）比：早、晚多少分钟，一样。minutes 不是负数。 */
  readonly ahead: (who: string, minutes: number) => string;
  readonly behind: (who: string, minutes: number) => string;
  readonly even: (who: string) => string;
  /** 罚过时的班次，章下面一句：returned 是还完车的钟点，penalty 是一共罚几分钟，finish 是等效下班时间（钟点）。 */
  readonly penalised: (returned: string, penalty: number, finish: string) => string;
  /**
   * 星级（settlement.ts 的 StarRating）写成一句：stars 是几颗星的说法；why 是凭什么，三星是 threeStarWhy（limit 是
   * params.stars.threeStarRegret），别的是和老手、新手比的那一句。nextStar 是再早几分钟就多一颗。违规的不计星，写 noStars。
   */
  readonly stars: Readonly<Record<0 | 1 | 2 | 3, string>>;
  readonly rating: (stars: string, why: string) => string;
  readonly threeStarWhy: (limit: number) => string;
  readonly nextStar: (minutes: number, stars: string) => string;
  readonly noStars: string;
  /**
   * 遗憾值（你的等效下班时间减全知的）：比全知晚几分钟、一样、比全知还早几分钟（全知是近似的）。minutes 不是负数。
   */
  readonly regretBehind: (minutes: number) => string;
  readonly regretEven: string;
  readonly regretAhead: (minutes: number) => string;
  /**
   * 两本账（docs/DESIGN.md 的"不知情的代价"）连成一段：regret 是上面三句里的一句，price 是老手离全知差几分钟，versus 是你
   * 和老手比的那一句。also 是你自己也离全知差着，老手才说得上"也要差"；luck 是你比老手早（两边的运气都在里面，要说一声）。
   */
  readonly accounts: (regret: string, price: number, versus: string, more: { also: boolean; luck: boolean }) => string;
  /**
   * 违规的班次（照常计分、照常比）：两本账下面一句，列出每一次违规。violation 按事件各一句（clock 是那次回应的钟点，room 是
   * 哪间房，saved 是比按规矩做省了几分钟；有人请你开门的那一种选了就判负，不会走到这里，为了每种事件都有写法），violations
   * 把它们连成一句。0 分钟的违规选项让你显得早，这一句让人看得出早在哪儿。
   */
  readonly violation: {
    readonly lostProperty: (clock: string, room: RoomId, saved: number) => string;
    readonly impostor: (clock: string, room: RoomId, saved: number) => string;
  };
  readonly violations: (items: readonly string[]) => string;
  /**
   * 判负的班次（没有成绩）：章下面一句写原因（failure：clock 是帮人开门那次回应的钟点，room 是刚做完、站在门口的那间）；
   * 再下面一句是三个对手照常的等效下班时间（钟点）。不写早晚、星级和遗憾值，没有事后看。
   */
  readonly failure: (clock: string, room: RoomId) => string;
  readonly failedHeadline: (veteran: string, novice: string, oracle: string) => string;
  /** 成绩表下面一句：等效下班时间怎么算。 */
  readonly formula: string;
  /** 默认收起的"三个对手"：那一块的标题，老手、新手、全知各是谁（全知事先知道全部真相，成绩是搜出来的近似最好）。 */
  readonly rivalsTitle: string;
  readonly veteranAbout: string;
  readonly noviceAbout: string;
  readonly oracleAbout: string;
  /** 成绩表的标题（表格的 caption）。 */
  readonly tableLabel: string;
  /** 成绩表的行：还完车的时刻；强制下班时那一格后面的说明，hardStop 是 17:00。 */
  readonly returned: string;
  readonly forced: (hardStop: string) => string;
  /** 罚时的三类，按引擎 Score.penalties 的键，漏写一类过不了类型检查。 */
  readonly penaltyKind: Readonly<Record<keyof Score['penalties'], string>>;
  /**
   * 一类罚时的一格分两行：第一行这一类一共罚多少分钟，第二行罚在哪几间（按 world.rooms 的顺序）。四列的表一列很窄
   * （手机上不到 60 像素），写成一句会在括号和逗号中间硬拆，所以分开，也不写间数（房号数一数就是）。
   */
  readonly penalty: (minutes: number) => string;
  readonly penaltyRooms: (rooms: readonly RoomId[]) => string;
  /** 这一类没罚过的那一格。 */
  readonly noPenalty: string;
  /** 谁都没有罚时的时候，只列一行罚时，行头是它。 */
  readonly penalties: string;
  /** 有没做完的房间时，表下的说明：请勿打扰房按真相算。 */
  readonly unfinishedNote: string;
  /** 你没做、到你收工时还挂着请勿打扰的房间（按 world.rooms 的顺序）：不算没做完。有这样的房间时写在表下。 */
  readonly hungNote: (rooms: readonly RoomId[]) => string;
  readonly equivalentFinish: string;
  readonly walked: string;
  /** 步行那一格：多少分钟。 */
  readonly minutes: (minutes: number) => string;
  /** 判负的班次里你那一列：还完车和等效下班时间两格写 failedCell，罚时的格子写 noScore，步行照常写。 */
  readonly failedCell: string;
  readonly noScore: string;
  /**
   * 事后看那一块（src/ui/HindsightBlock.tsx，docs/DESIGN.md 的"事后看"）：标题；还没算好时的那一句；算好以后，列出亏得最多的
   * 几步之前的开头那一句（含运气）。
   */
  readonly hindsightTitle: string;
  readonly pending: string;
  /** 事后看算的时候抛了错（引擎或全知有毛病）：那一块写这一句，不再一直写"正在算"。 */
  readonly hindsightFailed: string;
  readonly hindsightIntro: string;
  /** 列出的一步的第一行：clock 是这一步开始的钟点，did 是 did 那一组里的一句，loss 是亏的分钟数（大于 0）。 */
  readonly moment: (clock: string, did: string, loss: number) => string;
  /**
   * 你这一步做了什么，按动作（打扫按结果）：去做哪间；做到 17:00 停下、没做完（hardStop 是 17:00）；做到一半客人回来了；
   * 敲门被拒、听到淋浴声（列出的几步里没有这两种，它们单列，这两句是为了每种结果都有写法）；加送毛巾以后车里的布草不够、
   * 来不及在 17:00 前敲门，没进门；回去补货；打给主管；去休息；等到几点（until 是连着几次等待结束的钟点）；收工还车；
   * 回应事件，按事件和选的是哪一种：失物（room 是捡到它的房间，valuable 是贵重物品，按规矩还要打电话报失）装袋登记、不管；
   * 有人请你开门（room 是刚做完、站在门口的那间）请对方用自己的房卡、帮对方开门。
   */
  readonly did: {
    readonly cleaned: (room: RoomId) => string;
    readonly interrupted: (room: RoomId, hardStop: string) => string;
    readonly guestBack: (room: RoomId) => string;
    readonly knocked: (room: RoomId) => string;
    readonly shower: (room: RoomId) => string;
    readonly linenShort: (room: RoomId) => string;
    readonly tooLate: (room: RoomId, hardStop: string) => string;
    readonly restock: string;
    readonly call: string;
    readonly break: string;
    readonly wait: (until: string) => string;
    readonly finish: string;
    readonly lostRegister: (room: RoomId, valuable: boolean) => string;
    readonly lostIgnore: (room: RoomId) => string;
    readonly impostorRefuse: (room: RoomId) => string;
    readonly impostorOpen: (room: RoomId) => string;
  };
  /**
   * 第二行，全知在这一步开头那时的打算：马上做（adviceNow），或者先等到几点再做（adviceLater，clock 是钟点）。
   * plan 是 would 那一组里的一句；then 是打算不是打扫（补货、打电话、休息、回应事件）时它接着去做的那一间，打算本身是
   * 打扫、收工还车，或者计划里没有打扫时为 null。
   */
  readonly adviceNow: (plan: string, then: RoomId | null) => string;
  readonly adviceLater: (clock: string, plan: string, then: RoomId | null) => string;
  /**
   * 全知的打算，按动作：去做哪间、补货、打给主管、去休息、收工还车；回应事件时总是按规矩的那一种：失物装袋登记（valuable
   * 是贵重物品，还要打电话报失），有人请你开门就请对方用自己的房卡。全知的打算不会是等待，也不会违规。
   */
  readonly would: {
    readonly service: (room: RoomId) => string;
    readonly restock: string;
    readonly call: string;
    readonly break: string;
    readonly finish: string;
    readonly lostRegister: (valuable: boolean) => string;
    readonly impostorRefuse: string;
  };
  /**
   * 单列的白跑（敲门被拒、听到淋浴声）的一句：每一次是 refusal 或 showerTrip（clock 是这一步开始、也就是出发去那间的钟点，
   * 和列出的几步一样；轨迹图上叉的提示文字写的是到门口的钟点；loss 是亏的分钟数，可以是 0），refusals 把它们按时刻连成
   * 一句，写明这是碰运气；shower 是里面有听到淋浴声的（说法换成"白跑"）。
   */
  readonly refusal: (clock: string, room: RoomId, loss: number) => string;
  readonly showerTrip: (clock: string, room: RoomId, loss: number) => string;
  readonly refusals: (items: readonly string[], shower: boolean) => string;
  /** 一步都没亏、也没有单列的白跑时的那一句。 */
  readonly nothingToBlame: string;
  /**
   * 事后看那一块最后一句，这一班房里多乱（settlement.ts 的 MessLuck，实际打扫的分钟数减按线索估的，四舍五入）：比估的乱
   * 多打扫几分钟、比估的整洁少打扫几分钟、差不多。minutes 是正数。界线在 src/ui/format.ts 的 MESS_LUCK_SLACK。
   */
  readonly messier: (minutes: number) => string;
  readonly tidier: (minutes: number) => string;
  readonly messAsUsual: string;
  /**
   * 轨迹图的标题；无障碍名称，跟着显示哪几条线（两条都看、只看你、只看对手，rival 是对手的名字）；对手切换那一组的名字
   * （也写在按钮前面）；显示切换那一组的无障碍名称和三个按钮（只看对手的那个，who 是对手的名字）。
   */
  readonly routeTitle: string;
  readonly routeLabel: {
    readonly both: (rival: string) => string;
    readonly you: string;
    readonly rival: (rival: string) => string;
  };
  readonly rivalLabel: string;
  readonly shownLabel: string;
  readonly shownBoth: string;
  readonly shownYou: string;
  readonly shownRival: (who: string) => string;
  /**
   * 图例：一条线（who 是你或者对手的名字）；做完的结，数字是第几间做完的；到下班也没做完的虚线圈；白跑的叉（causes 是图上
   * 画了的几种原因，取自 crossCause，按敲门被拒、听到淋浴声、布草不够、来不及敲门的顺序）；等待。
   */
  readonly line: (who: string) => string;
  readonly knot: string;
  readonly unfinished: string;
  readonly cross: (causes: readonly string[]) => string;
  readonly crossCause: {
    readonly knockRefused: string;
    readonly showerNoise: string;
    readonly linenShort: string;
    readonly hardStop: string;
  };
  readonly wait: string;
  /**
   * 记号的提示文字（鼠标停在上面时显示）。from、to、clock 是钟点。结：做完的（knotTitle），做到一半停下、后来回来接着做完的
   * （resumedTitle，from 是回来的那一次到门口的钟点），到下班也没做完的（unfinishedTitle，from、to 是最后一次开门到停下，
   * resumed 是那一次是回来接着做的）。叉按原因各一句（clock 是到门口的钟点；来不及敲门的那一句，hardStop 是 17:00）。
   */
  readonly knotTitle: (who: string, room: RoomId, from: string, to: string) => string;
  readonly resumedTitle: (who: string, room: RoomId, from: string, to: string) => string;
  readonly unfinishedTitle: (who: string, room: RoomId, from: string, to: string, resumed: boolean) => string;
  readonly crossTitle: {
    readonly knockRefused: (who: string, room: RoomId, clock: string) => string;
    readonly showerNoise: (who: string, room: RoomId, clock: string) => string;
    readonly linenShort: (who: string, room: RoomId, clock: string) => string;
    readonly hardStop: (who: string, room: RoomId, clock: string, hardStop: string) => string;
  };
  readonly waitTitle: (who: string, minutes: number) => string;
  /** 轨迹图一角的章（docs/DESIGN.md 的"违规和判负"）：违规的班次、判负的班次。 */
  readonly stamp: {
    readonly violation: string;
    readonly failed: string;
  };
  /** 再玩这一局（同一个种子和难度档）、再来一班（新的种子）、回首页（在那里换难度）。复制链接的字在 link 那一节。 */
  readonly replay: string;
  /** 再来一班；nextShift 是下一班已经挑好时的写法，带上它要赶的车。 */
  readonly newShift: string;
  readonly nextShift: (clock: string) => string;
  readonly home: string;
}

/**
 * 下班那一刻的回放（src/ui/replay.ts）：你和对手同时开工，照同一个钟走完一天。who 都是名字："你"或者对手的名字
 * （settlement 那一节的 last、veteran、novice、oracle）。
 */
export interface ReplayText {
  readonly title: string;
  /** 回放那张图的无障碍名称。 */
  readonly mapLabel: (rival: string) => string;
  /** 一边做完几间，写在它那一行的后面；下班以后换成钟点。 */
  readonly rooms: (count: number) => string;
  /** 图上贵宾房写的一行（clock 是时限）；时限到了还没做完，罚几分钟。 */
  readonly vip: (clock: string) => string;
  readonly fine: (minutes: number) => string;
  /** 两边比的那一句：同时开工；多做完几间、少做完几间、一样多；一边下班了，另一边还没有。 */
  readonly together: string;
  readonly ahead: (rival: string, rooms: number) => string;
  readonly behind: (rival: string, rooms: number) => string;
  readonly level: string;
  readonly youBack: (rival: string) => string;
  readonly rivalBack: (rival: string) => string;
  /** 跳到结尾；再放一遍；拖到任意时刻的那根条；拖着看的时候回到整天的轨迹图。 */
  readonly skip: string;
  readonly again: string;
  readonly scrub: string;
  readonly whole: string;
  /** 走到哪儿说的话（replay.ts 的 ReplayLine），deed 取自 deed 那一组。 */
  readonly line: {
    readonly start: (you: string, rivalName: string, rival: string | null) => string;
    readonly split: (you: string, rivalName: string, rival: string) => string;
    /** 赶在时限前做完：spare 是早了几分钟，close 是很险（replay.ts 的 BARELY）。 */
    readonly onTime: (who: string, room: RoomId, kind: 'vip' | 'rush', spare: number, close: boolean) => string;
    readonly late: (who: string, room: RoomId, kind: 'vip' | 'rush', minutes: number) => string;
    readonly ahead: (who: string) => string;
    readonly level: (who: string) => string;
    /** 离今天那班车（clock）还有几分钟，你还剩几间；车开走了，你还没还完车。 */
    readonly bus: (clock: string, spare: number, left: number) => string;
    readonly gone: string;
    /** 白跑一趟：敲门被拒；到了门口听到淋浴声，没敲门。 */
    readonly wasted: Readonly<Record<'knockRefused' | 'showerNoise', (who: string, room: RoomId) => string>>;
    readonly waited: (who: string, minutes: number) => string;
    readonly last: (who: string, also: boolean) => string;
    /** 两边同一分钟做完了各自的最后一间。 */
    readonly lastTogether: string;
  };
  /** 两边都没赶上时限时的"谁"。 */
  readonly both: string;
  /** 一步做什么，接在"先""你"这些后面。 */
  readonly deed: {
    readonly service: (room: RoomId) => string;
    readonly restock: string;
    readonly call: string;
    readonly break: string;
    readonly wait: string;
    readonly finish: string;
  };
}

/** 考勤卡（src/ui/card.ts）：五班一张，赶上三班就过。 */
export interface CardText {
  readonly title: string;
  /** 规则一句：rounds 班里赶上 need 班就过；tenths 是这张卡要赶的车，十次里至少几次赶得上。 */
  readonly rule: (rounds: number, need: number, tenths: number) => string;
  /** 表的四列：第几班、要赶、下班、结果。 */
  readonly shift: string;
  readonly bus: string;
  readonly finish: string;
  readonly result: string;
  /** 第几班（从 1 数）。 */
  readonly nth: (index: number) => string;
  /** 一班的结果：赶上、早几班、差几分钟、违规、判负。 */
  readonly caught: string;
  readonly early: (buses: number) => string;
  readonly missedBy: (minutes: number) => string;
  readonly violation: string;
  readonly failed: string;
  /** 下一班那一行，下班那一格写的。 */
  readonly next: string;
  /**
   * 表下一句：caught 班赶上，missed 班没赶上。卡还没定时按差几班说；过了、没过各一句，next 是下一张赶得紧一点（tighter）、
   * 松一点（looser）还是照旧（same）。
   */
  readonly tally: (caught: number, missed: number, need: number) => string;
  readonly passed: (caught: number, missed: number, next: 'tighter' | 'looser' | 'same') => string;
  readonly lost: (caught: number, missed: number, next: 'tighter' | 'looser' | 'same') => string;
  /** 重玩同一班是练习，不打卡。 */
  readonly practice: string;
}

/** 客人的留言卡（src/ui/notes.ts）：标题、落款和下面写明为哪件事的一句。 */
export interface NoteUiText {
  readonly title: string;
  /** 落款：哪一间房，哪一层的客人，前台，工程部。 */
  readonly from: {
    readonly room: (room: RoomId) => string;
    readonly floor: (floor: number) => string;
    readonly desk: string;
    readonly engineering: string;
  };
  readonly why: NoteWhyText;
}

/** 为哪件事收到的，一件事一句：花了几分钟（没管失物的是省了几分钟），或者几点做完的、时限是几点。 */
export interface NoteWhyText extends Record<
  Exclude<NoteDeed, 'towels' | 'impostor' | 'askedLater' | 'shower' | 'vip' | 'rush'>,
  (room: RoomId, minutes: number) => string
> {
  readonly towels: (floor: number, minutes: number) => string;
  readonly impostor: (minutes: number) => string;
  readonly askedLater: (room: RoomId, doneAt: string) => string;
  readonly shower: (room: RoomId, doneAt: string) => string;
  readonly vip: (room: RoomId, deadline: string, doneAt: string) => string;
  readonly rush: (room: RoomId, deadline: string, doneAt: string) => string;
}

/** 和上一局比（src/ui/compare.ts）：同一个种子重玩，两局差的分钟落在哪几项，从哪一步起不一样。 */
export interface CompareText {
  readonly title: string;
  /** 比上一局早（early）或者晚几分钟；两局一样早时的开头；一步都没改时只写这一句。 */
  readonly versus: (early: boolean, minutes: number) => string;
  readonly even: string;
  readonly same: string;
  /** 差在哪几项：每一项是 more 或 less，parts 连起来。 */
  readonly parts: (items: readonly string[]) => string;
  readonly more: (part: string, minutes: number) => string;
  readonly less: (part: string, minutes: number) => string;
  readonly part: Readonly<
    Record<'walk' | 'clean' | 'wait' | 'call' | 'restock' | 'break' | 'wasted' | 'events' | 'finish' | 'penalties', string>
  >;
  /**
   * 从第几步起不一样：step 从 1 数，clock 是那一步开始的钟点（两局相同），last、now 是上一局、这一局那一步做的事：
   * replay.deed 那一组，加上等几分钟、按没按规矩回应事件。
   */
  readonly split: (step: number, clock: string, last: string, now: string) => string;
  readonly waited: (minutes: number) => string;
  readonly respond: (proper: boolean) => string;
}

/**
 * 本机成绩（docs/DESIGN.md 技术架构的"本机成绩"，src/ui/records.ts）：结算页"你的记录"那一块，和首页的上次成绩。
 * 钟点由界面用 clock.ts 换好再传进来；play、plays 是第几次、玩完了几次，minutes 是正的分钟数。违规和判负是事件进界面时
 * 加的（违规的一次照常记、不算最好的一次；判负的一次没有成绩，也算玩过）。
 */
export interface RecordsText {
  /** 结算页那一块的标题。 */
  readonly title: string;
  /** 第一次玩完这一班：这次算数，再玩算练习。 */
  readonly firstPlay: string;
  /** 第一次玩完，但以前在旧版本（规则、参数或生成改过以前）玩过这一班：那时的成绩不拿来比，这次算数，再玩算练习。 */
  readonly staleFirst: string;
  /** 第一次玩完就判负了：这一班的第一次算判负，再玩算练习；以前在旧版本玩过这一班的那一种（那时的成绩不拿来比）。 */
  readonly firstFailed: string;
  readonly staleFirstFailed: string;
  /**
   * 一次成绩的说法，接在"算数的是第一次，""第一次""上次"这些后面：有成绩的写等效下班时间（finish 是钟点），记了违规的
   * 另外写明，判负的写判负了。
   */
  readonly playScored: (finish: string) => string;
  readonly playViolation: (finish: string) => string;
  readonly playFailed: string;
  /** 第 play 次玩完（大于 1）：算练习；算数的第一次怎么样（first 是 playScored 那三种说法之一）。 */
  readonly practice: (play: number, first: string) => string;
  /** 这一次判负了；这一次记了违规，不算最好的一次（第一次也写）。 */
  readonly thisFailed: string;
  readonly thisViolation: string;
  /** 练习时这一次有成绩、没违规，以前的几次却都判负或者违规了：这一次是这一班最好的一次。 */
  readonly firstBest: string;
  /**
   * 练习时和这一次以前最好的一次（best 是它的等效下班时间，bestPlay 是第几次）比：比它早 minutes 分钟，是新的最好；
   * 一样；比它晚 minutes 分钟。
   */
  readonly newBest: (best: string, bestPlay: number, minutes: number) => string;
  readonly tieBest: (best: string, bestPlay: number) => string;
  readonly belowBest: (best: string, bestPlay: number, minutes: number) => string;
  /** 最后一句：成绩只存在这个浏览器里；这次没能存下（没有存储、读不出、写不进）。首页的上次成绩下面也用这两句。 */
  readonly local: string;
  readonly notSaved: string;
  /**
   * 首页的上次成绩。这一班你玩过：plays 次，第一次怎么样 first（playScored 那三种说法之一），最好的一次的等效下班时间 best
   * （plays 为 1 时不用写；一次有成绩、没违规的都没有时为 null）；只在旧版本玩过这一班：那时的成绩不拿来比，不写；
   * 没玩过这一班：上次玩完的那一班是 tier 档，last 是那一次怎么样（playScored 或 playViolation），novice、oracle 是和
   * 新手、全知比的半句（"比新手早 12 分钟""离全知还差 30 分钟"）；那一次判负了的写 homeLastFailed。
   */
  readonly homeShift: (plays: number, first: string, best: string | null) => string;
  readonly homeStale: string;
  readonly homeLast: (tier: string, last: string, novice: string, oracle: string) => string;
  readonly homeLastFailed: (tier: string) => string;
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
    readonly clockOut: RuleText<[clock: string]>;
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
  /** 上次成绩下面的考勤卡：tally 是 card 一节的几比几那一句。 */
  readonly card: (tally: string) => string;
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
  readonly bus: string;
  readonly hardStop: string;
  /** 竖的时间表里延迟退房、要赶的车那两条：比小旗上的字长，说清是客人走、是今天的车。 */
  readonly lateCheckoutLong: string;
  readonly busLong: string;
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
  /** 其余的规矩，按这个顺序排。赶车：every 是几分钟一班，考勤卡 rounds 班里赶上 need 班就过。 */
  readonly catching: RuleText<[every: number, rounds: number, need: number]>;
  /** 时间轴上面那一条的两样：还经得起耽误几分钟、十次里有几次赶得上，各是怎么算的（slack.ts、odds.ts）。 */
  readonly spare: RuleText<[]>;
  readonly cleaning: RuleText<[]>;
  /** capacity 是车上最多几份，restockMinutes 是补一次货几分钟。 */
  readonly linen: RuleText<[capacity: number, restockMinutes: number]>;
  /** liftMinutes 是坐一趟电梯几分钟。 */
  readonly walking: RuleText<[liftMinutes: number]>;
  /** floor 是服务间在几楼。 */
  readonly servicePoint: RuleText<[floor: number]>;
  /** 班次里会有意外，发生了才知道；要你选的两种（失物、有人请你开门），抢快的那个记违规或者判负。 */
  readonly events: RuleText<[]>;
  /** vipLate、rushLate、unfinished 是贵宾房超时、前台催房超时、收工时没做完的每间罚几分钟。 */
  readonly score: RuleText<[vipLate: number, rushLate: number, unfinished: number]>;
  /** 预览按不出意外算。 */
  readonly previews: RuleText<[]>;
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
  /**
   * 同上，上一个动作打扫做完一间贵宾房、赶上了时限：deadline 是时限的钟点，early 是比时限早几分钟（正好在时限做完是 0）。
   * 写在开门看到那一句后面。
   */
  readonly vipInTime: (room: RoomId, deadline: string, early: number) => string;
  /**
   * 同上，上一个动作打扫做完了最后一间能做的房间：total 是房间总数；剩下没做的都是还不知道摘牌的请勿打扰房，unsure 是
   * 说不准是不是已经摘了的，forGood 是今天不会摘牌了的（都按 view.rooms 的顺序，两份都空就是全做完了）；back 是接在
   * 后面的半句（backNow、backForced 或 breakFirst），没有为 null。
   */
  readonly doneAll: (total: number, unsure: readonly RoomId[], forGood: readonly RoomId[], back: string | null) => string;
  /** doneAll 的后半句：现在收工的话，走回服务间 walk 分钟，end 还完车（收工还车预览的计划）。 */
  readonly backNow: (walk: number, end: string) => string;
  /** doneAll 的后半句，17:00 以后只能收工时：走回服务间 walk 分钟，end 还完车。 */
  readonly backForced: (walk: number, end: string) => string;
  /** doneAll 的后半句：还没休息，收不了工。 */
  readonly breakFirst: string;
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

/**
 * 事件（docs/DESIGN.md 的"事件"，阶段 2）：动作栏里要回应的事件（说明、两个选项、选了以后的预览），这一步里发生的事件
 * 写成的结果句（src/ui/rooms.ts 的 resultKinds），回应以后的结果句，判负以后动作栏的那一句。钟点由界面用 clock.ts 换好
 * 再传进来；分钟数取自弹出的事件的选项和日志里的记录，份数和时限取自日志、View 和 params，这里不写数字。
 */
export interface EventsText {
  /** 要回应的事件那一块的无障碍名称；两个选项那一组的无障碍名称。 */
  readonly promptLabel: string;
  readonly optionsLabel: string;
  /**
   * 事件的说明，两三句：clock 是弹出的时刻，room 是在哪间房（失物：刚做完、捡到它的退房房；有人请你开门：刚做完、站在门口的
   * 那间）。失物分贵重的和不贵重的，贵重的按规矩还要打给主管报失物。
   */
  readonly lostProperty: (room: RoomId, clock: string) => string;
  readonly valuableLostProperty: (room: RoomId, clock: string) => string;
  readonly impostor: (room: RoomId, clock: string) => string;
  /** 同一步弹出了不止一件，后面还排着 count 件。 */
  readonly more: (count: number) => string;
  /**
   * 选项按钮上的字：做法和分钟数（选项的 minutes）。失物：装袋登记，贵重的还要打给主管报失物（report），不管它；
   * 有人请你开门：请对方用自己的房卡，帮对方开门。帮对方开门不写分钟数：一按班次就结束了，"0 分钟"像是在说它省时间。
   * 也是选了以后预览的标题。
   */
  readonly register: (minutes: number) => string;
  readonly report: (minutes: number) => string;
  readonly ignore: (minutes: number) => string;
  readonly refuse: (minutes: number) => string;
  readonly open: string;
  /** 预览的标题，不知道是哪件事的哪个选项时（只有动作本身）用它。 */
  readonly respondTitle: string;
  /**
   * 选了一个选项以后的预览：几点登记完；贵重的几点报完，这通电话只报失物、不问房态；几点说完。抢快的那个写后果：
   * 记违规（照常计分，结算页标出来），判负（班次立即结束，没有成绩），动作栏用醒目的样子写。
   */
  readonly registerPlan: (clock: string) => string;
  readonly reportPlan: (clock: string) => string;
  readonly refusePlan: (clock: string) => string;
  readonly violationPlan: string;
  readonly failPlan: string;
  /**
   * 这一步自己的那一句，换掉原来的说法：到门口听到淋浴声（clock 是到门口的时刻，comeBackAt 是几点以后再来）；
   * 打扫到一半客人回来、请你稍后再来（clock 是客人回来的时刻，workDone 是这间房已经做了几分钟）；加送毛巾以后布草不够
   * 这一间第一次开门要的份数（needed 是要几份，cart 是车里剩几份），或者来不及在 hardStop 前敲门，都没进门。
   */
  readonly shower: (room: RoomId, clock: string, comeBackAt: string) => string;
  readonly guestBack: (room: RoomId, clock: string, workDone: number, comeBackAt: string) => string;
  readonly linenShort: (room: RoomId, needed: number, cart: number) => string;
  readonly tooLate: (room: RoomId, hardStop: string) => string;
  /**
   * 回来接着做以前开过门的房间（开门看到只在第一次开门的那一步写）：几点做完；做到 hardStop 还没做完。
   */
  readonly resumed: (room: RoomId, clock: string) => string;
  readonly resumedCut: (room: RoomId, hardStop: string) => string;
  /**
   * 这一步里发生的事件，各一句：几点在哪个门口被叫住加送毛巾（rooms 是对着那个门位的房间，按 view.rooms 的顺序；minutes 是
   * 停了几分钟，given 是给出的份数，车里没有了是 0）；客人回来说请继续；前台催房（deadline 是时限的钟点）；报修花了几分钟。
   * 前台催房另有两种说法：催的时候正在做这一间，这一步做完了（rushDone，doneAt 是做完的钟点，inTime 是赶没赶上时限）；
   * 这一步结束时已经过了时限、还没做完（rushPassed，时限比一步短时才有）。
   */
  readonly towels: (clock: string, rooms: readonly RoomId[], minutes: number, given: number) => string;
  readonly guestStays: (room: RoomId, clock: string) => string;
  readonly rush: (room: RoomId, deadline: string) => string;
  readonly rushDone: (room: RoomId, deadline: string, doneAt: string, inTime: boolean) => string;
  readonly rushPassed: (room: RoomId, deadline: string) => string;
  readonly maintenance: (room: RoomId, minutes: number) => string;
  /** 回应以后的那一句：几点登记完失物（贵重的连同报给主管）；不管失物，记了违规；几点请对方用自己的房卡开门了。 */
  readonly registered: (clock: string) => string;
  readonly reported: (clock: string) => string;
  readonly ignored: string;
  readonly refusedImpostor: (clock: string) => string;
  /** 判负以后（结算页回到班次时）动作栏写的那一句，代替"几点还完车"：clock 是班次结束的时刻。 */
  readonly failed: (clock: string) => string;
}

/**
 * 按回来时间的原因各写一句（src/ui/rooms.ts 的 ComeBackCause）：敲门被拒（客人说的）、到门口听到淋浴声、打扫到一半客人回来
 * 说请稍后再来。三样都是"几点以后才能进"，只是说法不同。
 */
export interface ByComeBackCause<F> {
  readonly refused: F;
  readonly shower: F;
  readonly guestBack: F;
}

/** IllegalText 的键和引擎的编号正好相同：任何一边多出来的编号都会让这一行过不了类型检查。 */
type Exactly<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : false;
type MustBeTrue<T extends true> = T;
export type IllegalTextCoversEveryCode = MustBeTrue<Exactly<keyof IllegalText, IllegalReasonCode>>;

/** 时间轴（docs/DESIGN.md 的"主界面的四个部件"）。 */
export interface TimelineText {
  /** 整条时间轴的无障碍名称。 */
  readonly label: string;
  /** 现在几点：主界面那一条最左边大字的钟点，下面写着"现在"（BusBar.tsx）。 */
  readonly now: string;
  /** 余量那一段的提示文字：一点不耽误最早几点还完车。 */
  readonly earliest: (clock: string) => string;
  /** 浅色带的说明：从这时起可以开始休息（按到达服务间的时刻算）。 */
  readonly breakWindow: string;
  /** 14:30 那条线的说明：还没休息的话，从这里起只能休息。 */
  readonly breakLatest: string;
  /** 17:00 那个刻度下面的说明：强制下班时间。窄屏上不写。 */
  readonly hardStop: string;
  /** 今天要赶的那班车的提示文字；gone 是过了它的钟点，开走了。 */
  readonly busTitle: (clock: string, gone: boolean) => string;
  /** 已经休息过的那一段。 */
  readonly breakTaken: string;
  /** 小旗上房号后面的字：贵宾时限。窄屏上只留房号。 */
  readonly vip: string;
  /** 小旗上房号后面的字：前台催房的时限（阶段 2 的事件）。 */
  readonly rush: string;
  /** 小旗的提示文字，鼠标停在上面时显示。overdue 是已经赶不上或者做完时已经晚了。 */
  readonly vipTitle: (room: RoomId, clock: string, overdue: boolean) => string;
  readonly rushTitle: (room: RoomId, clock: string, overdue: boolean) => string;
  /** 回来时间那个小点的提示文字，按原因各一句（敲门被拒、听到淋浴声、客人回来）。 */
  readonly comeBackTitle: ByComeBackCause<(room: RoomId, clock: string) => string>;
  /** 预览动作时"现在"换成它：指针前方虚影的终点，最晚做完的时刻。 */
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
  /** 几点以后才能进，按原因各一句：客人说的（敲门被拒）、听到淋浴声、客人中途回来说的。 */
  readonly comeBack: ByComeBackCause<(clock: string) => string>;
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
  /** 做完的房间那一行里，做完时的事件：报修了；失物登记了；失物没管（记了违规）。 */
  readonly maintenance: string;
  readonly lostRegistered: string;
  readonly lostIgnored: string;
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
