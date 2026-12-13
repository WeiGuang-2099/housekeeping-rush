/**
 * 一班的链接（docs/DESIGN.md 技术架构的"网址"）：网址的查询串写成 ?seed=…&tier=…，这里负责解析、规范化和写回。
 *
 * 1. 规范的网址：查询串先 seed，再 tier，别的参数按原来的写法和顺序跟在后面；同名的 seed、tier 只留第一个（按解码以后的
 *    名字认，例如 se%65d 也是 seed）。路径和 # 后面不动。tier 总是写出来，标准档也写。seed 和 tier 的编码交给
 *    URLSearchParams：空格写成 +，+ & = # / % 和中文都转义。别的参数一个字都不改（不解码再编码：URLSearchParams 按 UTF-8
 *    解码，例如 from=%D6%D0 这种别的编码写的参数会被改成替换字符），只去掉 && 留下的空段。
 * 2. 读种子（normalizeSeed）：取第一个 seed 参数（URLSearchParams 已经解码），去掉首尾空白；超过 MAX_SEED_LENGTH 个码位时
 *    按码位截成前 MAX_SEED_LENGTH 个，再去掉末尾空白；结果是空串就当没带。按码位截不会切开代理对；不按字素截，各家浏览器
 *    分字素的规则可能不同。URLSearchParams 按 UTF-8 解码，坏的字节解成 U+FFFD，读出来的串总是完整的字符。
 *    规范的种子：非空、首尾没有空白、不超过 MAX_SEED_LENGTH 个码位。对它再规范化一次不变，写进网址再读回来也不变。
 *    大小写、中文、中间的空格原样保留。去首尾空白和截短是"任意字符串都是 generate 的合法输入"在网址上的两条例外。
 *    写网址之前（linkHref、shareHref）还查种子里没有不成对的代理项：从网址读出来的种子一定没有，调用方自己拼的才可能有，
 *    这种种子写进网址会变成替换字符，读回来就不是同一班了。
 * 3. 读档（normalizeTier）：取第一个 tier 参数，去首尾空白再转小写；是 PARAMS 自己的键（Object.hasOwn，原型上的
 *    toString 之类不算）就用它，否则给 null，由 resolveLink 补上 DEFAULT_TIER（标准档）。
 * 4. 没带种子时调用传进来的 makeSeed（浏览器里是 address.ts 的 newSeed），所以只带档、不带种子的链接（例如 ?tier=weekend）
 *    每次打开都是这一档的新一班；没带有效的种子时首页可以选难度（hasSeed，address.ts 的 openLanding），先选中的就是
 *    网址里的这一档。批量模拟的局可以直接打开：?seed=sim-0&tier=standard。
 * 5. 随机种子（randomSeed）：SEED_LENGTH 个 32 位无符号整数，每个按 value % 30 从 SEED_ALPHABET 取一个字符。2^32 除以 30
 *    余 16，前 16 个字符的概率相对多出 30/2^32（约十亿分之七），可以不管，所以不用拒绝采样。随机种子在网址里原样出现，不用转义。
 * 6. 复制出去的链接（shareHref）只带来源、路径、seed 和 tier：不带别的参数（转发时被加上的 from、fbclid、utm 之类）、
 *    # 后面和网址里的用户名、密码。
 *
 * 纯函数：不碰浏览器的全局对象，不读系统时间，没有随机数，只用 URL 和 URLSearchParams（Node 里也有），在 Node 里直接测。
 * 随机数由调用方传进来：randomSeed 的参数、resolveLink 的 makeSeed。
 * 这里的常数（字母表、6、64、标准档）是界面的常数，不是游戏规则，不改变任何种子生成的世界，所以不放进 params.ts
 * （硬约束 6 管的是引擎和策略里的数值，timelineModel.ts 的 LABEL_SPAN 是先例）。
 */

import { PARAMS, type Tier } from '../engine';

export const SEED_PARAM = 'seed';
export const TIER_PARAM = 'tier';
/** 没带档或者档不认识时用的档。 */
export const DEFAULT_TIER: Tier = 'standard';
/** 随机种子的字符：2 到 9，小写字母去掉 i、l、o、u，共 30 个。 */
export const SEED_ALPHABET = '23456789abcdefghjkmnpqrstvwxyz';
/** 随机种子有几个字符。 */
export const SEED_LENGTH = 6;
/** 种子最多多少个码位，更长的截掉后面。 */
export const MAX_SEED_LENGTH = 64;

