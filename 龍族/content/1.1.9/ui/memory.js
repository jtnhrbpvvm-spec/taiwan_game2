"use strict";
const $ = (id) => document.getElementById(id);
const gb = (mb) => `${(mb / 1024).toFixed(1)} GB`;
let info, saveTimer;

function show(i) {
  if (!i) return;
  info = i;
  const s = $("slider");
  s.min = i.minMb; s.max = i.maxMb; s.step = i.stepMb; s.disabled = false;
  if (document.activeElement !== s) s.value = i.limitMb;
  $("val").textContent = gb(Number(s.value));
  $("min").textContent = gb(i.minMb);
  $("max").textContent = `${gb(i.maxMb)}（這台電腦 ${gb(i.totalMb)} 的 80%）`;
  const over = i.gpuMb > i.limitMb;
  $("now").innerHTML = `顯示卡程式目前用了 <b class="${over ? "warn" : "ok"}">${gb(i.gpuMb)}</b>${over ? "，已超過上限，下次巡查（15 秒內）會重開" : ""}`;
  $("reset").disabled = i.limitMb === i.defaultMb;
}

$("slider").addEventListener("input", () => {
  $("val").textContent = gb(Number($("slider").value));
  $("saved").textContent = "";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
});
$("slider").addEventListener("change", save);
$("reset").addEventListener("click", () => { $("slider").value = info.defaultMb; save(); });

async function save() {
  clearTimeout(saveTimer);
  const i = await window.memoryApi.set(Number($("slider").value));
  show(i);
  $("saved").textContent = "已儲存";
}

window.memoryApi.get().then(show);
setInterval(() => window.memoryApi.get().then(show), 5000);
