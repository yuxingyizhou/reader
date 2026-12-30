export const periods={auto:'自然流逝',dawn:'清晨',day:'正午',dusk:'黄昏',night:'夜晚'};
export const skies={auto:'自然变化',clear:'晴朗',cloud:'多云',rain:'小雨',storm:'雷雨',fog:'雾',wind:'大风',snow:'下雪'};
export type Period=keyof typeof periods;
export type Weather=keyof typeof skies;
export type Climate={period:Period;weather:Weather};
