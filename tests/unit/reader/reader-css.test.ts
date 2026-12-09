import {it,expect} from 'vitest';
import {sanitizeReaderCss} from '../../../src/lib/reader/reader-css';
const resources={url:async(path:string)=>path==='EPUB/a.png'?'blob:fixture-image':'',dispose(){}};
it('keeps typography and rewrites only declared local image resources',async()=>{const css=await sanitizeReaderCss('p{color:#123;font-size:18px;background:url(a.png)}','EPUB/main.css',resources);expect(css).toContain('font-size:18px');expect(css).toContain('blob:fixture-image');});
it('drops imports, escaping functions, custom properties and remote URLs',async()=>{const css=await sanitizeReaderCss('@import "https://evil.invalid/a"; p{background:url(//evil.invalid/t);--remote:url(https://evil.invalid/x);background-image:image-set("https://evil.invalid/y" 1x);behavior:url(x.htc);color:red}','EPUB/main.css',resources);expect(css).not.toMatch(/evil|@import|behavior|image-set|--remote/);expect(css).toContain('color:red');});
