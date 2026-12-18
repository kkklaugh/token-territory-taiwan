import type {Game,Battle} from './types';
import {cloud,cloudMode} from './cloud';
export async function request<T>(route:string,body?:unknown):Promise<T>{
 if(location.protocol==='file:')throw Error('離線預覽僅支援沙盒；請執行 npm run dev 啟動同步伺服器。');
 const r=await fetch('/api/'+route,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 let data;try{data=await r.json();}catch{throw Error('本機伺服器尚未啟動。');}
 if(!r.ok)throw Error(data.error||'操作失敗');return data;
}
const localRemote={login:(name:string,password:string,register:boolean)=>request<{me:string;game:Game}>(register?'register':'login',{name,password}),state:()=>request<{me:string;game:Game}>('state'),token:()=>request<{token:string;expires:number}>('sync-token',{}),logout:()=>request('logout',{}),deploy:(regionId:string,amount:number)=>request<{game:Game;event:Battle}>('deploy',{regionId,amount})};
export const remote=cloudMode?{...localRemote,state:cloud.state,token:cloud.token,logout:cloud.logout,deploy:cloud.deploy}:localRemote;
export type ChatGPTStatus={connected:boolean;label:string|null;signedIn:boolean;welcome:boolean;profiles:{id:string;label:string}[]};
export type ChatGPTModel={slug:string;display_name:string};
export type ChatGPTResult={game:Game;event:import('./types').SyncEvent|null;credited:number;duplicate:boolean;usage:{input_tokens:number;output_tokens:number;total_tokens:number};text:string};
export const chatgpt={
 status:()=>request<ChatGPTStatus>('chatgpt/status'),
 start:(profileId?:string)=>request<{url:string}>('chatgpt/start',{profileId}),
 ack:()=>request<{ok:boolean}>('chatgpt/ack',{}),
 models:()=>request<{models:ChatGPTModel[]}>('chatgpt/models'),
 infer:(model:string,prompt:string)=>request<ChatGPTResult>('chatgpt/infer',{model,prompt}),
 disconnect:()=>request<{revoked:boolean}>('chatgpt/disconnect',{})
};