/** 一班的链接：种子和难度档，键的顺序固定为 seed、tier。 */
export interface ShiftLink {
  readonly seed: string;
  readonly tier: Tier;
}

/** value 是不是一个难度档的名字：PARAMS 自己的键才算。 */
export function isTier(value: string): value is Tier {
  return Object.hasOwn(PARAMS, value);
}

/** 网址里 tier 参数的值对应的难度档：去首尾空白再转小写；没带（null）或者不认识的给 null。 */
export function normalizeTier(raw: string | null): Tier | null {
  if (raw === null) return null;
  const value = raw.trim().toLowerCase();
  return isTier(value) ? value : null;
}

/** 网址里 seed 参数的值对应的种子，规则见文件开头第 2 条；没带（null）或者去掉空白以后是空的给 null。 */
export function normalizeSeed(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  const points = Array.from(trimmed);
  const seed = points.length > MAX_SEED_LENGTH ? points.slice(0, MAX_SEED_LENGTH).join('').trimEnd() : trimmed;
  return seed === '' ? null : seed;
}

/** 查询串（前面带不带问号都行）给出的这一班；没带有效的种子才调用 makeSeed，正好一次。 */
export function resolveLink(search: string, makeSeed: () => string): ShiftLink {
  const params = new URLSearchParams(search);
  const seed = normalizeSeed(params.get(SEED_PARAM)) ?? makeSeed();
  const tier = normalizeTier(params.get(TIER_PARAM)) ?? DEFAULT_TIER;
  return { seed, tier };
}

/** 查询串里有没有有效的种子（normalizeSeed 不为 null）：有的话 resolveLink 用它，不调用 makeSeed。首页据此定能不能选难度。 */
export function hasSeed(search: string): boolean {
  return normalizeSeed(new URLSearchParams(search).get(SEED_PARAM)) !== null;
}

/** 地址栏的规范写法：seed、tier 在前，别的参数按原来的写法跟在后面，路径和 # 后面不动（文件开头第 1 条）。 */
export function linkHref(href: string, link: ShiftLink): string {
  checkLink(link);
  const url = new URL(href);
  const others = url.search
    .slice(1)
    .split('&')
    .filter((piece) => piece !== '' && !isLinkParam(piece));
  url.search = [linkQuery(link), ...others].join('&');
  return url.href;
}

/** 复制出去的链接：同一个来源和路径，查询串只有 seed 和 tier，没有 # 后面，也没有用户名和密码。 */
export function shareHref(href: string, link: ShiftLink): string {
  checkLink(link);
  const url = new URL(href);
  url.username = '';
  url.password = '';
  url.search = linkQuery(link);
  url.hash = '';
  return url.href;
}

/** seed 和 tier 两个参数，按 URLSearchParams 编码。 */
function linkQuery(link: ShiftLink): string {
  return new URLSearchParams([
    [SEED_PARAM, link.seed],
    [TIER_PARAM, link.tier],
  ]).toString();
}

/** 查询串里的一段（不含 &）是不是 seed 或 tier：按 URLSearchParams 解码以后的名字认，和 resolveLink 读的是同一个。 */
function isLinkParam(piece: string): boolean {
  const [name] = [...new URLSearchParams(piece).keys()];
  return name === SEED_PARAM || name === TIER_PARAM;
}

/** 把 SEED_LENGTH 个 32 位无符号整数写成随机种子，规则见文件开头第 5 条。 */
export function randomSeed(words: Uint32Array): string {
  if (words.length !== SEED_LENGTH) throw new Error(`网址：随机种子要 ${SEED_LENGTH} 个整数，给了 ${words.length} 个`);
  return Array.from(words, (word) => SEED_ALPHABET.charAt(word % SEED_ALPHABET.length)).join('');
}

/**
 * 写网址之前的防呆：种子要是规范的、没有不成对的代理项，档要认识。调用方传错了马上暴露，不写出一个读回来变了样的网址。
 * 不成对的代理项用 encodeURIComponent 认：它遇到就抛 URIError，这里换成自己的报错。
 */
function checkLink(link: ShiftLink): void {
  if (normalizeSeed(link.seed) !== link.seed) throw new Error(`网址：种子 ${JSON.stringify(link.seed)} 不是规范的写法`);
  try {
    encodeURIComponent(link.seed);
  } catch {
    throw new Error(`网址：种子 ${JSON.stringify(link.seed)} 里有不成对的代理项，写进网址读回来会变样`);
  }
  if (!isTier(link.tier)) throw new Error(`网址：不认识的难度档 ${JSON.stringify(link.tier)}`);
}
