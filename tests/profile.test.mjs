import {expect,it} from 'vitest';
import {profileHandle} from '../shared/profile.mjs';
it('normalizes only canonical ChatGPT personal profile links',()=>{
 expect(profileHandle(' https://chatgpt.com/u/User123/ ')).toBe('user123');
 for(const link of ['https://chatgpt.com.evil.test/u/User','https://chatgpt.com/share/abc','https://chatgpt.com/w/a/b','https://chatgpt.com/u/a?token=secret','https://chatgpt.com/u/a#x','http://chatgpt.com/u/a','https://user:pass@chatgpt.com/u/a','https://chatgpt.com/u/a/b'])expect(()=>profileHandle(link)).toThrow();
});
