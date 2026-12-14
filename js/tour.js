/* 新手導覽：第一次登入後在首頁自動出現一次；「我的」→「重看新手導覽」可以再看。
   用框框圈出按鈕、旁邊出現說明，按「下一步」往下走，最後一步介紹賣給平台（收購）。 */
(function(){
  const A=()=>window.DL_APP||{};
  const KEY='dl-tour-v1';
  const TXT={
    zh:{skip:'略過',prev:'上一步',next:'下一步',done:'開始使用'},
    en:{skip:'Skip',prev:'Back',next:'Next',done:'Get started'}
  };
  const STEPS=[
    {tab:'home',sel:'.loc',
     zh:['選擇宿舍','切換宿舍，就能只看同一棟的二手物，面交走幾步就到。'],
     en:['Pick your dorm','Switch buildings to see items in your own dorm. The handoff is just a few steps away.']},
    {tab:'home',sel:'.search',
     zh:['搜尋','輸入「檯燈」「電風扇」就找得到，打錯字也會列出相似的商品。'],
     en:['Search','Type “lamp” or “fan”. Even with a typo, we show similar items.']},
    {tab:'home',sel:'.chips',
     zh:['分類','用分類快速篩選家具、電器和收納用品。'],
     en:['Categories','Filter by furniture, appliances and storage in one tap.']},
    {tab:'home',sel:'#homeList .card',
     zh:['商品','點進去看照片、AI 標出的瑕疵、可以面交的時段，還有買二手省下多少碳排放。'],
     en:['Items','Open an item to see photos, AI-marked flaws, meetup slots, and the CO₂ you save by buying it used.']},
    {tab:'home',sel:'.nav .sell',
     zh:['拍照上架','拍正面和背面，AI 幫你填名稱、分類和建議價格，確認後就上架。每個帳號前 3 件免費。'],
     en:['Snap to list','Take a front and back photo. AI fills in the name, category and a suggested price. Your first 3 listings are free.']},
    {tab:'home',sel:'.nav [data-id="msg"]',
     zh:['訊息與交易','買家選好面交時段後在這裡聊天。面交時買家掃賣家的 QR Code，交易才算完成。'],
     en:['Messages & deals','Chat here after a buyer books a meetup slot. At the handoff the buyer scans the seller’s QR code to finish the deal.']},
    {tab:'me',sel:'.countdown',
     zh:['退宿倒數','設定退宿時間，快到時可以一鍵把還沒賣掉的東西打折出清。'],
     en:['Move-out countdown','Set your move-out time. When it gets close, discount everything unsold in one tap.']},
    {tab:'me',sel:'.bbcard',
     zh:['來不及賣？賣給 DormLoop','檯燈、電風扇、椅子、書桌、收納櫃這類熱門品項，平台用上架價 5 折收購。送到 Loop 站點收後就付款給你。'],
     en:['Out of time? Sell it to us','For popular items like lamps, fans, chairs, desks and storage, we pay 50% of your listed price. Bring it to Loop Station and get paid after check-in.']}
  ];

  const css=`
  .tour{position:fixed;inset:0;z-index:9999}
  .tour .tspot{position:fixed;border-radius:16px;box-shadow:0 0 0 9999px rgba(20,23,27,.62);transition:all .25s ease;pointer-events:none}
  .tour .tspot::after{content:'';position:absolute;inset:-3px;border-radius:18px;border:3px solid #F9C975}
  .tour .tbub{position:fixed;background:#fff;color:#1E2A3A;border-radius:18px;padding:16px;box-shadow:0 12px 32px rgba(0,0,0,.28);display:flex;flex-direction:column;gap:8px;font-family:'Noto Sans TC',system-ui,sans-serif;transition:top .25s ease,left .25s ease}
  .tour .tbub b{font-size:17px;font-weight:900}
  .tour .tbub p{margin:0;font-size:14px;line-height:1.65;color:#3D4652}
  .tour .tdots{display:flex;gap:5px}
  .tour .tdots i{width:7px;height:7px;border-radius:4px;background:#DDE4E4}
  .tour .tdots i.on{width:18px;background:#0B9B8A}
  .tour .trow{display:flex;align-items:center;gap:8px;margin-top:4px}
  .tour .trow button{min-height:40px;border-radius:12px;font:inherit;font-size:14px;font-weight:700;padding:0 14px;cursor:pointer}
  .tour .tskip{border:0;background:transparent;color:#5B6470;margin-right:auto;padding-left:0!important}
  .tour .tprev{border:1.5px solid #DDE4E4;background:#fff;color:#1E2A3A}
  .tour .tnext{border:0;background:#0B9B8A;color:#fff}`;
  const st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

  let on=false,idx=0,root=null,started=false,raf=0;
  const lang=()=>(A().S&&A().S.lang==='en')?'en':'zh';
  const done=()=>{try{return localStorage.getItem(KEY)==='1';}catch(e){return false;}};
  const app=()=>document.getElementById('app');

  function target(){const s=STEPS[idx];return document.querySelector(s.sel);}

  function go(i){
    idx=i;const s=STEPS[idx];
    if(A().S.view||A().S.tab!==s.tab){A().S.view=null;A().S.tab=s.tab;A().S.drop=false;A().render();}   // 重畫後 after() 會重新對準
    else place();
  }

  function place(){
    if(!on)return;
    const el=target();
    if(!el){ // 這一步的按鈕不在畫面上（例如首頁沒有商品），直接跳過
      if(idx<STEPS.length-1)return go(idx+1);
      return end();
    }
    el.scrollIntoView({block:'center',inline:'nearest'});
    cancelAnimationFrame(raf);
    raf=requestAnimationFrame(()=>{
      const r=el.getBoundingClientRect(),a=app().getBoundingClientRect(),pad=6;
      const spot=root.querySelector('.tspot'),bub=root.querySelector('.tbub');
      spot.style.top=(r.top-pad)+'px';spot.style.left=(r.left-pad)+'px';
      spot.style.width=(r.width+pad*2)+'px';spot.style.height=(r.height+pad*2)+'px';
      const t=TXT[lang()],s=STEPS[idx][lang()],last=idx===STEPS.length-1;
      bub.innerHTML=`<div class="tdots" aria-hidden="true">${STEPS.map((_,i)=>`<i class="${i===idx?'on':''}"></i>`).join('')}</div>
        <b id="tour-h">${s[0]}</b><p>${s[1]}</p>
        <div class="trow">${last?'':`<button class="tskip" data-t="skip">${t.skip}</button>`}${idx?`<button class="tprev" data-t="prev">${t.prev}</button>`:''}<button class="tnext" data-t="next" style="${last?'margin-left:auto':''}">${last?t.done:t.next}</button></div>`;
      const w=Math.min(a.width-24,340);bub.style.width=w+'px';
      const h=bub.offsetHeight,gap=14;
      let top=r.bottom+pad+gap;
      if(top+h>a.bottom-8)top=r.top-pad-gap-h;            // 下面放不下就放上面
      top=Math.max(a.top+8,Math.min(top,a.bottom-h-8));
      let left=r.left+r.width/2-w/2;
      left=Math.max(a.left+12,Math.min(left,a.right-12-w));
      bub.style.top=top+'px';bub.style.left=left+'px';
      const nb=bub.querySelector('.tnext');if(nb)nb.focus({preventScroll:true});
    });
  }

  function start(){
    if(on)return;on=true;started=true;
    root=document.createElement('div');root.className='tour';
    root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-labelledby','tour-h');
    root.innerHTML='<div class="tspot"></div><div class="tbub"></div>';
    root.addEventListener('click',e=>{
      const b=e.target.closest('[data-t]');if(!b)return;
      const k=b.dataset.t;
      if(k==='skip')end();
      else if(k==='prev')go(Math.max(0,idx-1));
      else if(idx>=STEPS.length-1)end();
      else go(idx+1);
    });
    document.body.appendChild(root);
    go(0);
  }

  function end(){
    on=false;cancelAnimationFrame(raf);
    if(root){root.remove();root=null;}
    try{localStorage.setItem(KEY,'1');}catch(e){}
    if(A().S.tab!=='home'||A().S.view){A().S.view=null;A().S.tab='home';A().render();}
  }

  // 每次畫面重畫後呼叫：導覽中就重新對準；第一次登入、首頁商品載好後自動開始
  function after(){
    if(on){
      const s=STEPS[idx];
      if(A().S.view||A().S.tab!==s.tab){end();return;}   // 使用者跳到別的畫面就結束
      place();return;
    }
    if(started||done())return;
    if(A().S.user&&!A().S.view&&A().S.tab==='home'&&A().S.itemsLoaded&&document.querySelector('.loc')){
      started=true;setTimeout(()=>{if(!A().S.view&&A().S.tab==='home')start();else started=false;},700);
    }
  }

  window.addEventListener('resize',()=>{if(on)place();});
  document.addEventListener('keydown',e=>{
    if(!on)return;
    if(e.key==='Escape'){e.preventDefault();end();}
    else if(e.key==='ArrowRight'){e.preventDefault();idx>=STEPS.length-1?end():go(idx+1);}
    else if(e.key==='ArrowLeft'&&idx){e.preventDefault();go(idx-1);}
  });

  window.DL_TOUR={start,after,end,reset(){try{localStorage.removeItem(KEY);}catch(e){}started=false;}};
})();
