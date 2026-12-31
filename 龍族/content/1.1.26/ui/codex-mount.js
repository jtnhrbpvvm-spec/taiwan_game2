"use strict";
// 小百科「坐騎鞍」分類（1.1.17，使用者 2026-12-17）。資料照遊戲 v1.3.5337 程式整理：
//   session-*.js 的坐騎設定（saddlePower、movpStep、riderLevels、saddleHp…）、新鞍與三國名駒由幻騎之鞍複製改名，
//   boot-*.js 的「如何取得」與騎乘移動力算法。codex-data.js（v1.3.5066）只有前三副鞍，所以這裡自己帶一份。
(() => {
  const C = {
    saddlePower: [0, 50, 60, 70, 75, 80, 85, 90, 95, 95, 80, 90, 85, 75, 80, 85, 90],
    movpStep: [0, 8, 9, 10, 10, 11, 11, 12, 12, 12, 11, 12, 11, 10, 11, 11, 12],
    movpBase: 10, movpCap: 310, movpDiv: 30, rateNum: 3, rateDen: 10, enhanceMove: 1, enhanceMoveMax: 10,
    riderLevels: [[0, 0, 0], [51, 61, 71], [76, 86, 96], [100, 120, 160], [105, 120, 130], [110, 125, 135], [115, 130, 140], [120, 135, 145], [125, 140, 150], [125, 140, 150], [110, 125, 135], [120, 135, 145], [115, 130, 140], [105, 120, 130], [110, 125, 135], [115, 130, 140], [120, 135, 145]],
    saddleHp: [0, 300, 400, 500, 550, 600, 650, 700, 700, 700, 600, 700, 650, 550, 600, 650, 700],
    phantomBossOdds: 30000, newSaddleBossOdds: 50000, worldBossOdds: 2000, borderWarSteedOdds: 1000, borderWarMvpSteedOdds: 100,
  };
  const GLOW = { 4: "冰霜", 5: "火焰", 6: "雷電", 7: "煙霧", 8: "聖光", 9: "餘燼", 10: "水紋", 11: "暗影", 12: "電光" };
  const BOX = "龍息躲避戰寶盒";
  // [編號, 名稱, 階, 攻擊, 浮動, AC, 首領掉落 [地圖, 首領]]
  const LIST = [
    [8041, "馬鞍", 1, 0, 0, 15],
    [8042, "狂牛之鞍", 2, 15, 5, 0],
    [8043, "幻騎之鞍", 3, 10, 10, 10],
    [8044, "霜鬃之鞍", 4, 10, 10, 10, ["幽冥河岸", "致命骷髏兵"]],
    [8045, "赤焰之鞍", 5, 10, 10, 10, ["海格摩尼亞", "紅龍"]],
    [8046, "雷霆之鞍", 6, 10, 10, 10, ["毒洞窟第三層", "阿姆勒塔特"]],
    [8047, "夜影之鞍", 7, 10, 10, 10, ["大迷宮・狂亂層", "地獄三頭犬王"]],
    [8048, "金鬃之鞍", 8, 10, 10, 10, ["大迷宮・深淵層", "火焰魔神王"]],
    [8324, "赤兔馬之鞍", 9, 10, 10, 10, ["錫克之塔第二層", "雷霆閃電魔神"]],
    [8325, "的盧之鞍", 10, 10, 10, 10, ["西部林地", "女戰神"]],
    [8326, "絕影之鞍", 11, 10, 10, 10, ["錫克之塔第二層", "煉獄火焰魔神"]],
    [8327, "爪黃飛電之鞍", 12, 10, 10, 10, ["錫克之塔", "神龍王"]],
    [8328, "飛翼柯基之鞍", 13, 10, 10, 10, ["螞蟻洞窟", "死神騎士"]],
    [8329, "月鈴靈貓之鞍", 14, 10, 10, 10, ["黑暗洞窟3", "閃電魔神"]],
    [8330, "櫻霞之鞍", 15, 10, 10, 10, ["火洞窟2", "火焰魔神"]],
    [8331, "翠麟之鞍", 16, 10, 10, 10, ["赤月聖域", "赤月滅世龍"]],
  ];
  const n = (v) => v.toLocaleString("en-US");
  const groupOf = (tier) => tier >= 9 && tier <= 12 ? "三國名駒" : tier >= 4 ? "新鞍" : "基本鞍";
  function sources(tier, boss) {
    const s = [];
    if (tier === 1) s.push(["商店買", "主城的「鐵匠鋪」有賣，售價 1 億金幣。"]);
    if (tier === 2) s.push(["開賭石", "一般與高級賭石都能開到（機率看遊戲的賭石獎品表）。"]);
    if (tier === 3) s.push(["打王掉落", `首領掉寶時有 1/${n(C.phantomBossOdds)} 的基礎機率掉落。`]);
    if (boss) s.push(["打王掉落", `${boss[0]}的「${boss[1]}」掉寶時有 1/${n(C.newSaddleBossOdds)} 的基礎機率掉落。`]);
    if (tier <= 3) s.push([BOX, "龍息寶盒 0.2%、熾焰龍息寶盒 0.5% 機率額外開到鞍，從馬鞍、狂牛、幻騎隨機一種（熾焰寶盒開到幻騎的機率加倍）。"]);
    else s.push([BOX, "煉獄龍息寶盒有 1% 機率額外開到鞍，從新鞍與三國名駒 13 種隨機一種。"]);
    if (tier === 2 || tier === 3) s.push(["藏寶圖", "普通、稀有藏寶圖的守護首領有機會掉落（機率寫在每張圖的說明上「坐騎 %」）。"]);
    if (tier >= 4) {
      s.push(["藏寶圖", "高級、史詩藏寶圖的守護首領有機會掉落（機率寫在每張圖的說明上「坐騎 %」）。"]);
      s.push(["世界王", `討伐成功時每位參戰者有 1/${n(C.worldBossOdds)} 的機率隨機得到一副（新鞍與三國名駒共 13 種，寄到信箱）。`]);
      s.push(["試煉之塔無限層", "每週單人榜、組隊榜第 1 名各得一副隨機鞍（新鞍與三國名駒，週結算後寄到信箱）。"]);
    }
    if (tier >= 9 && tier <= 12) s.push(["瓦南邊境戰", `結算時國家第 1 名、有拿到獎勵的人各有 1/${n(C.borderWarSteedOdds)}、MVP 第 1 名有 1/${n(C.borderWarMvpSteedOdds)} 的機率隨機得到一匹三國名駒（寄到信箱）。`]);
    return s;
  }
  const items = LIST.map(([no, name, tier, damage, damageRandom, ar, boss]) => ({
    no, name, slot: 7, type: 8, kind: 110, saddle: true, tier, group: groupOf(tier),
    ...(damage ? { damage, damageRandom } : {}), ...(ar ? { ar } : {}),
    lifeMax: C.saddleHp[tier], weight: 100, maxDuration: 1000,
    need: { level: C.riderLevels[tier][0] },
    looks: [C.riderLevels[tier][1], C.riderLevels[tier][2]], glow: GLOW[tier] || "",
    sources: sources(tier, boss),
  }));
  /** 騎乘移動力（遊戲 ad()）：鞍的基礎＋角色移動力換算，再加強化（每 +1 加 1，最多 +10）。 */
  function moveBonus(tier, movp, enhance = 0) {
    if (!(tier >= 1 && tier < C.saddlePower.length)) return 0;
    const step = Math.max(C.movpStep[tier] * Math.trunc((Math.min(movp, C.movpCap) - C.movpBase) / C.movpDiv), 0);
    const enh = Math.min(Math.max(0, Math.trunc(enhance)) * C.enhanceMove, C.enhanceMoveMax);
    return Math.trunc((C.saddlePower[tier] + step) * C.rateNum / C.rateDen) + enh;
  }
  /** 外觀階段（遊戲 id()）：到第二、三個等級，馬的樣子會換。 */
  const lookStage = (tier, level) => { const [, a, b] = C.riderLevels[tier] || [0, 0, 0]; return level >= b ? 3 : level >= a ? 2 : 1; };
  const NOS = new Set(items.map((it) => it.no));
  const isSaddle = (it) => !!it && (it.kind === 110 || NOS.has(it.no));
  const HOW = [
    "鞍是裝在<b>鞋子格</b>的裝備，穿上就會騎馬：鞍本身也有攻擊、AC、HP 上限，騎著移動時另外加「騎乘移動力」（裝備卡片上的「騎乘移動力 +N」）。",
    `騎乘移動力＝(鞍的基礎 + 移動力換算) × 0.3，再加強化值（每 +1 加 1，最多 +${C.enhanceMoveMax}）。移動力換算＝鞍的成長值 × ⌊(移動力 − ${C.movpBase}) ÷ ${C.movpDiv}⌋，移動力超過 ${C.movpCap} 不再算。所以移動力點越多，騎馬越快；裝備移動速度與狂風不算在這裡面。`,
    "每副鞍都有穿戴等級，之後到兩個等級時馬的外觀會再升級（表格「外觀升級」那欄）。霜鬃到金鬃五副新鞍與三國名駒用幻騎的馬，另外帶不同顏色的光效；飛翼柯基、月鈴靈貓、櫻霞、翠麟是另外四種坐騎（遊戲 v1.3.5672）。",
    "龍息躲避戰裡所有人速度相同，坐騎與加速無效。坐騎系統由遊戲伺服器開關，沒開放時遊戲裡看不到鞍。",
  ];
  window.RajaMountSaddles = { items, isSaddle, moveBonus, lookStage, config: C, how: HOW, gameVersion: "v1.3.5672" };
})();
