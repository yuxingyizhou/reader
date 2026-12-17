'use client';

import type {ComponentProps, CSSProperties} from 'react';

// Chromium can mistake a password field removed after preview for a changed login.
export default function WereadKey(props:ComponentProps<'input'>){
 const masked=typeof CSS!=='undefined'&&CSS.supports('-webkit-text-security','disc');
 return <input {...props} type={masked?'text':'password'} autoComplete="off"
  autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={1024}
  style={masked?{WebkitTextSecurity:'disc'} as CSSProperties:undefined}
  onCopy={event=>event.preventDefault()} onCut={event=>event.preventDefault()}/>;
}
