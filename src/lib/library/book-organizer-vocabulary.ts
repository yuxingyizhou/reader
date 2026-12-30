import type {OrganizerTerm} from './book-organizer';

import {bookCategories} from '../bookshelf/categories';

const vocabulary = [
 ['literature','文学','小说、诗歌、戏剧及其评论','小说','诗歌','戏剧','文学批评'],
 ['history','历史与传记','历史事件、历史叙事及人物生平','中国史','世界史','口述史','人物生平'],
 ['philosophy','哲学与宗教','哲学论证、思想传统及宗教','伦理学','认识论','思想史','宗教信仰'],
 ['society','社会与政治','社会结构、劳动、政治和公共事务','劳动','社会阶层','公共政策','国际关系'],
 ['economics','经济与商业','经济制度、金融及商业活动','政治经济学','金融','组织管理','消费文化'],
 ['psychology','心理与教育','心理机制、学习与教育','认知','情绪','学习方法','儿童发展'],
 ['science','科学与自然','自然科学、数学及科学方法','数学','科学方法','生命科学','生态环境'],
 ['technology','技术与工程','技术原理、工程实践及历史','人工智能','计算机','系统工程','技术史'],
 ['arts','艺术与设计','艺术作品、媒介及设计实践','视觉艺术','建筑','音乐','电影'],
 ['health','健康与生活','健康、身体活动和生活实践','医学','营养','运动','日常技能'],
 ['language','语言与写作','语言研究、阅读、写作与翻译','语言学','阅读方法','写作','翻译'],
 ['geography','地理与旅行','地域、旅行、城市及地方文化','地理','旅行','城市','地方文化']
] as const;

const ids=['literature','history','other','philosophy','technology','geography'];
const definitions=['小说、诗歌、戏剧及文学评论','历史事件、历史叙事与人物生平','已确认主题但不属于其他五类的书籍','哲学论证、思想传统和宗教','科学方法、数学、计算机及工程技术','地理、旅行、生命科学与自然环境'];
export const organizerCategories:OrganizerTerm[]=bookCategories.map((label,i)=>({
 id:'category-'+ids[i],label,kind:'category',definition:definitions[i]
}));
export function withBookCategories(terms:OrganizerTerm[]){
 const fixed=new Set(organizerCategories.flatMap(t=>[t.label,t.id]));
 return [...organizerCategories,...terms.filter(t=>t.kind!=='category'&&!fixed.has(t.label)&&!fixed.has(t.id))];
}
export const organizerStarterTerms=withBookCategories(vocabulary.flatMap(([id,,, ...topics]) => [
 ...topics.map((topic,index): OrganizerTerm => ({id:'topic-'+id+'-'+(index+1),kind:'topic',label:topic,definition:'以'+topic+'为明确且重要的内容主题'}))
]));
