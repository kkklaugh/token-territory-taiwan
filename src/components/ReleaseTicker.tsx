import {useState} from 'react';

const message='v0.7.1 · 修正地圖選取外框；沙盒開放 368 鄉鎮市區及鄰接戰術預覽，正式戰局暫維持縣市。　｜　每日簽到 500 FP。';

export function ReleaseTicker(){
 const [paused,setPaused]=useState(false);
 return <div className="release-ticker" role="region" aria-label="版本公告">
  <button className="ticker-toggle" aria-label={paused?'播放版本公告':'暫停版本公告'} title={paused?'播放公告':'暫停公告'} onClick={()=>setPaused(p=>!p)}>{paused?'▶':'Ⅱ'}</button>
  <span className="ticker-label">公告</span>
  <div className="ticker-viewport" tabIndex={0} title={message}>
   <div className={'ticker-track '+(paused?'ticker-paused':'')}><span>{message}</span><span aria-hidden="true">{message}</span></div>
  </div>
 </div>
}
