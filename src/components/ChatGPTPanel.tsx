import {useEffect,useState} from 'react';
import {chatgpt,type ChatGPTStatus,type ChatGPTModel,type ChatGPTResult} from '../game/remote';
const f=(n:number)=>n.toLocaleString('en-US');
const available=()=>location.protocol==='http:'&&location.hostname==='127.0.0.1';
const manage='https://chatgpt.com/settings/usage';

export function ChatGPTPanel({onResult,onBusy,signInOnly=false}:{onResult:(r:ChatGPTResult)=>void;onBusy:(busy:boolean)=>void;signInOnly?:boolean}){
 const [status,setStatus]=useState<ChatGPTStatus|null>(null),[models,setModels]=useState<ChatGPTModel[]>([]),[model,setModel]=useState(''),[prompt,setPrompt]=useState(''),[result,setResult]=useState<ChatGPTResult|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
 useEffect(()=>{if(!available())return;let active=true;chatgpt.status().then(async s=>{
  if(!active)return;setStatus(s);
  if(s.connected&&!signInOnly){const r=await chatgpt.models();if(active){setModels(r.models);setModel(r.models[0]?.slug??'')}}
 }).catch(e=>{if(active)setNotice(e.message)});
 return()=>{active=false}},[signInOnly]);
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);onBusy(true);setNotice('');try{await fn()}catch(e){setNotice(e instanceof Error?e.message:'操作未完成。')}finally{setBusy(false);onBusy(false)}}
 function connect(profile?:string){run(async()=>{const r=await chatgpt.start(profile);const u=new URL(r.url);if(u.origin!=='https://auth.openai.com')throw Error('授權網址無效。');location.assign(r.url)})}
 if(!available())return <div className="chatgpt-section"><div className="notice">真實授權需要本機伺服器。在電腦上執行 <code>npm run dev</code>，開啟 <code>http://127.0.0.1:5173</code>。單檔預覽不會要求你的帳號或金鑰。</div><p className="muted small">公開手機版的 ChatGPT 方案整合需要 OpenAI 另行核准。</p></div>;
 if(!status)return <div className="chatgpt-section"><p className="muted">{notice||'正在檢查本機授權狀態…'}</p></div>;
 const connected=status.connected&&!signInOnly;
 if(!connected)return <div className="chatgpt-section">
  <p className="muted">使用官方 ChatGPT 帳號授權，無需 API Key。僅能取得遊戲內新問答的實際 Token，不讀取 ChatGPT App 既有對話或帳號歷史用量。</p>
  <label className="chatgpt-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>我了解此功能會使用我的 ChatGPT 方案用量；遊戲不會保存問答內容。</span></label>
  {status.profiles.map(p=><div key={p.id} className="chatgpt-profile"><span className="small muted">{p.label}</span><button type="button" data-oai-siwc-button="" className="chatgpt-signin wide" disabled={busy||!confirmed} onClick={()=>connect(p.id)}>Continue with ChatGPT</button></div>)}
  {(!status.profiles.length||!status.signedIn)&&<button type="button" data-oai-siwc-button="" className="chatgpt-signin wide" disabled={busy||!confirmed} onClick={()=>connect()}>Continue with ChatGPT</button>}
  <a className="chatgpt-link" href={manage} target="_blank" rel="noreferrer">Manage usage ↗</a>
  {notice&&<div className="notice">{notice}</div>}
 </div>;
 return <div className="chatgpt-section">
  <div className="chatgpt-account"><div><span className="live-dot"/> <strong>Using ChatGPT plan</strong><p className="muted small">{status.label||'已授權帳號'} · 本機連線</p></div><a className="chatgpt-link" href={manage} target="_blank" rel="noreferrer">Manage usage ↗</a></div>
  {status.welcome&&<div className="chatgpt-welcome"><strong>You're using your ChatGPT plan</strong><p>本遊戲中符合資格的 AI 請求會使用你的 ChatGPT 方案。可到 ChatGPT 設定查看和管理用量。</p><button className="primary wide" disabled={busy} onClick={()=>run(async()=>{await chatgpt.ack();setStatus({...status,welcome:false})})}>Got it · 我了解了</button></div>}
  <p className="muted small">正常學習、創作、問答才會累積火力；完成後依官方回傳的使用量認列。勿為火力刻意增加用量。每次送出均會使用方案額度。</p>
  <label>模型<select value={model} onChange={e=>setModel(e.target.value)} disabled={busy||!models.length}>{models.length?models.map(m=><option key={m.slug} value={m.slug}>{m.display_name}</option>):<option value="">尚未取得可用模型</option>}</select></label>
  <label>AI 問答<textarea rows={4} maxLength={2000} placeholder="例如：請解釋一個我正在學習的概念…" value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={busy}/><span className="muted small">{prompt.length} / 2000</span></label>
  <button className="primary wide" type="button" disabled={busy||status.welcome||!model||prompt.trim().length<2} onClick={()=>run(async()=>{setResult(null);const r=await chatgpt.infer(model,prompt);setResult(r);onResult(r);setPrompt('')})}>{busy?'處理中，等待完整回應…':'送出問答 · 使用 ChatGPT 方案'}</button>
  {result&&<div className="chatgpt-result"><div className="chatgpt-metrics">{[['Prompt',result.usage.input_tokens],['Output',result.usage.output_tokens],['Total',result.usage.total_tokens]].map(([l,n])=><div key={l}><span>{l} Tokens</span><strong>{f(Number(n))}</strong></div>)}</div><div className="sync-result"><span>{result.duplicate?'回應重複，未認列':result.credited<result.usage.total_tokens?'部分認列（每日上限）':'實際用量已認列'}</span><strong>+{f(result.credited)} FP</strong></div><div className="chatgpt-answer">{result.text||'回應已完成。'}</div></div>}
  {notice&&<div className="notice">{notice}</div>}
  {(!models.length||notice)&&<button className="outline wide" disabled={busy} onClick={()=>run(async()=>{const r=await chatgpt.models();setModels(r.models);setModel(r.models[0]?.slug??'')})}>重新取得模型</button>}
  <p className="muted small">新問答會送至 OpenAI；統計與去重雜湊保存在本機。原型每日最多 20 次請求，與 CLI 共用 250,000 Token 火力上限。</p>
  <button className="outline wide" type="button" disabled={busy} onClick={()=>run(async()=>{const r=await chatgpt.disconnect();setStatus({...status,connected:false});setModels([]);setResult(null);setNotice(r.revoked?'已解除授權。':'本機已清除憑證，遠端撤銷未確認；可至 ChatGPT 管理授權。')})}>解除 ChatGPT 授權</button>
 </div>
}
