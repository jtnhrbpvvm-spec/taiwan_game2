"use strict";
(() => {
  const cached = [
    {name:'普通',hp:100,attack:100,density:100,elite:5,bossRespawn:100,reward:100,expReward:100},
    {name:'困難',hp:160,attack:135,density:125,elite:7,bossRespawn:80,reward:130,expReward:100},
    {name:'地獄',hp:300,attack:200,density:150,elite:9,bossRespawn:65,reward:180,expReward:100},
    {name:'煉獄',hp:550,attack:280,density:200,elite:11,bossRespawn:50,reward:250,expReward:100},
  ];
  const num = n => Number.isFinite(n) ? n : 100, x = n => '×' + num(n) / 100;
  window.RoomDifficulty = {
    name: tier => cached[tier]?.name || cached[0].name,
    draw({ tiers, map, levels = [], privateRoom = true }) {
      const box = document.getElementById('difficulty-info'); if (!box) return;
      const data = Array.isArray(tiers) && tiers.length === 4 ? tiers : cached;
      const signature = JSON.stringify([data,map?.id,map?.coreLevelMax,levels,privateRoom]);
      if (box.dataset.signature === signature) return; box.dataset.signature = signature;
      box.replaceChildren();
      const desc = document.createElement('div'); desc.className = 'hint';
      desc.textContent = privateRoom ? '私人房：開房時套用難度；換難度會重開一間房。補給、復活後返回原房，原房已消失時以設定難度重開。' : '公開／一般房不能指定難度；下表為私人房加成。'; box.append(desc);
      const source = document.createElement('div'); source.className='hint'; source.textContent=Array.isArray(tiers)?'以下倍率取自目前遊戲載入的難度資料。':'以下倍率取自本機新版遊戲快取；連上遊戲後以遊戲載入資料為準。'; box.append(source);
      const wrap = document.createElement('div'); wrap.style.cssText = 'overflow-x:auto;margin-top:8px';
      const table = document.createElement('table'); table.style.cssText = 'border-collapse:collapse;width:100%;font-size:12px;white-space:nowrap;text-align:right';
      const head = document.createElement('tr');
      for (const name of ['難度','怪物血量','怪物攻擊','怪物數量','菁英比例','首領重生間隔','經驗','掉寶']) { const th = document.createElement('th'); th.textContent = name; th.style.cssText = 'padding:5px;border-bottom:1px solid #5a4a30'; head.append(th); } table.append(head);
      for (const d of data) { const tr = document.createElement('tr');
        for (const text of [d.name,x(d.hp),x(d.attack),x(d.density),num(d.elite)+'%',x(d.bossRespawn),x(d.expReward ?? d.reward),x(d.reward)]) { const td = document.createElement('td'); td.style.cssText = 'padding:5px;border-bottom:1px solid #3a2f20'; td.textContent = text; tr.append(td); } table.append(tr); }
      wrap.append(table); box.append(wrap);
      const note = document.createElement('div'); note.className = 'hint';
      note.textContent = '倍率均以普通私人房為基準；首領重生間隔 ×0.8／×0.65／×0.5 代表縮短 20%／35%／50%。菁英比例是遊戲難度資料的百分比，並非掉寶率。經驗與掉寶分開計算（新版經驗倍率均為 ×1）；掉寶欄是難度收益倍率，不代表每種稀有物品的掉落機率。'; box.append(note);
      const limit = document.createElement('div'); limit.className = 'hint';
      const known = levels.filter(Number.isFinite), max = known.length ? Math.max(...known) : null;
      const cap = Number.isFinite(map?.coreLevelMax) ? map.coreLevelMax + 20 : null;
      limit.textContent = '收益限制：隊伍最高等級（單人看自己）超過地圖核心怪物最高等級 20 級時，沒有難度收益加成；怪物仍維持所選難度。' + (cap !== null ? ` 此圖收益加成上限 Lv.${cap}。` : '') + (max !== null && cap !== null ? ` 目前最高 Lv.${max}：${max > cap ? '超過上限，沒有難度收益加成' : '符合等級條件'}。` : '');
      if (max !== null && cap !== null && max > cap) limit.style.color = '#ffb46a'; box.append(limit);
    },
  };
})();
