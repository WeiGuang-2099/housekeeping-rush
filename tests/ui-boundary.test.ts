/**
 * 界面和语言包源码的静态检查，守住 CLAUDE.md 的硬约束和 docs/DESIGN.md 技术选型里的边界：
 *
 * 1. 界面文字放语言包（硬约束 8）：src/ui 下的源码和 src/App.tsx、src/main.tsx 去掉注释以后不出现中文（汉字、中文标点
 *    和全角符号）。给开发者看的报错（new Error 的参数是一个字符串字面量）照项目的约定用中文写，不是界面文字，查之前去掉。
 *    只认中文：现在的界面只有中文，英文的界面文字写死在组件里查不出来，靠代码审查。组件绕过 context、直接用中文的表，
 *    这里也查不出来，由测试语言包的渲染测试抓（tests/ui-language.test.tsx、tests/ui-screen.property.test.tsx）。
 *    src/content 里也只有 zh/ 下的文件有中文（同样去掉注释和报错消息），阶段 3 的 en/ 和 zh/ 对称。
 * 2. 引擎一律从对外入口导入：src/ui、src/content、src/App.tsx 和 src/main.tsx 导入的模块，按路径解析后落在 src/engine 下的，
 *    只能是 src/engine 本身（或者写全的 src/engine/index），'../engine/rules' 这类写法都会被拦下。看不出模块名的动态导入也算违规。
 * 3. 班次进行中界面只读 View：src/ui 下除了例外名单（HOLDS_WORLD）以外的文件，导入子句里不出现拿得到 World、State 的名字
 *    （World、State、observe、generate、apply 这些，reducer 的 ShiftModel、startShift、boardProps、开工那一刻的 openingView、
 *    读种子的 shiftLink 和本机成绩的 recordKey 等，以及结算的 settle、settlementProps、上一局的 lastRun），也不整体导入、
 *    不动态导入、不用 require（整体导入以后用 engine.World，按名字就查不到了）。名单漏了谁也查：例外的两个文件导出的函数，
 *    签名里写着 World、State 或 ShiftModel 的，都要在名单上。
 *    例外名单是 reducer（src/ui/shift.ts，持有 World 和 State）和结算的数据（src/ui/settlement.ts，班次结束以后拿 World 和
 *    State 算成绩单），按相对路径比，src/ui 的子目录里以后有同名的文件也照样查；结算页、轨迹图和下班那一刻的回放只拿
 *    结算数据和 params，不在例外里。班次进行中那一条的余量和把握（slack.ts、bus.ts）、定成败的门（door.ts）也只拿 View 和
 *    params，都不在例外里。
 * 4. 语言包不依赖界面，只有 context.ts 依赖 React：src/content 的文件只从引擎的对外入口和 src/content 自己的文件导入；
 *    只有 context.ts 可以另外导入 react；除了入口 index.ts，src/content 的文件既不导入 context.ts，也不导入 src/content 的入口
 *    （'..'、'.'、'./index' 这类解析到 src/content 或 src/content/index 的写法），这样数据文件不会间接把 React 拉进来。
 * 5. 界面只经入口用语言包：src/ui、src/App.tsx 和 src/main.tsx 导入 src/content 时只经它的入口（'../content' 或写全的 index），
 *    '../content/zh/ui' 这类写法会被拦下。
 * 6. 语言包的源码（含注释）不出现 Unicode 的破折号字符和 emoji（CLAUDE.md 的约定）。不查连续两个连字符：代码里的 i-- 和
 *    分隔线会误报。描述正文的写作规矩在 tests/content-descriptions.test.ts 里逐条查。
 * 7. 浏览器的全局对象和系统时间只在胶水文件里：src/ui 下的文件和 src/App.tsx 去掉注释以后，按整个单词查 BROWSER_GLOBALS
 *    列的名字：window、document、location、history、navigator、localStorage、sessionStorage、crypto、globalThis、
 *    Math.random，不经 window 直接调的 addEventListener、removeEventListener，self、onpopstate、onhashchange，读系统时间的
 *    Date 和 performance，以及一帧一帧画的 requestAnimationFrame、cancelAnimationFrame 和出声音的 AudioContext（前后都不是
 *    字母、数字、下划线和 $；Math.random 的点两边可以有空白）。只查这些名字，别的全局对象
 *    （例如 fetch）不在里面。不给"前面是点"的属性访问开例外：例外名单以外的文件本来就不该有这些名字。去注释时跳过字符串
 *    （tests/helpers/source.ts 的 stripComments），字符串里的 // 不会把同一行后面的代码当成注释吞掉；正则字面量不认，限制写在
 *    那个函数的说明里。类名也不算：className="…" 引号里的字先去掉（公交车图标的 bus-window 是车窗，不是浏览器的 window），
 *    写成 className={…} 的照查。例外名单 BROWSER_GLUE 按文件列出各自能用的名字，正好是它用到的那几个，不多不少：address.ts（网址、
 *    剪贴板、前进后退和随机种子，BrowserHost 的属性名也算）、storage.ts（本机存储）、LanguageProvider.tsx（<html lang>）。
 *    后两个是"语言包结构"那一项的，逻辑已经在纯函数里，只剩这一两处，所以列进例外，只许用它们现在用的名字，不整个文件放开。
 *    键盘的快捷键那一项加了 keyboard.ts（在 document 上听 keydown，KeyHost 的方法名也算；规则在纯函数 shortcuts.ts 里）：
 *    挂监听器的只有 address.ts 和它。结算加全知和事后看那一项（关口以后的第 2 批）加了 later.ts（afterPaint 等这一帧画完
 *    再跑事后看，默认的 host 是 window，host 的方法名 requestAnimationFrame、cancelAnimationFrame 也算；setTimeout 不查）。
 *    动效那一项（关口以后的第 4 批）加了 animate.ts（问系统设没设减少动态效果，动的时候在 document 上听 pointerdown、
 *    keydown，一来就跳到结束；matchMedia、animate 这些方法名不在 BROWSER_GLOBALS 里）：挂监听器的现在是 address.ts、
 *    animate.ts 和 keyboard.ts。赶车那一项（阶段 2）加了 ticker.ts（定成败的门和下班那一刻的回放照时间一帧一帧地画，时刻是
 *    requestAnimationFrame 给的，不读系统时间）和 sound.ts（AudioContext），默认的 host 都是 window；这几个名字从那一项起也查，
 *    别的文件不经它们直接要帧、直接出声，查得出来。
 *    src/main.tsx 是启动文件，不查。随机数只在 address.ts 的 newSeed 里用 crypto，界面别处既不用 crypto 也不用 Math.random，
 *    谁都不读系统时间（硬约束 1 的界面这一侧，src/ui/link.ts 开头写的"不读系统时间"靠这一条）；渲染测试在 Node 里画得出
 *    App，只能说明没碰 Node 没有的 window、document 这几个，navigator 和 crypto 靠这一条。
 * 8. 只有入口能导入 address.ts：openAddress、watchAddress、copyLink 和 copyChallenge 默认读 window，拿得到这一班的种子，
 *    所以 src/ui、src/content 下的文件都不导入它，只有 src/App.tsx 和 src/main.tsx 能导入。结算页的再玩这一局、换一局、
 *    复制链接和复制挑战也是 App 传进来的回调，结算页自己不导入它。
 * 9. 策略只经两个文件进界面：从 src/ui、src/content、src/App.tsx 和 src/main.tsx 的每个文件出发，沿 src 里的相对导入
 *    传递地走（经过引擎、模拟器这些别的目录也算），每一条从 src/policies 以外指进 src/policies 的导入（看不出模块名的动态导入
 *    也记下），合起来正好是四条：
 *    - src/ui/settlement.ts 导入三个幽灵，'../policies/novice'、'../policies/oracle' 和 '../policies/veteran'，都在班次结束
 *      以后跑（settlement.ts 开头；全知是关口以后的第 2 批加的，2026-12-14；老手是阶段 2 加的，2026-12-22）；
 *    - src/ui/bus.ts 导入 '../policies/odds'：今天要赶哪班车、赶上它有几成。班次进行中也用，所以它只收 View 和 params：
 *      导出的函数签名里没有 World 和 State，它自己导入什么由 tests/engine-purity.test.ts 查。
 *    别的文件要用把握，经 bus.ts。传递地走，是因为间接的也算：界面导入 src/sim/run.ts 的 runGhost，就经它把几个幽灵都拉
 *    进来了。只按模块路径查，不查导入子句。
 * 10. 界面不依赖批量模拟器：src/ui、src/content、src/App.tsx 和 src/main.tsx 都不导入 src/sim（settlement.ts 开头写的
 *    "不从 src/sim 导入"靠这一条）。引擎和策略本来就不导入 src/sim（tests/engine-purity.test.ts），所以只查直接的导入。
 *
 * 和 tests/engine-purity.test.ts 一样把源码当文本读进来查，共用的去注释、找导入的函数和认中文的正则在 tests/helpers/source.ts。
 * 这些检查防的是无意中写进去的文字和依赖；故意绕开的写法（例如把中文写成转义序列）认不出，靠代码审查。
 */

