import {expect,it,vi} from 'vitest';
import {clientId} from '../../src/lib/client-id';
import {sha256Hex} from '../../src/lib/digest';

it('preserves UUID and book hash formats on HTTP origins', async()=>{
  vi.stubGlobal('crypto',{getRandomValues:crypto.getRandomValues.bind(crypto)});
  try {
    const id=clientId();
    expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    expect(clientId()).not.toBe(id);
    const bytes=new TextEncoder().encode('!abc!').subarray(1,4);
    expect(await sha256Hex(bytes)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  } finally { vi.unstubAllGlobals(); }
});
