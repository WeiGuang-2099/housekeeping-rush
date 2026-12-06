/**
 * 中文的房间描述正文，按 ../descriptions.ts 的编号写，经 ./ui.ts 的 descriptions 进语言包。
 * 现在全部是草稿（draft），以后逐条改写；改写定稿的那一条写成 { text: '…', draft: false }，界面不读这个标记。
 *
 * 写作规矩（docs/DESIGN.md 的"写作规范"和"格式"，能机器检查的由 tests/content-descriptions.test.ts 查）：
 * - 一句，或者两三个用逗号隔开的短句；不超过 36 个字（按码位数，标点算一个字），句末不加标点，不换行。
 * - 只写看得见的物件，不写推断和评价，不替客人下结论。
 * - 描述只和房型、线索、脏乱档位绑定，同一条会出现在任何时刻、任何楼层开门的房间里：不写和时刻有关的细节，
 *   不写客人在不在、几点回来，不写贵宾、延迟退房。
 * - 退房房不写客人落下、要登记的私人物品（那是阶段 2 失物事件的事），吃剩的东西和垃圾可以写；任何房间都不写坏了的设施
 *   （报修也是阶段 2 的事件）。续住房可以写客人的东西。
 * - 只有灾难档才写满地、撒满、洒满、洒在、洒了、狼藉、翻倒这类词。
 * - 没有真实的人名、品牌、酒店，避开第一周五条故事线的物件（列表在 docs/DESIGN.md）。
 */

import type { DescriptionId } from '../descriptions';
import type { DescriptionText } from '../types';

/** 一条草稿。 */
const draft = (text: string): DescriptionText => ({ text, draft: true });

export const zhDescriptions: Readonly<Record<DescriptionId, DescriptionText>> = {
  'departure.oneNight.tidy.1': draft('只有一边的被子掀开了，垃圾桶里一张登机牌存根'),
  'departure.oneNight.tidy.2': draft('毛巾叠好摞在浴缸边，用过的杯子洗干净倒扣着'),
  'departure.oneNight.normal.1': draft('两个枕头都压出了坑，遥控器在浴室洗手台上'),
  'departure.oneNight.normal.2': draft('三个空矿泉水瓶，一只拖鞋在门口，另一只在窗台上'),
  'departure.oneNight.disaster.1': draft('床单拖到地上，地毯上一摊红酒印，十二个空易拉罐排成一排'),
  'departure.threeNightsPlus.tidy.1': draft('衣架全朝一个方向挂好，便签本上画着窗外的那棵树'),
  'departure.threeNightsPlus.normal.1': draft('冰箱里剩半盒草莓，烧水壶里泡着一个茶包'),
  'departure.threeNightsPlus.disaster.1': draft('披萨盒在桌上摞了五层，浴缸边围了一圈空汽水瓶，床单上有果酱印'),
  'departure.partyOrFamily.tidy.1': draft('加床收起来靠在墙边，三袋垃圾扎好口放在门后'),
  'departure.partyOrFamily.normal.1': draft('沙发上几根彩带，茶几上一圈杯子印，垃圾袋里一摞纸盘'),
  'departure.partyOrFamily.disaster.1': draft('气球贴满天花板，地毯上撒满亮片，浴缸里是一池化掉的冰'),
  'stayover.business.tidy.1': draft('衬衫按颜色挂在衣柜里，皮鞋并排摆在门口，鞋尖朝外'),
  'stayover.business.tidy.2': draft('茶杯倒扣在托盘上，床头柜上只放着一副耳塞'),
  'stayover.business.normal.1': draft('领带搭在椅背上，床头柜上一张行程单和半包饼干'),
  'stayover.business.normal.2': draft('电脑包靠着床脚，桌上一摞名片用橡皮筋捆着'),
  'stayover.business.disaster.1': draft('文件摊满一床，三根数据线缠在一起，一杯奶茶洒在了文件夹上'),
  'stayover.tourist.tidy.1': draft('两张景区门票夹在镜框边上，行李箱合好立在门口'),
  'stayover.tourist.normal.1': draft('床上摊着一张地图，画了三个圈，旁边一袋还没拆的特产'),
  'stayover.tourist.normal.2': draft('两双运动鞋在门口晾着，桌上一盒明信片，都还是空白的'),
  'stayover.tourist.disaster.1': draft('行李箱敞着，衣服从箱子一路铺到浴室，椅子上搭着一件雨衣'),
  'stayover.family.tidy.1': draft('四把牙刷从大到小插在一个杯子里，玩具都收进了纸箱'),
  'stayover.family.normal.1': draft('加床上趴着一只玩具恐龙，浴缸边一排小黄鸭，地上一只小袜子'),
  'stayover.family.disaster.1': draft('枕头堆成一座城堡，地毯上撒满饼干渣，墙角一辆翻倒的玩具车'),
  'stayover.family.disaster.2': draft('所有毛巾都在浴室地上，沙发垫拼成一条滑梯，果汁洒在地毯上'),
  'stayover.longStay.tidy.1': draft('窗台上一盆绿萝，冰箱里的饭盒都贴着写了星期几的标签'),
  'stayover.longStay.normal.1': draft('书桌上一摞书，衣柜里的衣服比衣架多，门后挂着一个帆布购物袋'),
  'stayover.longStay.disaster.1': draft('快递盒拆了一半堆在桌上，泡面杯在窗台排成一排，地上铺着七份报纸'),
};
