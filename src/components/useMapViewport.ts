import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent} from 'react';

export type Point={x:number;y:number};
export type MapView={scale:number;x:number;y:number};
const W=600,H=732,MAX=12;
export const homeView:MapView={scale:1,x:0,y:0};
const limit=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
export function restrict(v:MapView):MapView{
 const scale=limit(v.scale,1,MAX);
 return {scale,x:limit(v.x,W*(1-scale),0),y:limit(v.y,H*(1-scale),0)};
}
export function zoomAt(v:MapView,scale:number,anchor:Point):MapView{
 const factor=limit(scale,1,MAX)/v.scale;
 return restrict({scale:v.scale*factor,x:anchor.x-(anchor.x-v.x)*factor,y:anchor.y-(anchor.y-v.y)*factor});
}
export function locateView(point:[number,number],scale=4):MapView{return restrict({scale,x:W/2-point[0]*scale,y:H/2-point[1]*scale});}
const mid=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
export function useMapViewport(){
 const svg=useRef<SVGSVGElement>(null),[view,setView]=useState<MapView>(homeView),[dragging,setDragging]=useState(false);
 const pointers=useRef(new Map<number,Point>()),gesture=useRef<{start:Point;previous:Point;drag:boolean;distance?:number}|null>(null),suppressClick=useRef(false);
 const point=(x:number,y:number):Point=>{
  const el=svg.current,ctm=el?.getScreenCTM();if(!el||!ctm)return {x,y};
  const p=el.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(ctm.inverse());return {x:q.x,y:q.y};
 };
 const zoom=(factor:number)=>setView(v=>zoomAt(v,v.scale*factor,{x:W/2,y:H/2}));
 const reset=()=>setView(homeView);
 const locate=(p:[number,number])=>setView(locateView(p));
 useEffect(()=>{
  const el=svg.current;if(!el)return;
  const wheel=(e:WheelEvent)=>{e.preventDefault();const p=point(e.clientX,e.clientY);setView(v=>zoomAt(v,v.scale*Math.exp(-e.deltaY*.0019),p))};
  el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel);
 },[]);
 function down(e:ReactPointerEvent<SVGSVGElement>){
  if(e.button!==0&&e.pointerType==='mouse')return;
  const p=point(e.clientX,e.clientY),a=pointers.current;
  if(!a.size){suppressClick.current=false;gesture.current={start:p,previous:p,drag:false}}
  a.set(e.pointerId,p);
  if(a.size===2){const [one,two]=a.values();gesture.current={start:mid(one,two),previous:mid(one,two),distance:distance(one,two),drag:true};suppressClick.current=true;setDragging(true);for(const id of a.keys())try{e.currentTarget.setPointerCapture(id)}catch{/* pointer ended */}}
 }
 function move(e:ReactPointerEvent<SVGSVGElement>){
  const a=pointers.current,g=gesture.current;if(!g||!a.has(e.pointerId))return;
  const p=point(e.clientX,e.clientY);a.set(e.pointerId,p);
  if(a.size===2){
   const [one,two]=a.values(),m=mid(one,two),d=distance(one,two),last=g.previous,ratio=g.distance&&g.distance>0?d/g.distance:1;
   g.previous=m;g.distance=d;setView(v=>{const z=zoomAt(v,v.scale*ratio,last);return restrict({...z,x:z.x+m.x-last.x,y:z.y+m.y-last.y})});return;
  }
  if(a.size!==1)return;
  if(!g.drag&&distance(g.start,p)<6)return;
  if(!g.drag){g.drag=true;suppressClick.current=true;setDragging(true);try{e.currentTarget.setPointerCapture(e.pointerId)}catch{/* pointer ended */}}
  const dx=p.x-g.previous.x,dy=p.y-g.previous.y;g.previous=p;
  setView(v=>restrict({...v,x:v.x+dx,y:v.y+dy}));
 }
 function up(e:ReactPointerEvent<SVGSVGElement>){
  const a=pointers.current;a.delete(e.pointerId);if(!a.size){gesture.current=null;setDragging(false)}
  else if(a.size===1){const [p]=a.values();gesture.current={start:p,previous:p,drag:true}}
 }
 return {svg,view,dragging,zoom,reset,locate,down,move,up,suppressClick};
}
