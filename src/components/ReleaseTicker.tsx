import {useState} from 'react';

const message='v0.6.1 · 每日簽到新增 500 FP 基礎補給，昨日有活動即可領取。　｜　v0.6.0 · 四軍軍力、戰略情報及三種地圖模式已上線。';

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
