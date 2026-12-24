"use strict";
// 按武器與獨特效果的主要用途分類；不更改遊戲本身的穿戴限制。
(() => {
  const all = ["warrior", "archer", "rogue", "mage", "priest"];
  const uses = {
    9818: ["priest"], 9819: ["priest"], 9820: ["priest"], 9821: ["priest"],
    9822: ["priest"], 9824: ["priest"], 9826: ["priest"],
    9829: ["warrior"], 9830: ["archer"], 9831: ["rogue"], 9832: ["mage"], 9833: ["priest"],
    9834: ["warrior"], 9835: ["archer"], 9836: ["rogue"], 9837: ["mage"], 9838: ["priest"],
    9841: ["mage"], 9842: ["mage", "priest"], 9846: ["priest"],
    9847: ["warrior", "archer", "rogue"],
    9721: ["warrior", "archer", "rogue"],
    9722: ["mage", "priest"], 9723: ["mage", "priest"],
    9724: ["archer"], 9725: ["warrior", "archer", "rogue"],
    9726: ["mage", "priest"], 9728: ["mage", "priest"],
    9747: ["priest"], 9751: ["warrior", "archer", "rogue"],
    9753: ["mage", "priest"], 9754: ["warrior", "archer", "rogue"],
    9755: ["rogue"], 9756: ["mage", "priest"],
    9757: ["warrior", "archer", "rogue"], 9758: ["mage", "priest"],
    9759: ["mage", "priest"],
  };
  const isSpecial = item => !!item.unique?.effect;
  function classes(item) {
    if (!isSpecial(item)) return item.classes || all;
    if (item.classes?.length) return item.classes;
    if (uses[item.no]) return uses[item.no];
    if (item.thrown) return ["rogue"];
    if (item.slot === 2 || item.slot === 10) {
      if (item.skill === 2) return ["archer"];
      if (item.skill === 11 || item.skill === 12) return ["mage"];
      if (item.skill === 6) return ["priest"];
      if (item.skill === 7 || item.skill === 8) return ["rogue"];
      if ([0, 1, 3, 4, 5, 9, 10].includes(item.skill)) return ["warrior"];
    }
    return all;
  }
  window.RajaSpecialEquipment = Object.freeze({ isSpecial, classes });
})();
