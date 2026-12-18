import {useEffect,useState} from 'react';
import {cloud} from '../game/cloud';
import {day} from '../../shared/rules.mjs';
import {profileHandle} from '../../shared/profile.mjs';
import type {ProfileClaim} from '../game/types';
const f=(n:number)=>n.toLocaleString('en-US');
export function ProfilePanel({onAdvanced,onUpdate,run,busy}:{onAdvanced:()=>void;onUpdate:()=>Promise<void>;run:(fn:()=>Promise<void>)=>Promise<void>;busy:boolean}){
 const [claim,setClaim]=useState<ProfileClaim|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(''),[url,setUrl]=useState(''),[usageDate,setUsageDate]=useState(day());
 async function read(){const r=await cloud.profile();setClaim(r);if(r?.url)setUrl(r.url);if(r?.pending)setUsageDate(r.usageDate);setReady(true);setError('');}
 useEffect(()=>{let active=true;cloud.profile().then(r=>{if(active){setClaim(r);setUrl(r?.url??'');if(r?.pending)setUsageDate(r.usageDate);setReady(true)}}).catch(e=>{if(active){setError(e.message||'暫時無法取得同步狀態。');setReady(true)}});return()=>{active=false}},[]);
 async function request(){const handle=profileHandle(url);const r=await cloud.requestProfile(handle,claim?.verified?usageDate:day());setClaim(r);setUrl(r.url);}
 const status=claim?.pending?'等待讀取用量':claim?.verified?'已同步':'尚未同步';
 return <div className="profile-sync">
  <div className="profile-intro"><div className="profile-source-icon" aria-hidden="true">↗</div><div><h3>ChatGPT 個人檔案</h3><p>分享連結，不需安裝工具或提供 API Key。</p></div><span className={'profile-status '+(claim?.verified&&!claim?.pending?'confirmed':'')}>{status}</span></div>
  <div className="profile-alert"><strong>公開檔案同步 · 測試階段</strong><p>只需貼上連結，不用修改個人簡介。完整活動數據需要登入 ChatGPT 才能查看；目前仍待管理者讀取實際每日用量，未取得資料前不入帳。</p></div>
  {!ready?<p className="small muted">讀取綁定狀態…</p>:error?<><div className="notice">{error}</div><button className="outline wide" disabled={busy} onClick={()=>run(read)}>重新載入</button></>:<>
  <form onSubmit={e=>{e.preventDefault();void run(request)}}>
   <label>個人檔案連結<input type="url" placeholder="https://chatgpt.com/u/your-name" value={url} disabled={busy||!!claim?.verified} required onChange={e=>setUrl(e.target.value)}/></label>
   {!claim?.verified&&!claim?.pending&&<a className="profile-link" href="https://chatgpt.com/profile" target="_blank" rel="noreferrer">取得公開個人檔案連結 ↗</a>}
   {!claim?.pending&&!claim?.verified&&<button type="submit" className="primary wide" disabled={busy||!url.trim()}>同步今日用量</button>}
   {claim?.pending&&!claim.verified&&url!==claim.url&&<button type="submit" className="outline wide" disabled={busy||!url.trim()}>更新連結並同步</button>}
   {claim?.verified&&!claim.pending&&<label>核對日期<input type="date" value={usageDate} max={day()} disabled={busy} onChange={e=>setUsageDate(e.target.value)} required/></label>}
   {claim?.verified&&!claim.pending&&<button type="submit" className="primary wide" disabled={busy}>申請同步最新用量</button>}
  </form>
  {claim&&<>
   <a className="profile-link" href={claim.url} target="_blank" rel="noreferrer">查看同步來源 ↗</a>
   {claim.pending&&<div className="proof-panel"><strong>{claim.usageDate} · 等待當日用量</strong><span>同步連結已送出。不需額外驗證碼。取得實際可核對的數字後才會入帳。</span></div>}
   {claim.verified&&<div className="profile-stats"><div><span>上次核對 {claim.baselineDate??''} </span><strong>{f(claim.baseline??0)} <small>Token</small></strong></div><div><span>上次新增火力</span><strong className="positive">+{f(claim.lastCredited)} <small>FP</small></strong></div></div>}
   <div className="modal-actions"><button className="outline" disabled={busy} onClick={()=>run(async()=>{await read();await onUpdate()})}>更新核對狀態</button>{claim.pending&&<button className="text-button" disabled={busy} onClick={()=>run(async()=>{const result=await cloud.cancelProfile();setClaim(result);setUrl(result?.url??'');})}>取消申請</button>}</div>
  </>}
  <p className="small muted">測試版不驗證個人檔案所有權，請僅提供自己的連結。首次同步認列當日用量（扣除已認列的同日 CLI 火力），之後僅認列新增值；每日上限 250,000 Token。首次成功同步後停用 CLI 入帳，避免重複計分。純聊天訊息數暫不計分。</p>
  </>}
  <div className="modal-divider"/>
  <button className="outline wide" disabled={busy||!!claim?.verified} onClick={onAdvanced}>{claim?.verified?'CLI 已停用（防重複計分）':'進階選項：電腦 CLI 同步'}</button>
  <p className="small muted">官方 ChatGPT OAuth 訂閱額度授權仍待 OpenAI 開通。</p>
 </div>;
}
