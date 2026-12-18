// Accept only a ChatGPT personal profile URL. Never fetch a caller-supplied arbitrary URL.
export function profileHandle(value) {
 let u;try{u=new URL(String(value).trim())}catch{throw Error('請貼上完整 ChatGPT 個人檔案連結。')}
 if(u.origin!=='https://chatgpt.com'||u.username||u.password||u.search||u.hash)throw Error('僅接受 https://chatgpt.com/u/使用者名稱');
 const h=u.pathname.match(/^\/u\/([a-zA-Z0-9][a-zA-Z0-9_.-]{0,63})\/?$/)?.[1];
 if(!h)throw Error('請貼上個人檔案連結，而非對話或工作區的分享連結。');
 return h.toLowerCase();
}
