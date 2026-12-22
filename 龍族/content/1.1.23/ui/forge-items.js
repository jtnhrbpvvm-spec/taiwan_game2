"use strict";
// 裝備強化、補給合成視窗借用物品欄的遊戲圖示格子（item-grid.js 讀 window.invApi）：改走設定視窗的通道，畫的是這個視窗選的那隻桌寵。
(() => {
  const src = () => window.forgeApi || window.autoApi;
  window.invApi = {
    slots: (_id, list) => src().items("slots", list),
    hover: (_id, sig, where) => src().items("hover", sig, where),
    figure: () => src().items("figure"),
    style: () => src().items("style"),
  };
})();
