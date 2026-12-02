import type {ReaderSettings} from './types';

export type ReaderViewport={mobile:boolean;tablet:boolean;portrait:boolean};

/** Resolve layout for the current viewport without overwriting saved desktop preferences. */
export function resolveReaderPageSettings(settings:ReaderSettings,viewport:ReaderViewport):ReaderSettings{
 if(viewport.mobile)return {...settings,pageMode:'single'};
 if(!viewport.tablet)return settings;
 const mode=settings.tabletPageMode||'auto';
 return {...settings,pageMode:mode==='auto'?(viewport.portrait?'single':'double'):mode};
}
