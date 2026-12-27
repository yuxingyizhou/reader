export const levels=['hires','lossless','exhigh','higher','standard'] as const;
export type Level=typeof levels[number];
export type Quality='auto'|Level;
export const qualityNames:Record<Quality,string>={auto:'自动最高',hires:'Hi-Res',lossless:'无损',exhigh:'极高',higher:'较高',standard:'标准'};
export function isLevel(value:unknown):value is Level{return levels.some(level=>level===value)}
export function lower(level:Level):Level|undefined{return levels[levels.indexOf(level)+1]}