import { describe, expect, it } from 'vitest';
import {
  CHINESE,
  DYNAMIC_IMPORT,
  DYNAMIC_PATTERN,
  fileName,
  importClauses,
  importedModules,
  stripComments,
} from './helpers/source';

/** src/ui 下（含子目录）的源码，键是相对这个文件的路径，例如 '../src/ui/TaskSheet.tsx'。 */
const UI_SOURCES = import.meta.glob<string>('../src/ui/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
/** src/content 下（含子目录）的源码。 */
const CONTENT_SOURCES = import.meta.glob<string>('../src/content/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});
/** 应用的入口。 */
const ROOT_SOURCES = import.meta.glob<string>(['../src/App.tsx', '../src/main.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
/** src 下的全部源码（引擎、策略、模拟器、界面、语言包和入口）：第 9 条沿导入传递地走时用。 */
const SRC_SOURCES = import.meta.glob<string>('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

/** 引擎的对外入口，按 resolveFrom 的写法：目录本身，或者写全的 index。 */
const ENGINE_ENTRY: readonly string[] = ['../src/engine', '../src/engine/index'];
const ENGINE_DIR = '../src/engine/';
const CONTENT_DIR = '../src/content/';
/** 语言包的对外入口，按 resolveFrom 的写法（去掉后缀）：目录本身，或者写全的 index。 */
const CONTENT_ENTRY: readonly string[] = ['../src/content', '../src/content/index'];
/** 导入 React 的那个语言包文件，按 resolveFrom 的写法（去掉后缀）。 */
const CONTENT_CONTEXT = '../src/content/context';
/** 第 4 条的两个例外：只有它可以导入 react，只有入口可以导入它。键和 CONTENT_SOURCES 的一样。 */
const CONTEXT_FILE = '../src/content/context.ts';
const CONTENT_INDEX_FILE = '../src/content/index.ts';
/** 语言包里允许有中文的目录（第 1 条）。 */
const ZH_DIR = '../src/content/zh/';

/** new Error(...) 的参数是一个字符串字面量（单引号、双引号或反引号括起来）时的整个调用。 */
const ERROR_CALL = /\bnew\s+Error\s*\(\s*(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)\s*\)/g;

/** 去掉注释和报错消息以后，源码里出现的每一段中文，按出现的顺序。 */
function uiTextIn(source: string): string[] {
  const code = stripComments(source).replace(ERROR_CALL, 'new Error()');
  return [...code.matchAll(CHINESE)].map((match) => match[0]);
}

/** 语言包的文件去掉注释和报错消息以后的中文（第 1 条）：zh/ 下的文件不算。 */
function contentTextOutsideZh(path: string, source: string): string[] {
  return path.startsWith(ZH_DIR) ? [] : uiTextIn(source);
}

/** Unicode 的破折号字符（U+2012 到 U+2015、U+2E3A、U+2E3B、U+FE58、U+FE63、U+FF0D）和 emoji（第 6 条）。 */
const DASH_OR_EMOJI = /[\u2012-\u2015\u2E3A\u2E3B\uFE58\uFE63\uFF0D]|\p{Extended_Pictographic}/gu;

/** 源码（含注释）里的破折号字符和 emoji，按出现的顺序。 */
function dashesAndEmojiIn(source: string): string[] {
  return [...source.matchAll(DASH_OR_EMOJI)].map((match) => match[0]);
}

/**
 * 把 path（相对这个测试文件的路径，例如 '../src/ui/TaskSheet.tsx'）导入的相对模块名解析成同样写法的路径，
 * 例如 '../engine' 解析成 '../src/engine'。包名（react 之类）不是相对路径，返回 null。
 */
function resolveFrom(path: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const parts = path.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

/** 去掉模块路径末尾的 .ts、.tsx、.js、.jsx：'./context.ts' 和 './context' 是同一个模块。 */
function withoutExtension(path: string): string {
  return path.replace(/\.(?:ts|tsx|js|jsx)$/, '');
}

/** path 的源码里绕开引擎对外入口的导入（第 2 条），按出现的顺序，写成导入时的模块名。 */
function engineBypasses(path: string, source: string): string[] {
  return importedModules(source).filter((specifier) => {
    if (specifier === DYNAMIC_IMPORT) return true;
    const resolved = resolveFrom(path, specifier);
    return resolved !== null && resolved.startsWith(ENGINE_DIR) && !ENGINE_ENTRY.includes(resolved);
  });
}

/** 拿得到 World 或 State 的名字（第 3 条）。 */
const WORLD_NAMES: readonly string[] = [
  'World',
  'State',
  'RoomTruth',
  'RoomProgress',
  'ScheduledEvent',
  'EventPrompt',
  'OraclePolicy',
  'generate',
  'initial',
  'apply',
  'observe',
  'legalActions',
  'score',
  'runShift',
  'ShiftRun',
  'Ghost',
  'ShiftModel',
  'ShiftMessage',
  'startShift',
  'openHome',
  'shiftReducer',
  'screenProps',
  // 主界面上不随预览变的那几样，也是从 World 和 State 取的：App 记着它，主界面只拿结果，类型 BoardData 不算。
  'boardProps',
  // 开工那一刻的 View（定今天要赶的车），从 World 取：只给 App。
  'openingView',
  // 首页拿的 params 和能不能选难度也是从 model 取的：只给 App。
  'homeProps',
  // 读 world.seed：只给 App，主界面和结算页拿不到种子。
  'shiftLink',
  // 结算：拿 World 和 State 算成绩单（班次结束以后）。只读 View 的文件拿不到，App 照样从 ./ui/shift 导入 settlementProps。
  // 按整个单词、分大小写比，Settlement、SettlementData、settlementProps 这些名字不会被当成 settle。
  'settle',
  'settlementProps',
  // 事后看：拿 World 和 State 沿你的日志搜计划（关口以后的第 2 批）。App 从 ./ui/shift 导入 hindsightProps；类型 Hindsight 不算。
  'hindsight',
  'hindsightProps',
  'hindsightSegments',
  // 上一局的你：拿 World 照存着的走法重走一遍。App 从 ./ui/shift 导入 lastRun，lastRunOf 是 settlement.ts 里收 World 的那个。
  'lastRun',
  'lastRunOf',
  // 本机成绩的键：读 world.seed，按种子重新生成一份不带描述的世界算版本标记（关口以后的第 3 批）。只给 App；
  // records.ts 的 recordPlay、readHome 只收算好的键，类型 RecordKey 不算。
  'recordKey',
];
const WHOLE_MODULE = '整体导入';
const DYNAMIC_LOAD = '动态导入';

/** 只读 View 的文件里不许出现的写法（第 3 条）：导入子句里拿得到 World、State 的名字，整体导入，动态导入。 */
function worldAccessIn(source: string): string[] {
  const code = stripComments(source);
  const clauses = importClauses(source);
  const found = WORLD_NAMES.filter((name) => clauses.some((clause) => new RegExp(`\\b${name}\\b`).test(clause)));
  if (clauses.some((clause) => clause.includes('*')) || /\brequire\b/.test(code)) found.push(WHOLE_MODULE);
  if (DYNAMIC_PATTERN.test(code)) found.push(DYNAMIC_LOAD);
  return found;
}

/** 拿得到 World 的三个类型：签名里写着其中一个的函数，要么收真实世界，要么交出去。 */
const WORLD_TYPES = /\b(?:World|State|ShiftModel)\b/;

/** 源码里导出的函数中，签名（从名字到函数体的左花括号，含返回值）里写着 World、State 或 ShiftModel 的，按出现的顺序。 */
function worldTakersIn(source: string): string[] {
  // 函数体的左花括号在行末；写在参数和返回值类型里的花括号后面还有字。
  const signatures = stripComments(source).matchAll(/\bexport\s+function\s+(\w+)([^]*?)\{[^\S\n]*\n/g);
  return [...signatures].flatMap(([, name = '', signature = '']) => (WORLD_TYPES.test(signature) ? [name] : []));
}

/**
 * 语言包的文件违反第 4 条的导入，按出现的顺序，写成导入时的模块名：不在 src/content 里、也不是引擎对外入口的模块
 * （包名、看不出模块名的动态导入也算），context.ts 导入的 react 除外；入口以外的文件导入 context.ts 或 src/content 的入口。
 */
function contentImportsOutside(path: string, source: string): string[] {
  return importedModules(source).filter((specifier) => {
    if (specifier === 'react' && path === CONTEXT_FILE) return false;
    const resolved = resolveFrom(path, specifier);
    if (resolved === null) return true;
    if (ENGINE_ENTRY.includes(resolved)) return false;
    const module = withoutExtension(resolved);
    const isEntry = CONTENT_ENTRY.includes(module);
    if (!(isEntry || module.startsWith(CONTENT_DIR))) return true;
    if (path === CONTENT_INDEX_FILE) return false;
    return isEntry || module === CONTENT_CONTEXT;
  });
}

/** 界面和入口的文件绕开语言包入口的导入（第 5 条），按出现的顺序，写成导入时的模块名。 */
function contentBypasses(path: string, source: string): string[] {
  return importedModules(source).filter((specifier) => {
    const resolved = resolveFrom(path, specifier);
    if (resolved === null) return false;
    const module = withoutExtension(resolved);
    return module.startsWith(CONTENT_DIR) && !CONTENT_ENTRY.includes(module);
  });
}

/**
 * 只读 View 的规定的例外（第 3 条）：reducer 持有 World 和 State；结算的数据在班次结束以后拿 World 和 State 算成绩单。
 * 按相对路径比（键和 UI_SOURCES 的一样），不按文件名：src/ui 的子目录里以后有同名的文件，也不会被放过。
 */
const HOLDS_WORLD: readonly string[] = ['../src/ui/shift.ts', '../src/ui/settlement.ts'];

/** 第 7 条查的名字（浏览器的全局对象和系统时间），按这个顺序报告。 */
const BROWSER_GLOBALS: readonly string[] = [
  'window',
  'document',
  'location',
  'history',
  'navigator',
  'localStorage',
  'sessionStorage',
  'crypto',
  'globalThis',
  'Math.random',
  'addEventListener',
  'removeEventListener',
  'self',
  'onpopstate',
  'onhashchange',
  'Date',
  'performance',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'AudioContext',
];

/** 名字的正则片段：Math.random 的点两边可以有空白和换行，别的名字原样。 */
function globalPattern(name: string): string {
  return name === 'Math.random' ? String.raw`Math\s*\.\s*random` : name;
}

/** className="…"：引号里是样式表的类名，不是代码。 */
const CLASS_NAME = /\bclassName="[^"]*"/g;

/** 去掉注释和类名以后，源码里按整个单词出现的浏览器全局对象（第 7 条），按 BROWSER_GLOBALS 的顺序。 */
function browserGlobalsIn(source: string): string[] {
  const code = stripComments(source).replace(CLASS_NAME, 'className=""');
  return BROWSER_GLOBALS.filter((name) => new RegExp(String.raw`(?<![\w$])${globalPattern(name)}(?![\w$])`).test(code));
}

/**
 * 第 7 条的例外名单：浏览器这一侧的胶水文件（按文件名），各自能用的名字，按 BROWSER_GLOBALS 的顺序，正好是它用到的那几个。
 * 名单以外的 src/ui 文件和 App.tsx 一个都不能用。
 */
const BROWSER_GLUE: Readonly<Record<string, readonly string[]>> = {
  'address.ts': ['window', 'location', 'history', 'navigator', 'crypto', 'addEventListener', 'removeEventListener'],
  'storage.ts': ['localStorage', 'globalThis'],
  'LanguageProvider.tsx': ['document'],
  // 结算页那一项加的：切屏和开新的一班以后回到页面顶上（scroll.ts 的 scrollToTop，默认是 window）。
  'scroll.ts': ['window'],
  // 键盘的快捷键那一项加的：在 document 上听 keydown，读焦点所在的元素（keyboard.ts 的 watchKeys，默认是 document）。
  'keyboard.ts': ['document', 'addEventListener', 'removeEventListener'],
  // 结算加全知和事后看那一项加的：等这一帧画完再算事后看（later.ts 的 afterPaint，默认是 window）。
  'later.ts': ['window', 'requestAnimationFrame', 'cancelAnimationFrame'],
  // 动效那一项（关口以后的第 4 批）加的：问系统设没设减少动态效果，动的时候在 document 上听 pointerdown、keydown，一来就
  // 跳到结束（animate.ts 的 playMotion，默认是 window；MotionHost 的属性名 document 和两个方法名也算）。
  'animate.ts': ['window', 'document', 'addEventListener', 'removeEventListener'],
  // 赶车那一项（阶段 2）加的：照时间一帧一帧地画（ticker.ts 的 startTicker）、出声音（sound.ts 的 createSpeaker），默认都是 window。
  'ticker.ts': ['window', 'requestAnimationFrame', 'cancelAnimationFrame'],
  'sound.ts': ['window', 'AudioContext'],
};

/** path 能用的浏览器全局对象：例外名单里的照名单，别的文件一个都不能用。 */
function allowedGlobals(path: string): readonly string[] {
  const name = fileName(path);
  return Object.hasOwn(BROWSER_GLUE, name) ? (BROWSER_GLUE[name] ?? []) : [];
}

/** address.ts 去掉后缀以后的路径，写法同 resolveFrom（第 8 条）。 */
const ADDRESS_MODULE = '../src/ui/address';
/** 第 8 条的例外：能导入 address.ts 的文件，键和 ROOT_SOURCES 的一样。结算页的回调由 App 传进去，结算页不在这里。 */
const ADDRESS_IMPORTERS: readonly string[] = ['../src/App.tsx', '../src/main.tsx'];

/** path 的源码里导入 address.ts 的写法（第 8 条），按出现的顺序，写成导入时的模块名。 */
function addressImportsIn(path: string, source: string): string[] {
  return importedModules(source).filter((specifier) => {
    const resolved = resolveFrom(path, specifier);
    return resolved !== null && withoutExtension(resolved) === ADDRESS_MODULE;
  });
}

/** 策略的目录，写法同 resolveFrom（第 9 条）。 */
const POLICIES_DIR = '../src/policies';
/** 班次进行中也能用的那一个：只收 View 和 params（第 9 条）。 */
const ODDS_FILE = '../src/policies/odds.ts';

/** resolveFrom 解析出来的模块是不是落在 src/policies 下（第 9 条）。 */
function isPolicyModule(resolved: string): boolean {
  return resolved === POLICIES_DIR || resolved.startsWith(`${POLICIES_DIR}/`);
}

/**
 * path 的源码里导入的策略（第 9 条），按出现的顺序：解析以后落在 src/policies 下的模块（等于 '../src/policies'，或者以
 * '../src/policies/' 开头），写成解析以后的路径；看不出模块名的动态导入记 DYNAMIC_IMPORT。
 */
function policyImports(path: string, source: string): string[] {
  return importedModules(source).flatMap((specifier) => {
    if (specifier === DYNAMIC_IMPORT) return [DYNAMIC_IMPORT];
    const resolved = resolveFrom(path, specifier);
    if (resolved === null) return [];
    return isPolicyModule(resolved) ? [resolved] : [];
  });
}

/**
 * resolveFrom 解析出来的模块对应 sources 里的哪个文件：写全了后缀的原样，没写的依次试 .ts、.tsx、/index.ts、/index.tsx；
 * 都不是（包名、样式表、不在 src 里的）给 null。
 */
function sourceFileOf(resolved: string, sources: Readonly<Record<string, string>>): string | null {
  for (const candidate of [resolved, `${resolved}.ts`, `${resolved}.tsx`, `${resolved}/index.ts`, `${resolved}/index.tsx`]) {
    if (Object.hasOwn(sources, candidate)) return candidate;
  }
  return null;
}

/** 一条指进 src/policies 的导入：哪个文件、导入的模块（解析以后的路径；看不出模块名的动态导入是 DYNAMIC_IMPORT）。 */
type PolicyEdge = readonly [string, string];

/**
 * 从 entries 出发，沿 sources 里的相对导入传递地走（第 9 条），收集每一条从 src/policies 以外指进 src/policies 的导入，
 * 按走到的先后；src/policies 里面不往下走（策略自己的导入由 tests/engine-purity.test.ts 查）。另外返回走到过的文件。
 */
function policyEdges(
  entries: readonly string[],
  sources: Readonly<Record<string, string>>,
): { readonly edges: PolicyEdge[]; readonly reached: Set<string> } {
  const edges: PolicyEdge[] = [];
  const reached = new Set<string>();
  const queue = [...entries];
  for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
    const source = sources[path];
    if (reached.has(path) || source === undefined) continue;
    reached.add(path);
    for (const target of policyImports(path, source)) edges.push([path, target]);
    for (const specifier of importedModules(source)) {
      const resolved = resolveFrom(path, specifier);
      if (resolved === null || isPolicyModule(resolved)) continue;
      const file = sourceFileOf(resolved, sources);
      if (file !== null) queue.push(file);
    }
  }
  return { edges, reached };
}

/** 批量模拟器的目录，写法同 resolveFrom（第 10 条）。 */
const SIM_DIR = '../src/sim';

/** path 的源码里导入 src/sim 的写法（第 10 条），按出现的顺序，写成导入时的模块名。 */
function simImports(path: string, source: string): string[] {
  return importedModules(source).filter((specifier) => {
    const resolved = resolveFrom(path, specifier);
    return resolved !== null && (resolved === SIM_DIR || resolved.startsWith(`${SIM_DIR}/`));
  });
}

describe('读到了源码', () => {
  it('界面、语言包和入口的文件都读到了，内容不是空的', () => {
    // 一个文件都没读到时，下面逐个文件的检查会空过，所以先确认读到了。
    expect(Object.keys(UI_SOURCES).map(fileName)).toEqual(
      expect.arrayContaining([
        'ShiftScreen.tsx',
        'FloorPlan.tsx',
        'Timeline.tsx',
        'TaskSheet.tsx',
        'Cart.tsx',
        'ActionBar.tsx',
        'preview.ts',
        'shift.ts',
        'LanguageProvider.tsx',
        'language.ts',
        'storage.ts',
        'link.ts',
        'address.ts',
        'CopyLink.tsx',
        'settlement.ts',
        'route.ts',
        'FloorBase.tsx',
        'RouteMap.tsx',
        'SettlementScreen.tsx',
        'scroll.ts',
        'shortcuts.ts',
        'keyboard.ts',
        'later.ts',
        'HindsightBlock.tsx',
        'bus.ts',
        'slack.ts',
        'BusBar.tsx',
        'door.ts',
        'DoorReveal.tsx',
        'ticker.ts',
        'sound.ts',
        'SoundProvider.tsx',
        'replay.ts',
        'RaceStage.tsx',
      ]),
    );
    expect(Object.keys(CONTENT_SOURCES)).toEqual(
      expect.arrayContaining([
        '../src/content/index.ts',
        '../src/content/types.ts',
        '../src/content/languages.ts',
        '../src/content/context.ts',
        '../src/content/descriptions.ts',
        '../src/content/notes.ts',
        '../src/content/zh/index.ts',
        '../src/content/zh/ui.ts',
        '../src/content/zh/descriptions.ts',
        '../src/content/zh/notes.ts',
      ]),
    );
    expect(Object.keys(ROOT_SOURCES).map(fileName)).toEqual(['App.tsx', 'main.tsx']);
    for (const [path, source] of Object.entries({ ...UI_SOURCES, ...CONTENT_SOURCES, ...ROOT_SOURCES })) {
      expect(source.length, path).toBeGreaterThan(0);
    }
  });
});

describe('界面文字放语言包', () => {
  it.each(Object.entries({ ...UI_SOURCES, ...ROOT_SOURCES }))('%s：去掉注释和报错消息以后没有中文', (_path, source) => {
    expect(uiTextIn(source)).toEqual([]);
  });

  it.each(Object.entries(CONTENT_SOURCES))('%s：语言包里只有 zh/ 下的文件有中文（去掉注释和报错消息）', (path, source) => {
    expect(contentTextOutsideZh(path, source)).toEqual([]);
  });

  it('语言包里确实有中文：中文的文案表在 src/content/zh/ui.ts，描述和留言卡的正文在 descriptions.ts、notes.ts', () => {
    for (const file of ['ui.ts', 'descriptions.ts', 'notes.ts']) {
      expect(uiTextIn(CONTENT_SOURCES[`${ZH_DIR}${file}`] ?? '').length, file).toBeGreaterThan(0);
    }
  });
});

describe('引擎一律从对外入口导入', () => {
  it.each(Object.entries({ ...UI_SOURCES, ...CONTENT_SOURCES, ...ROOT_SOURCES }))(
    '%s：导入的引擎模块都是 src/engine/index.ts',
    (path, source) => {
      expect(engineBypasses(path, source)).toEqual([]);
    },
  );
});

describe('班次进行中界面只读 View', () => {
  const viewOnly = Object.entries(UI_SOURCES).filter(([path]) => !HOLDS_WORLD.includes(path));

  it('除了例外名单以外的文件都在查：至少有四个部件、主界面、动作栏、预览，赶车那一条和定成败的门，结算页、事后看那一块、轨迹图、回放和它们的模型，本机成绩，动效的时间表和胶水；结算的数据不在里面', () => {
    const names = viewOnly.map(([path]) => fileName(path));
    expect(names).toEqual(
      expect.arrayContaining([
        'ShiftScreen.tsx',
        'FloorPlan.tsx',
        'Timeline.tsx',
        'TaskSheet.tsx',
        'Cart.tsx',
        'ActionBar.tsx',
        'preview.ts',
        'SettlementScreen.tsx',
        'HindsightBlock.tsx',
        'RouteMap.tsx',
        'route.ts',
        'FloorBase.tsx',
        'records.ts',
        'motion.ts',
        'animate.ts',
        'bus.ts',
        'slack.ts',
        'BusBar.tsx',
        'door.ts',
        'DoorReveal.tsx',
        'replay.ts',
        'RaceMap.tsx',
        'RaceStage.tsx',
        'compare.ts',
        'notes.ts',
      ]),
    );
    expect(names).not.toContain('settlement.ts');
    expect(names).not.toContain('shift.ts');
  });

  it.each(viewOnly)('%s：导入子句里没有拿得到 World、State 的名字，不整体导入，不动态导入', (_path, source) => {
    expect(worldAccessIn(source)).toEqual([]);
  });

  it.each([
    ['../src/ui/shift.ts', ['World', 'State', 'observe']],
    ['../src/ui/settlement.ts', ['World', 'State', 'score', 'runShift']],
  ] as const)('%s 确实导入了拿得到 World 和 State 的名字：例外名单写的是对的文件', (path, names) => {
    const source = UI_SOURCES[path];
    if (source === undefined) throw new Error(`例外名单里的 ${path} 没读到`);
    expect(worldAccessIn(source)).toEqual(expect.arrayContaining([...names]));
  });

  it('名单没有漏：例外的两个文件导出的函数里，签名写着 World、State 或 ShiftModel 的都在名单上', () => {
    const takers = HOLDS_WORLD.flatMap((path) => worldTakersIn(UI_SOURCES[path] ?? ''));
    // 先确认找得到：收 ShiftModel 的、收 World 的、只交出 ShiftModel 的（startShift）都有。
    expect(takers).toEqual(expect.arrayContaining(['startShift', 'boardProps', 'openingView', 'lastRun', 'lastRunOf', 'settle']));
    expect(takers.filter((name) => !WORLD_NAMES.includes(name))).toEqual([]);
  });

  it('例外名单正好是这两个文件，按相对路径：src/ui 子目录里同名的文件不算例外', () => {
    expect(HOLDS_WORLD).toEqual(['../src/ui/shift.ts', '../src/ui/settlement.ts']);
    expect(HOLDS_WORLD).not.toContain('../src/ui/sub/shift.ts');
    expect(HOLDS_WORLD).not.toContain('../src/ui/replay/settlement.ts');
  });
});

describe('语言包不依赖界面，只有 context.ts 依赖 React', () => {
  it.each(Object.entries(CONTENT_SOURCES))(
    '%s：只从引擎的对外入口和语言包自己的文件导入，只有 context.ts 导入 react，入口以外的文件不导入 context.ts 和入口',
    (path, source) => {
      expect(contentImportsOutside(path, source)).toEqual([]);
    },
  );

  it('例外名单写的是对的文件：context.ts 确实导入了 react，入口确实导入了 context.ts', () => {
    expect(importedModules(CONTENT_SOURCES[CONTEXT_FILE] ?? '')).toContain('react');
    expect(importedModules(CONTENT_SOURCES[CONTENT_INDEX_FILE] ?? '')).toContain('./context');
  });
});

describe('界面只经入口用语言包', () => {
  it.each(Object.entries({ ...UI_SOURCES, ...ROOT_SOURCES }))('%s：导入的语言包模块都是 src/content/index.ts', (path, source) => {
    expect(contentBypasses(path, source)).toEqual([]);
  });

  it('确实有文件从入口导入语言包：上面的检查查得到导入', () => {
    const importers = Object.entries(UI_SOURCES).filter(([, source]) => importedModules(source).includes('../content'));
    expect(importers.map(([path]) => fileName(path))).toEqual(
      expect.arrayContaining(['TaskSheet.tsx', 'format.ts', 'shift.ts', 'language.ts', 'LanguageProvider.tsx']),
    );
  });
});

describe('语言包的源码没有破折号和 emoji', () => {
  it.each(Object.entries(CONTENT_SOURCES))('%s：含注释也没有 Unicode 的破折号字符和 emoji', (_path, source) => {
    expect(dashesAndEmojiIn(source)).toEqual([]);
  });
});

describe('浏览器的全局对象和系统时间只在胶水文件里', () => {
  // src/ui 下的全部文件加上 App.tsx；main.tsx 是启动文件，不查。
  const checked = Object.entries({ ...UI_SOURCES, ...ROOT_SOURCES }).filter(([path]) => fileName(path) !== 'main.tsx');

  it('查的文件里有 App.tsx、主界面、复制链接和网址的纯函数，没有 main.tsx', () => {
    expect(checked.map(([path]) => fileName(path))).toEqual(
      expect.arrayContaining(['App.tsx', 'ShiftScreen.tsx', 'CopyLink.tsx', 'link.ts', 'shift.ts', 'address.ts']),
    );
    expect(checked.map(([path]) => fileName(path))).not.toContain('main.tsx');
  });

  it.each(checked)('%s：只用例外名单给它的名字（名单以外的文件一个都不用）', (path, source) => {
    const allowed = allowedGlobals(path);
    expect(browserGlobalsIn(source).filter((name) => !allowed.includes(name))).toEqual([]);
  });

  it('例外名单写的是对的文件和名字：每个胶水文件用到的正好是名单里的那几个；address.ts 确实有 window 和 crypto', () => {
    for (const [name, allowed] of Object.entries(BROWSER_GLUE)) {
      const entry = Object.entries(UI_SOURCES).find(([path]) => fileName(path) === name);
      if (entry === undefined) throw new Error(`例外名单里的 ${name} 不在 src/ui 里`);
      expect(browserGlobalsIn(entry[1]), name).toEqual(allowed);
    }
    expect(BROWSER_GLUE['address.ts']).toEqual(expect.arrayContaining(['window', 'crypto']));
  });

  it('只有 address.ts 用 crypto；挂监听器的只有 address.ts、animate.ts 和 keyboard.ts；要帧的只有 later.ts 和 ticker.ts，出声的只有 sound.ts；谁都不用 Math.random，也不读系统时间', () => {
    const users = (name: string): string[] =>
      checked.filter(([, source]) => browserGlobalsIn(source).includes(name)).map(([path]) => fileName(path));
    expect(users('crypto')).toEqual(['address.ts']);
    expect(users('addEventListener')).toEqual(['address.ts', 'animate.ts', 'keyboard.ts']);
    expect(users('removeEventListener')).toEqual(['address.ts', 'animate.ts', 'keyboard.ts']);
    expect(users('requestAnimationFrame')).toEqual(['later.ts', 'ticker.ts']);
    expect(users('AudioContext')).toEqual(['sound.ts']);
    for (const name of ['Math.random', 'Date', 'performance', 'self', 'onpopstate', 'onhashchange']) expect(users(name), name).toEqual([]);
  });
});

describe('只有入口能导入 address.ts', () => {
  const files = Object.entries({ ...UI_SOURCES, ...CONTENT_SOURCES, ...ROOT_SOURCES });

  it.each(files)('%s：入口以外不导入 address.ts', (path, source) => {
    if (ADDRESS_IMPORTERS.includes(path)) return;
    expect(addressImportsIn(path, source)).toEqual([]);
  });

  it('例外名单写的是对的文件：App.tsx 和 main.tsx 确实导入了 address.ts', () => {
    for (const path of ADDRESS_IMPORTERS) {
      const source = ROOT_SOURCES[path];
      if (source === undefined) throw new Error(`例外名单里的 ${path} 没读到`);
      expect(addressImportsIn(path, source), path).not.toEqual([]);
    }
  });
});

describe('策略只经两个文件进界面：结算的数据，和赶车的把握', () => {
  const entries = Object.keys({ ...UI_SOURCES, ...CONTENT_SOURCES, ...ROOT_SOURCES });
  /** 界面里许可的四条：把握班次进行中也用，三个幽灵只在班次结束以后跑。 */
  const allowed: readonly PolicyEdge[] = [
    ['../src/ui/bus.ts', '../src/policies/odds'],
    ['../src/ui/settlement.ts', '../src/policies/novice'],
    ['../src/ui/settlement.ts', '../src/policies/oracle'],
    ['../src/ui/settlement.ts', '../src/policies/veteran'],
  ];

  it('从界面、语言包和入口出发沿导入传递地走，指进 src/policies 的导入正好是四条：bus.ts 的把握，settlement.ts 的新手、全知和老手', () => {
    expect(policyEdges(entries, SRC_SOURCES).edges).toEqual(allowed);
  });

  it('把握只收 View 和 params：odds.ts 导出的函数，签名里没有 World 和 State，也不导入它们', () => {
    const source = SRC_SOURCES[ODDS_FILE];
    if (source === undefined) throw new Error(`${ODDS_FILE} 没读到`);
    expect(importClauses(source).join()).toContain('type View');
    expect(worldTakersIn(source)).toEqual([]);
    expect(worldAccessIn(source)).toEqual([]);
  });

  it('确实传递地走了：从 App.tsx 和 main.tsx 走到了结算的数据和引擎的文件；src 下的全部源码都读到了', () => {
    const fromRoot = policyEdges(['../src/App.tsx'], SRC_SOURCES);
    expect([...fromRoot.reached]).toEqual(
      expect.arrayContaining(['../src/ui/shift.ts', '../src/ui/settlement.ts', '../src/ui/bus.ts', '../src/engine/index.ts', '../src/engine/drive.ts']),
    );
    expect(fromRoot.edges).toEqual(allowed);
    expect(policyEdges(['../src/main.tsx'], SRC_SOURCES).reached).toContain('../src/ui/settlement.ts');
    expect(Object.keys(SRC_SOURCES)).toEqual(
      expect.arrayContaining(['../src/sim/run.ts', '../src/policies/novice.ts', '../src/policies/oracle.ts', '../src/engine/score.ts']),
    );
  });
});

describe('界面不依赖批量模拟器', () => {
  it.each(Object.entries({ ...UI_SOURCES, ...CONTENT_SOURCES, ...ROOT_SOURCES }))('%s：不导入 src/sim', (path, source) => {
    expect(simImports(path, source)).toEqual([]);
  });
});

describe('检测函数自检', () => {
  it('JSX 里的字、字符串和模板字符串里的中文都会被抓到；注释和报错消息里的不算', () => {
    expect(uiTextIn('const a = <h1>任务单</h1>;')).toEqual(['任务单']);
    expect(uiTextIn("const label = '现在';")).toEqual(['现在']);
    expect(uiTextIn('const label = `${clock} 后可进`;')).toEqual(['后可进']);
    expect(uiTextIn('const sep = "，";')).toEqual(['，']);
    expect(uiTextIn('// 任务单\n/* 平面图 */\nconst kept = 1;')).toEqual([]);
    expect(uiTextIn("throw new Error('平面图：没有房间');")).toEqual([]);
    expect(uiTextIn('throw new Error(`平面图：没有房间 ${id}`);')).toEqual([]);
    expect(uiTextIn("throw new Error(label + '平面图');")).toEqual(['平面图']);
    expect(uiTextIn("const message = new Error('坏了'); const text = '好了';")).toEqual(['好了']);
  });

  it('语言包的中文：zh/ 以外的文件里写一句中文字符串会被抓到，报错消息里的不算；zh/ 下的不算', () => {
    expect(contentTextOutsideZh('../src/content/languages.ts', "export const name = '中文';")).toEqual(['中文']);
    expect(
      contentTextOutsideZh('../src/content/languages.ts', 'throw new Error(`语言包：注册表里没有语言 ${language}`);'),
    ).toEqual([]);
    expect(contentTextOutsideZh('../src/content/zh/ui.ts', "export const name = '中文';")).toEqual([]);
  });

  it('破折号和 emoji：注释里的也会被抓到；i-- 和连字符的分隔线不算', () => {
    expect(dashesAndEmojiIn('// 一句话\u2014接着说\nconst kept = 1;')).toEqual(['\u2014']);
    expect(dashesAndEmojiIn("const label = '\u2015\uFF0D';")).toEqual(['\u2015', '\uFF0D']);
    expect(dashesAndEmojiIn("const label = '\u{1F600}';")).toEqual(['\u{1F600}']);
    expect(dashesAndEmojiIn('for (let i = 9; i > 0; i--) {}\n// ----------\nconst a = 1 - 2;')).toEqual([]);
    expect(dashesAndEmojiIn('// 中文的标点：，、。不算')).toEqual([]);
  });

  it('浏览器的全局对象：整个单词的名字都会被抓到，Math.random 的点两边可以有空白；注释里的、更长的名字和带 $ 的不算', () => {
    expect(browserGlobalsIn('const href = window.location.href;')).toEqual(['window', 'location']);
    expect(browserGlobalsIn('void navigator.clipboard.writeText(text);')).toEqual(['navigator']);
    expect(browserGlobalsIn('crypto.getRandomValues(words);')).toEqual(['crypto']);
    expect(browserGlobalsIn('const r = Math .random();')).toEqual(['Math.random']);
    expect(browserGlobalsIn('const r = Math\n  .\n  random();')).toEqual(['Math.random']);
    expect(browserGlobalsIn('const h = globalThis.history;')).toEqual(['history', 'globalThis']);
    expect(browserGlobalsIn('const s = sessionStorage; const l = localStorage; document.title = s;')).toEqual([
      'document',
      'localStorage',
      'sessionStorage',
    ]);
    expect(browserGlobalsIn('host.history.pushState(null, "", url);')).toEqual(['history']);
    expect(browserGlobalsIn('// window.location\n/* document */\nconst kept = 1;')).toEqual([]);
    expect(browserGlobalsIn('const windows = historyLength + myLocation + $window + window$ + setDocumentLanguage;')).toEqual([]);
    expect(browserGlobalsIn('const r = Math.randomInt; const s = MyMath.random;')).toEqual([]);
  });

  it('不经 window 直接挂监听器、self、onpopstate、onhashchange 和系统时间也会被抓到；更长的名字不算', () => {
    expect(browserGlobalsIn("addEventListener('popstate', listener);")).toEqual(['addEventListener']);
    expect(browserGlobalsIn("removeEventListener('popstate', listener);")).toEqual(['removeEventListener']);
    expect(browserGlobalsIn('const where = self.location.href;')).toEqual(['location', 'self']);
    expect(browserGlobalsIn('onpopstate = () => reopen(); onhashchange = reopen;')).toEqual(['onpopstate', 'onhashchange']);
    expect(browserGlobalsIn('const now = Date.now(); const today = new Date();')).toEqual(['Date']);
    expect(browserGlobalsIn('const t = performance.now();')).toEqual(['performance']);
    expect(browserGlobalsIn('const a = updateDate + selfie + myself + DateLike + performanceMode + addEventListeners;')).toEqual([]);
  });

  it('类名里的词不算；类名写成表达式的、同一个标签上别的属性照查', () => {
    expect(browserGlobalsIn('const icon = <path className="bus-window" d="M3 5h3" />;')).toEqual([]);
    expect(browserGlobalsIn('const page = <p className="document history">{text}</p>;')).toEqual([]);
    expect(browserGlobalsIn('const box = <p className={window.name} />;')).toEqual(['window']);
    expect(browserGlobalsIn('const link = <a className="link" href={window.location.href} />;')).toEqual(['window', 'location']);
    expect(browserGlobalsIn("const label = 'window';")).toEqual(['window']);
  });

  it('去注释认得字符串：字符串里的 // 和 /* 不算注释，同一行后面的名字照样查得到；注释里的引号随注释去掉', () => {
    expect(browserGlobalsIn("const base = 'https://example.test/'; const href = window.location.href;")).toEqual([
      'window',
      'location',
    ]);
    expect(browserGlobalsIn('const glob = "../src/ui/**/*.ts"; document.title = glob;')).toEqual(['document']);
    expect(browserGlobalsIn('const t = `//${base}`; void navigator.onLine;')).toEqual(['navigator']);
    expect(browserGlobalsIn("// don't use window here\nconst kept = 'it\\'s // fine'; history.back();")).toEqual(['history']);
    expect(stripComments("const a = 'x // y'; // tail\nconst b = \"/* z */\"; /* block */ const c = `//`;")).toBe(
      "const a = 'x // y'; \nconst b = \"/* z */\";   const c = `//`;",
    );
    expect(stripComments("/* it's */ const d = 1; // \"quoted\" and 'single'")).toBe('  const d = 1; ');
  });

  it('只有入口能导入 address.ts：界面和语言包的文件导入它（含 import type、带后缀、动态导入的字符串）都会被抓到；别的模块不算', () => {
    expect(addressImportsIn('../src/ui/ShiftScreen.tsx', "import { copyLink } from './address';")).toEqual(['./address']);
    expect(addressImportsIn('../src/ui/CopyLink.tsx', "import type { BrowserHost } from './address.ts';")).toEqual(['./address.ts']);
    expect(addressImportsIn('../src/ui/rooms.ts', "const address = await import('./address');")).toEqual(['./address']);
    expect(addressImportsIn('../src/content/zh/ui.ts', "import { newSeed } from '../../ui/address';")).toEqual(['../../ui/address']);
    expect(addressImportsIn('../src/App.tsx', "import { copyLink } from './ui/address';")).toEqual(['./ui/address']);
    expect(addressImportsIn('../src/ui/ShiftScreen.tsx', "import { linkHref } from './link';\nimport { useId } from 'react';")).toEqual([]);
    expect(ADDRESS_IMPORTERS).not.toContain('../src/ui/ShiftScreen.tsx');
  });

  it('浏览器的全局对象：例外名单以外的文件一个都不能用，名单里的文件只能用给它的名字', () => {
    expect(allowedGlobals('../src/ui/ShiftScreen.tsx')).toEqual([]);
    expect(allowedGlobals('../src/App.tsx')).toEqual([]);
    expect(allowedGlobals('../src/ui/toString')).toEqual([]);
    expect(allowedGlobals('../src/ui/storage.ts')).toEqual(['localStorage', 'globalThis']);
    const misuse = "const seed = Math.random().toString(36); const tag = document.title;";
    expect(browserGlobalsIn(misuse).filter((name) => !allowedGlobals('../src/ui/LanguageProvider.tsx').includes(name))).toEqual([
      'Math.random',
    ]);
  });

  it('解析相对路径：../engine 从 src/ui 解析到 src/engine，./engine 从 src 也是；包名不解析', () => {
    expect(resolveFrom('../src/ui/TaskSheet.tsx', '../engine')).toBe('../src/engine');
    expect(resolveFrom('../src/App.tsx', './engine')).toBe('../src/engine');
    expect(resolveFrom('../src/content/zh/ui.ts', '../types')).toBe('../src/content/types');
    expect(resolveFrom('../src/ui/TaskSheet.tsx', './shift')).toBe('../src/ui/shift');
    expect(resolveFrom('../src/content/zh/ui.ts', '..')).toBe('../src/content');
    expect(resolveFrom('../src/content/languages.ts', '.')).toBe('../src/content');
    expect(resolveFrom('../src/ui/TaskSheet.tsx', 'react')).toBeNull();
  });

  it('绕开引擎对外入口的导入：内部文件、看不出模块名的动态导入都会被抓到；对外入口、别的目录和包名不算', () => {
    const source = [
      "import { recall } from '../engine';",
      "import { apply } from '../engine/rules';",
      "import type { View } from '../engine/types';",
      "import { observe } from '../engine/index';",
      "import { useId } from 'react';",
      "import { useText } from '../content';",
      'const engine = await import(name);',
    ].join('\n');
    expect(engineBypasses('../src/ui/TaskSheet.tsx', source)).toEqual(['../engine/rules', '../engine/types', DYNAMIC_IMPORT]);
    expect(engineBypasses('../src/App.tsx', "import { PARAMS } from './engine/params';")).toEqual(['./engine/params']);
  });

  it('策略的导入：settlement.ts 导入三个幽灵，bus.ts 导入把握，别的文件导入采样，App 从 ./policies 导入，动态导入都会被抓到；语言包和引擎不算', () => {
    expect(policyImports('../src/ui/settlement.ts', "import { novice } from '../policies/novice';")).toEqual(['../src/policies/novice']);
    expect(policyImports('../src/ui/settlement.ts', "import { oracle } from '../policies/oracle';")).toEqual(['../src/policies/oracle']);
    expect(policyImports('../src/ui/settlement.ts', "import { veteran } from '../policies/veteran';")).toEqual(['../src/policies/veteran']);
    expect(policyImports('../src/ui/bus.ts', "import { busLine, chanceBy } from '../policies/odds';")).toEqual(['../src/policies/odds']);
    expect(policyImports('../src/ui/BusBar.tsx', "import { sampleWorld } from '../policies/sampling';")).toEqual(['../src/policies/sampling']);
    expect(policyImports('../src/App.tsx', "import { novice } from './policies/novice';")).toEqual(['../src/policies/novice']);
    expect(policyImports('../src/ui/RouteMap.tsx', "import type { Policy } from '../policies';")).toEqual(['../src/policies']);
    expect(policyImports('../src/ui/RouteMap.tsx', 'const policy = await import(name);')).toEqual([DYNAMIC_IMPORT]);
    expect(policyImports('../src/ui/RouteMap.tsx', "import { useText } from '../content';")).toEqual([]);
    expect(policyImports('../src/ui/RouteMap.tsx', "import { runShift } from '../engine'; import { useId } from 'react';")).toEqual([]);
  });

  it('策略的传递导入：界面经 src/sim/run.ts 拉进新手和全知、App 经 ./sim 的入口、动态导入，都会被抓到；不导入策略的不算', () => {
    const sim = {
      '../src/sim/index.ts': "export { runSim } from './run';",
      '../src/sim/run.ts': "import { score } from '../engine';\nimport { novice } from '../policies/novice';\nimport { oracle } from '../policies/oracle';",
      '../src/engine/index.ts': "export * from './score';",
      '../src/engine/score.ts': 'export const score = 1;',
    };
    const viaRun = { ...sim, '../src/ui/RouteMap.tsx': "import { runGhost } from '../sim/run';" };
    expect(policyEdges(['../src/ui/RouteMap.tsx'], viaRun).edges).toEqual([
      ['../src/sim/run.ts', '../src/policies/novice'],
      ['../src/sim/run.ts', '../src/policies/oracle'],
    ]);
    const viaIndex = { ...sim, '../src/App.tsx': "import { runSim } from './sim';" };
    expect(policyEdges(['../src/App.tsx'], viaIndex).edges).toEqual([
      ['../src/sim/run.ts', '../src/policies/novice'],
      ['../src/sim/run.ts', '../src/policies/oracle'],
    ]);
    const dynamic = { '../src/ui/RouteMap.tsx': 'const module = await import(name);' };
    expect(policyEdges(['../src/ui/RouteMap.tsx'], dynamic).edges).toEqual([['../src/ui/RouteMap.tsx', DYNAMIC_IMPORT]]);
    const clean = { ...sim, '../src/ui/RouteMap.tsx': "import { score } from '../engine';\nimport './index.css';" };
    expect(policyEdges(['../src/ui/RouteMap.tsx'], clean)).toEqual({
      edges: [],
      reached: new Set(['../src/ui/RouteMap.tsx', '../src/engine/index.ts', '../src/engine/score.ts']),
    });
  });

  it('界面不导入 src/sim：run、入口和语言包里写的都会被抓到；引擎、语言包的入口和包名不算', () => {
    expect(simImports('../src/ui/RouteMap.tsx', "import { runGhost } from '../sim/run';")).toEqual(['../sim/run']);
    expect(simImports('../src/App.tsx', "import { runSim } from './sim';")).toEqual(['./sim']);
    expect(simImports('../src/content/zh/ui.ts', "import type { TierResult } from '../../sim/report';")).toEqual(['../../sim/report']);
    expect(simImports('../src/ui/RouteMap.tsx', "import { score } from '../engine';\nimport { useText } from '../content';")).toEqual([]);
    expect(simImports('../src/ui/RouteMap.tsx', "import { simulate } from 'simulator';")).toEqual([]);
  });

  it('只读 View 的检查：结算的 settle、settlementProps 会被抓到；Settlement、verdictOf 这些类型和纯函数、SettlementData 不算', () => {
    expect(worldAccessIn("import { settle } from './settlement';")).toEqual(['settle']);
    expect(worldAccessIn("import { settlementProps, type SettlementData } from './shift';")).toEqual(['settlementProps']);
    expect(worldAccessIn("import { type Settlement, verdictOf } from './settlement';")).toEqual([]);
    expect(worldAccessIn("import type { SettlementData } from './shift';")).toEqual([]);
    expect(worldAccessIn("import { penaltyRows, type ScoreCard } from './settlement';")).toEqual([]);
  });

  it('只读 View 的检查：开工的 View、主界面的数据和上一局都会被抓到；它们的结果的类型、名字更长的不算', () => {
    expect(worldAccessIn("import { boardProps, openingView, type BoardData } from './shift';")).toEqual(['boardProps', 'openingView']);
    expect(worldAccessIn("import { lastRun } from './shift';")).toEqual(['lastRun']);
    expect(worldAccessIn("import { hindsightSegments, lastRunOf } from './settlement';")).toEqual(['hindsightSegments', 'lastRunOf']);
    expect(worldAccessIn("import type { BoardData, ScreenData } from './shift';\nimport { compareRuns, lastRunParts } from './compare';")).toEqual([]);
  });

  it('签名里写着 World、State 或 ShiftModel 的导出函数：收的、交出来的、隔了几行写的都找得到；注释里的、函数体里的、没导出的不算', () => {
    const source = [
      'export function open(seed: string): ShiftModel {',
      '  return fresh(seed);',
      '}',
      "export function board({ world }: Pick<ShiftModel, 'world'>): { readonly view: View } {",
      '  return { view: observe(world, initial(world)) };',
      '}',
      'export function run(',
      '  world: World,',
      '  sizes: { readonly a: number; readonly b: number },',
      '): Card | null {',
      '  return null;',
      '}',
      '/** 从 World 算出来的。 */',
      'export function plain(view: View): number {',
      '  const state: State = back(view);',
      '  return state.now;',
      '}',
      'function hidden(state: State): number {',
      '  return state.now;',
      '}',
      'export function last(state: State): number {',
      '  return state.now;',
      '}',
    ].join('\n');
    expect(worldTakersIn(source)).toEqual(['open', 'board', 'run', 'last']);
  });

  it('只读 View 的检查：本机成绩的 recordKey 会被抓到；records.ts 的函数和类型 RecordKey 不算', () => {
    expect(worldAccessIn("import { recordKey, type RecordKey } from './shift';")).toEqual(['recordKey']);
    expect(worldAccessIn("import { readHome, recordPlay, type RecordKey } from './records';")).toEqual([]);
  });

  it('只读 View 的检查：导入子句里的名字（含类型、别名）、整体导入和动态导入都会被抓到；更长的名字和注释里的不算', () => {
    expect(worldAccessIn("import { observe, type World } from '../engine';")).toEqual(['World', 'observe']);
    expect(worldAccessIn("import type { State as S } from '../engine';")).toEqual(['State']);
    expect(worldAccessIn("import { startShift } from './shift';")).toEqual(['startShift']);
    expect(worldAccessIn("import { shiftLink, type ShiftLink } from './shift';")).toEqual(['shiftLink']);
    expect(worldAccessIn("import * as engine from '../engine';")).toEqual([WHOLE_MODULE]);
    expect(worldAccessIn("const engine = await import('../engine');")).toEqual([DYNAMIC_LOAD]);
    expect(worldAccessIn("const engine = require('../engine');")).toEqual([WHOLE_MODULE]);
    expect(worldAccessIn("import { type RoomStatus, type ScreenProps } from './rooms';")).toEqual([]);
    expect(worldAccessIn("import { type LanguageState, GENERAL_POOL } from '../content';")).toEqual([]);
    expect(worldAccessIn("// import { World } from '../engine';\nimport type { View } from '../engine';")).toEqual([]);
  });

  it('语言包的检查：React（context.ts 以外）、界面和引擎内部文件都会被抓到；引擎对外入口和语言包自己的文件不算', () => {
    const source = [
      "import type { Tier } from '../engine';",
      "import type { UiText } from './types';",
      "import { useState } from 'react';",
      "import type { RoomStatus } from '../ui/rooms';",
      "import type { Params } from '../engine/params';",
    ].join('\n');
    expect(contentImportsOutside('../src/content/index.ts', source)).toEqual(['react', '../ui/rooms', '../engine/params']);
    expect(contentImportsOutside('../src/content/zh/ui.ts', "import type { UiText } from '../types';")).toEqual([]);
  });

  it('语言包的检查：只有 context.ts 能导入 react；入口以外的文件不能导入 context.ts 和入口，入口能导入 context.ts', () => {
    expect(contentImportsOutside('../src/content/index.ts', "import { useContext } from 'react';")).toEqual(['react']);
    expect(contentImportsOutside('../src/content/context.ts', "import { useContext } from 'react';")).toEqual([]);
    expect(contentImportsOutside('../src/content/context.ts', "import { useContext } from 'react-dom';")).toEqual([
      'react-dom',
    ]);
    expect(contentImportsOutside('../src/content/zh/ui.ts', "import { useText } from '../context';")).toEqual(['../context']);
    expect(contentImportsOutside('../src/content/zh/ui.ts', "import { PACKS } from '..';")).toEqual(['..']);
    expect(contentImportsOutside('../src/content/zh/ui.ts', "import { PACKS } from '../index';")).toEqual(['../index']);
    expect(contentImportsOutside('../src/content/languages.ts', "import { useText } from './context.ts';")).toEqual([
      './context.ts',
    ]);
    expect(contentImportsOutside('../src/content/languages.ts', "export { zhPack } from '.';")).toEqual(['.']);
    expect(contentImportsOutside('../src/content/context.ts', "import { App } from '../ui/x';")).toEqual(['../ui/x']);
    expect(contentImportsOutside('../src/content/index.ts', "export { useText } from './context';")).toEqual([]);
    expect(contentImportsOutside('../src/content/languages.ts', "import { zhPack } from './zh';")).toEqual([]);
    expect(
      contentImportsOutside('../src/content/zh/ui.ts', "import { zhDescriptions } from './descriptions';"),
    ).toEqual([]);
  });

  it('界面用语言包只经入口：语言包的内部文件都会被抓到；入口（含写全的 index）、引擎和包名不算', () => {
    const source = [
      "import { useText } from '../content';",
      "import { useText as t } from '../content/index';",
      "import { zhUi } from '../content/zh/ui';",
      "import { LanguageContext } from '../content/context';",
      "import { GENERAL_POOL } from '../content/descriptions.ts';",
      "import { recall } from '../engine';",
      "import { useId } from 'react';",
    ].join('\n');
    expect(contentBypasses('../src/ui/TaskSheet.tsx', source)).toEqual([
      '../content/zh/ui',
      '../content/context',
      '../content/descriptions.ts',
    ]);
    expect(contentBypasses('../src/main.tsx', "import { zhPack } from './content/zh';")).toEqual(['./content/zh']);
    expect(contentBypasses('../src/main.tsx', "import { useText } from './content';")).toEqual([]);
  });
});
