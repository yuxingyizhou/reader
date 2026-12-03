import type {ReaderSettings} from './types';

export type ReaderViewport={mobile:boolean;tablet:boolean;portrait:boolean};
export const readerPhoneQuery='(max-width: 699px), (max-width: 950px) and (max-height: 500px) and (orientation: landscape) and (pointer: coarse)';

/** Resolve layout for the current viewport without overwriting saved desktop preferences. */
export function resolveReaderPageSettings(settings:ReaderSettings,viewport:ReaderViewport):ReaderSettings{
 if(viewport.mobile)return {...settings,pageMode:'single'};
 if(!viewport.tablet)return settings;
 const mode=settings.tabletPageMode||'auto';
 return {...settings,pageMode:mode==='auto'?(viewport.portrait?'single':'double'):mode};
}
