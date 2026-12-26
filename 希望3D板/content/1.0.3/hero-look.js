// 「目前角色造型」：在遊戲頁面裡把玩家自己的角色（穿著、頭髮、武器都跟遊戲一樣）畫成一張動畫表，給桌寵用。
// 電腦版由 main.js 塞進遊戲頁面，手機版由 tools/sync-tool.js 抄進 agent.js，兩邊同一份。
//
// 只用遊戲已經載入、正在畫的那個角色和它的動作，不另外下載模型。做法：
//   1. game-preload.js（手機 early.js）在遊戲之前掛好 window.__petThree，three.js 建立場景、動作播放器、繪圖器時會來報到
//   2. 找出主角：遊戲世界裡第一個帶著動作播放器的物件就是（隊友、怪物、寵物都比它晚加進去）
//   3. 把主角的身體借到自己的小場景，一格一格擺姿勢拍下來，拍完馬上放回去。全程沒有中斷，遊戲畫面看不出來
// 找不到（遊戲改版、變身中、還在選角色）就回傳 null，桌寵維持原本的樣子。
(() => {
  if (window.__heroLook) return;
  const CELL = 224;
  const COLS = 6;
  const FRAMES = 12;
  const YAW = -0.45; // 動畫表裡的角色都面向左邊
  // 動畫表的動作 → 遊戲裡的動作名稱（前面的優先）
  const CLIPS = { idle: ["rest1", "stand"], walk: ["run"], attack: ["atk1", "atk2", "atk3", "atk4", "atk5", "atk6", "atk7"] };

  let baking = false;
  let studio; // 自己的小攝影棚，只建一次

  const alive = (kind) => window.__petThree[kind].map((ref) => ref.deref()).filter(Boolean);
  const isMesh = (o) => o.isMesh === true;

  function findHero() {
    if (!window.__petThree) return;
    const mixers = alive("mixers").filter((m) => m !== studio?.mixer);
    const roots = new Set(mixers.map((m) => m._root));
    // 新的場景在後面；選角色畫面、頭像用的場景裡沒有主角
    for (const scene of alive("scenes").reverse()) {
      if (scene === studio?.scene) continue;
      let world;
      scene.traverse((o) => { if (!world && o.children.some((c) => c.children.some((b) => roots.has(b)))) world = o; });
      if (!world) continue;
      const owner = world.children.find((c) => c.children.some((b) => roots.has(b)));
      const body = owner.children.find((b) => roots.has(b));
      const mixer = mixers.filter((m) => m._root === body).pop();
      const clips = new Map(mixer._actions.map((a) => [a._clip.name, a._clip]));
      // 變身、釣魚、睡覺時身體不是平常的樣子，等變回來再拍
      if (!clips.has("rest1") || !clips.has("run") || [...clips.keys()].some((n) => /^fish-/.test(n))) return;
      return { scene, body, mixer, clips };
    }
  }

  /** 換了衣服、武器、髮型，身上的零件會整個換新，用零件的編號就看得出來。 */
  function signature({ body, clips }) {
    const ids = [];
    body.traverse((o) => isMesh(o) && ids.push(o.id));
    return ids.sort((a, b) => a - b).join(",") + "/" + clips.get("rest1").uuid;
  }

  function buildStudio(hero) {
    const main = alive("renderers")[0];
    let fill, sun, group;
    hero.scene.traverse((o) => {
      if (o.isHemisphereLight || o.isAmbientLight) fill ??= o;
      if (o.isDirectionalLight) sun ??= o;
      if (o.isGroup) group ??= o;
    });
    if (!main || !sun) return;
    const renderer = new main.constructor({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = main.outputColorSpace;
    renderer.setPixelRatio(1);
    renderer.setClearColor(0, 0);
    const scene = new hero.scene.constructor();
    const light = new sun.constructor("#ffffff", Math.PI * 0.55);
    light.position.set(-2, 4, 5); // 臉朝左，光也從左前方來
    scene.add(light);
    if (fill) {
      const soft = fill.clone();
      soft.color.set("#ffffff");
      soft.groundColor?.set("#ffffff");
      soft.intensity = Math.PI * 0.72;
      scene.add(soft);
    } else light.intensity = Math.PI;
    const stand = new (group ?? hero.body.parent).constructor();
    stand.scale.z = -1; // 遊戲的模型座標前後相反
    scene.add(stand);
    const camera = new sun.shadow.camera.constructor(-1, 1, 1, -1, 0.1, 40);
    return { renderer, scene, stand, camera };
  }

  function shoot(hero) {
    studio ??= buildStudio(hero);
    if (!studio) return;
    const { renderer, scene, stand, camera } = studio;
    const { body } = hero;
    const home = body.parent;
    const place = home.children.indexOf(body);
    const shots = [];
    for (const [name, wanted] of Object.entries(CLIPS)) {
      const clip = wanted.map((n) => hero.clips.get(n)).find(Boolean);
      if (clip) for (let i = 0; i < FRAMES; i++) shots.push({ name, clip, at: (clip.duration * i) / FRAMES });
    }
    const layout = {};
    shots.forEach((s, i) => (layout[s.name] ??= { from: i, count: FRAMES, duration: s.clip.duration }));
    const sheet = document.createElement("canvas");
    sheet.width = COLS * CELL;
    sheet.height = Math.ceil(shots.length / COLS) * CELL;
    const pen = sheet.getContext("2d");

    const mixer = new hero.mixer.constructor(body);
    studio.mixer = mixer;
    const actions = new Map([...new Set(shots.map((s) => s.clip))].map((clip) => [clip, mixer.clipAction(clip)]));
    const pose = ({ clip, at }) => {
      for (const [c, action] of actions) {
        action.enabled = true;
        action.setEffectiveWeight(c === clip ? 1 : 0);
      }
      const action = actions.get(clip);
      action.time = at;
      mixer.update(0);
    };
    const frame = (size, half, x, y) => {
      renderer.setSize(size, size, false);
      Object.assign(camera, { left: -half, right: half, top: half, bottom: -half });
      camera.position.set(x, y, 20);
      camera.lookAt(x, y, 0);
      camera.updateProjectionMatrix();
    };
    try {
      stand.add(body);
      stand.rotation.y = YAW;
      for (const action of actions.values()) action.play();
      // 先用小圖拍一輪，量出所有姿勢（含揮武器）佔多大，再決定鏡頭
      const small = 96;
      const wide = 4;
      const probe = document.createElement("canvas");
      probe.width = probe.height = small;
      const probePen = probe.getContext("2d", { willReadFrequently: true });
      const box = { l: small, t: small, r: 0, b: 0 };
      frame(small, wide, 0, 1);
      for (const shot of shots) {
        pose(shot);
        renderer.render(scene, camera);
        probePen.clearRect(0, 0, small, small);
        probePen.drawImage(renderer.domElement, 0, 0);
        const px = probePen.getImageData(0, 0, small, small).data;
        for (let i = 0; i < small * small; i++) {
          if (px[i * 4 + 3] < 40) continue;
          const x = i % small;
          const y = (i / small) | 0;
          box.l = Math.min(box.l, x);
          box.r = Math.max(box.r, x + 1);
          box.t = Math.min(box.t, y);
          box.b = Math.max(box.b, y + 1);
        }
      }
      if (box.r <= box.l) return;
      const unit = (wide * 2) / small;
      const half = (Math.max(box.r - box.l, box.b - box.t) / 2 + 1) * unit;
      frame(CELL, half, ((box.l + box.r) / 2) * unit - wide, 1 + wide - ((box.t + box.b) / 2) * unit);
      shots.forEach((shot, i) => {
        pose(shot);
        renderer.render(scene, camera);
        pen.drawImage(renderer.domElement, (i % COLS) * CELL, Math.floor(i / COLS) * CELL);
      });
    } finally {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      home.add(body);
      home.children.splice(home.children.indexOf(body), 1);
      home.children.splice(place, 0, body);
      body.updateMatrixWorld(true);
    }
    return { sheet, meta: { cell: CELL, cols: COLS, frames: shots.length, layout } };
  }

  let seen; // 上一次看到的樣子：連續兩次一樣才拍，正在換衣服時零件會一件一件換

  /** known＝桌寵手上那張的編號，一樣就不用重拍。回傳 { sig, meta, image（webp 的 base64） } 或 null。 */
  async function bake(known) {
    if (baking) return null;
    const hero = findHero();
    if (!hero) return null;
    const sig = signature(hero);
    const steady = sig === seen;
    seen = sig;
    if (!steady || sig === known) return null;
    baking = true;
    try {
      const shot = shoot(hero);
      if (!shot) return null;
      const blob = await new Promise((r) => shot.sheet.toBlob(r, "image/webp", 0.92));
      const url = await new Promise((r, no) => {
        const reader = new FileReader();
        reader.onload = () => r(reader.result);
        reader.onerror = no;
        reader.readAsDataURL(blob);
      });
      if (!url.startsWith("data:image/webp")) return null;
      return { sig, meta: shot.meta, image: url.slice(url.indexOf(",") + 1) };
    } catch (e) {
      console.warn("角色造型拍不出來", e);
      return null;
    } finally {
      baking = false;
    }
  }
  window.__heroLook = { bake };
})();
