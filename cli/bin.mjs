#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {collect,defaultRoots,deviceId,localDay} from './collect.mjs';
try{
 const {values:v}=parseArgs({options:{token:{type:'string'},url:{type:'string',default:'http://127.0.0.1:5173'},date:{type:'string',default:localDay()},'dry-run':{type:'boolean'},'codex-dir':{type:'string'},'claude-dir':{type:'string'},'gemini-dir':{type:'string'},help:{type:'boolean'}}});
 if(v.help){console.log('token-territory-sync --token <短期同步 Token> [--url http://127.0.0.1:5173] [--date YYYY-MM-DD] [--dry-run]\n可用 --codex-dir / --claude-dir / --gemini-dir 指定資料夾；TOKEN_TERRITORY_SYNC_TOKEN 可取代 --token。');process.exit(0);}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||Number.isNaN(Date.parse(v.date)))throw Error('日期格式錯誤。');
 const roots=defaultRoots();if(v['codex-dir'])roots.codex=[v['codex-dir']];if(v['claude-dir'])roots['claude-code']=[v['claude-dir']];if(v['gemini-dir'])roots['gemini-cli']=[v['gemini-dir']];
 const token=v.token||process.env.TOKEN_TERRITORY_SYNC_TOKEN;
 if(!v['dry-run']&&!token)throw Error('缺少同步 Token，請先在網頁登入並取得。');
 const {rows}=await collect({date:v.date,deviceId:await deviceId(),roots});
 if(v['dry-run']){console.log(JSON.stringify(rows,null,2));process.exit(0);}
 if(!rows.length){console.log('未找到該日支援格式的 usage 紀錄，未上傳任何內容。');process.exit(0);}
 const url=new URL(v.url);
 if(url.username||url.password||url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw Error('同步只支援 HTTPS 或本機 HTTP。');
 const result=await fetch(new URL('/api/sync',url),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(rows),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!result.ok){console.error('同步失敗（HTTP '+result.status+'），請檢查短期 Token、每日上限與伺服器。');process.exit(1);}
 const data=await result.json();
 console.log('完成同步：新增 '+data.event.delta+' Token，獲得 '+data.event.credited+' 火力；目前火力池 '+data.pool+'。重複資料 '+data.event.duplicate+' 筆。');
}catch(e){console.error('無法完成同步。'+(e instanceof Error&&/^(缺少|日期|同步只|裝置)/.test(e.message)?e.message:' 請檢查本機紀錄、CLI 參數與伺服器。'));process.exitCode=1;}
