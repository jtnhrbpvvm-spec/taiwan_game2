/* 台式廚房場景。單位為公尺，Y 軸朝上；模型原點在底部中心。 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const rad = d => d * Math.PI / 180;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const byId = Object.fromEntries(MODELS.map(m => [m.id, m]));

  function fail(text) { $('load').hidden = false; $('loadBar').hidden = true; $('loadText').textContent = text; }

  // ---- 擺放位置：[模型, x, y, z, 水平旋轉角度] ----
  const T = 0.76, C = 0.85, TX = 0.35, TZ = 0.75, CX = -0.35, CZ = -1.58;
  const PLACE = [
    ['table_dark_wood_metal_frame', TX, 0, TZ, 0],
    ['table_metal_stainless_a03', CX, 0, CZ, 0],
    // 椅子：模型正面朝 +X
    ['furniture_chair_wooden_old_a01', TX - 0.4, 0, TZ - 0.62, -90],
    ['furniture_chair_wooden_old_a01', TX + 0.42, 0, TZ - 0.66, -84],
    ['furniture_chair_wooden_old_a01', TX - 0.42, 0, TZ + 0.66, 90],
    ['furniture_chair_wooden_old_a01', TX + 0.46, 0, TZ + 0.78, 68],
    // 料理檯
    ['appliance_gasStove_table_a01', CX - 0.47, C, CZ + 0.03, -90],
    ['appliance_riceCooker_traditional_b01', CX + 0.66, C, CZ, -60],
    ['utensil_cuttingBoard_wooden_a01', CX + 0.2, C, CZ + 0.17, 0],
    ['food_prepared_steak_h01', CX + 0.12, C + 0.026, CZ + 0.17, 80],
    ['food_produce_carrot_f01', CX + 0.14, C, CZ - 0.05, 75],
    ['food_produce_broccoli_b01', CX + 0.12, C, CZ - 0.22, 30],
    ['food_produce_tomato_a01', CX + 0.31, C, CZ - 0.11, 0],
    ['food_produce_tomato_a01', CX + 0.33, C, CZ - 0.2, 130],
    // 爐上
    ['cookware_saucePan_aged_b01', CX - 0.68, C + 0.155, CZ + 0.03, 100],
    ['kitchenware_pan_b01', CX - 0.255, C + 0.155, CZ + 0.10, 0],
    // 餐桌中央
    ['cookware_pot_enamelOld_a01', TX, T, TZ, 90],
    ['kitchenware_kettle_p01', TX + 0.62, T, TZ - 0.18, 200],
    ['food_produce_apple_b01', TX - 0.62, T, TZ + 0.03, 20],
    ['food_produce_apple_b01', TX - 0.69, T, TZ - 0.04, 150],
    ['food_produce_banana_a01', TX - 0.62, T, TZ - 0.14, 60],
    ['dishware_plate_taiwanese_d01', TX + 0.62, T, TZ + 0.13, 0],
    ['food_prepared_croissant_b01', TX + 0.572, T + 0.007, TZ + 0.13, 8],
    ['food_prepared_croissant_b01', TX + 0.668, T + 0.007, TZ + 0.125, 0],
    // 牆上層架
    ['dishware_mug_taiwanese_a01', 0.95, 1.52, -1.86, 0],
    ['dishware_mug_taiwanese_a01', 1.05, 1.52, -1.86, 80],
    ['dishware_bowl_taiwanese_a01', 1.22, 1.52, -1.86, 0],
    ['dishware_bowl_taiwanese_a01', 1.22, 1.54, -1.86, 40],
    ['dishware_bowl_taiwanese_a01', 1.36, 1.52, -1.86, 90],
    ['food_egg_chicken_b04', 1.50, 1.52, -1.84, 30],
    ['food_egg_chicken_b04', 1.56, 1.52, -1.88, 100],
    ['food_egg_chicken_b04', 1.57, 1.52, -1.80, 160]
  ];
  // 四份餐具
  [[-0.35, -1], [0.33, -1], [-0.35, 1], [0.33, 1]].forEach(([x, s]) => {
    const z = TZ + s * 0.27;
    PLACE.push(['dishware_plate_taiwanese_d01', TX + x, T, z, 0], ['dishware_bowl_taiwanese_a01', TX + x, T + 0.005, z, x * 200],
      ['dishware_chopsticks_wooden_a01', TX + x + s * 0.13, T, z, 90], ['dishware_mug_taiwanese_a01', TX + x - s * 0.15, T, z - s * 0.06, 40 * s]);
  });
  const VIEWS = {
    all: [[2.7, 2.25, 4.0], [0.05, 0.85, -0.3]],
    table: [[1.25, 1.65, 2.35], [TX, 0.78, TZ]],
    stove: [[-0.25, 1.75, -0.2], [CX - 0.25, 0.95, CZ]],
    cooker: [[0.75, 1.35, -0.55], [CX + 0.6, 1.0, CZ]]
  };

  // ---- 基本設定 ----
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true }); }
  catch (e) { fail('這個瀏覽器無法顯示 3D，請換一個瀏覽器或開啟硬體加速。'); return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  const orbit = new THREE.OrbitControls(camera, renderer.domElement);
  Object.assign(orbit, { enableDamping: !calm, minDistance: 0.35, maxDistance: 7, maxPolarAngle: rad(88), screenSpacePanning: true });

  // ---- 程式產生的貼圖 ----
  function canvasTex(size, draw, rx, ry) {
    const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const tile = (rx, ry) => canvasTex(512, (g, s) => {
    g.fillStyle = '#e9efe6'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const q = s / 4; g.fillStyle = `hsl(${152 + rnd() * 8} ${26 + rnd() * 5}% ${69 + rnd() * 5}%)`; g.fillRect(i * q + 2, j * q + 2, q - 4, q - 4);
    }
  }, rx, ry);
  const terrazzo = canvasTex(1024, (g, s) => {
    g.fillStyle = '#cfc6b8'; g.fillRect(0, 0, s, s);
    const col = ['#8d8478', '#f2ece1', '#a4644c', '#5f625c', '#b9a68a'];
    for (let i = 0; i < 5200; i++) {
      const x = rnd() * s, y = rnd() * s, r = 1.5 + rnd() * 5; g.fillStyle = col[rnd() * 5 | 0]; g.beginPath();
      for (let k = 0; k < 5; k++) g.lineTo(x + Math.cos(k * 1.256 + rnd()) * r, y + Math.sin(k * 1.256 + rnd()) * r); g.fill();
    }
    g.strokeStyle = '#a58a4e'; g.lineWidth = 5; g.strokeRect(0, 0, s, s);
  }, 4, 4);

  // ---- 房間 ----
  const mat = (color, roughness, o) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness }, o));
  function add(geo, m, x, y, z, noCast) {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = !noCast; o.receiveShadow = true; scene.add(o); return o;
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const plaster = mat('#efe6d2', 0.9), wood = mat('#80502f', 0.6), dark = mat('#3c3530', 0.5);
  add(box(4.8, 0.1, 4.6), mat('#fff', 0.35, { map: terrazzo }), 0, -0.05, 0.3, true);
  add(box(4.8, 1.5, 0.1), mat('#fff', 0.25, { map: tile(8, 2.5) }), 0, 0.75, -2.05, true);
  add(box(4.8, 1.2, 0.1), plaster, 0, 2.1, -2.05, true);
  add(box(4.8, 0.03, 0.03), wood, 0, 1.5, -1.99, true);
  // 左牆留窗洞：z -0.75~0.95，y 1.0~2.2
  const L = -2.45;
  const leftTile = mat('#fff', 0.25, { map: tile(8, 5 / 3) });
  add(box(0.1, 1.0, 4.7), leftTile, L, 0.5, 0.25);
  add(box(0.1, 0.5, 4.7), plaster, L, 2.45, 0.25);
  add(box(0.1, 1.2, 1.35), plaster, L, 1.6, -1.425); add(box(0.1, 1.2, 1.65), plaster, L, 1.6, 1.775);
  [[1.0, -0.75, 0.95], [2.2, -0.75, 0.95]].forEach(([y]) => add(box(0.16, 0.05, 1.8), wood, L, y, 0.1));
  [-0.77, -0.2, 0.38, 0.95].forEach(z => add(box(0.12, 1.2, 0.045), wood, L, 1.6, z));
  add(box(0.05, 0.035, 1.7), wood, L, 1.85, 0.1);
  const skyMat = new THREE.MeshBasicMaterial({ color: '#cfe9f5' });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.5), skyMat); sky.rotation.y = Math.PI / 2; sky.position.set(-3.2, 1.3, 0.1); scene.add(sky);
  // 層架
  add(box(1.15, 0.035, 0.24), wood, 1.3, 1.5025, -1.88);
  [0.9, 1.7].forEach(x => add(box(0.03, 0.14, 0.18), wood, x, 1.415, -1.91));
  // 餐桌吊燈
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.75), dark, TX, 2.35, TZ);
  add(new THREE.CylinderGeometry(0.05, 0.24, 0.16, 48, 1, true), mat('#b8321f', 0.35, { side: THREE.DoubleSide }), TX, 1.95, TZ, true);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#fff1d0' });
  scene.add(Object.assign(new THREE.Mesh(new THREE.SphereGeometry(0.045, 24, 16), bulbMat), {}).translateX(TX).translateY(1.91).translateZ(TZ));

  // ---- 燈光 ----
  function shadow(l, size) { l.castShadow = true; l.shadow.mapSize.set(size, size); l.shadow.bias = -0.0003; l.shadow.normalBias = 0.012; }
  const sun = new THREE.DirectionalLight('#fff0d6', 3.4); sun.position.set(-4.6, 4.3, 1.7); sun.target.position.set(0, 0.5, 0); scene.add(sun, sun.target);
  shadow(sun, 2048); Object.assign(sun.shadow.camera, { left: -3.4, right: 3.4, top: 3, bottom: -3, near: 0.5, far: 12 }); sun.shadow.radius = 4;
  const fill = new THREE.DirectionalLight('#eaf4ff', 0.9); fill.position.set(2.5, 4, 4); shadow(fill, 1024);
  Object.assign(fill.shadow.camera, { left: -3.4, right: 3.4, top: 3, bottom: -3, near: 0.5, far: 12 }); scene.add(fill);
  const lamp = new THREE.SpotLight('#ffd9a0', 0, 5, rad(62), 0.7, 1.6); lamp.position.set(TX, 1.93, TZ); lamp.target.position.set(TX, 0, TZ); shadow(lamp, 1024); scene.add(lamp, lamp.target);
  function setNight(on) {
    document.body.classList.toggle('night', on); $('night').setAttribute('aria-pressed', on);
    scene.background = new THREE.Color(on ? '#1d2a2b' : '#a9cdbd'); skyMat.color.set(on ? '#18263d' : '#cfe9f5'); bulbMat.color.set(on ? '#fff1d0' : '#e9e2d2');
    sun.intensity = on ? 0.25 : 3.4; sun.color.set(on ? '#8fb0e8' : '#fff0d6'); fill.intensity = on ? 0.06 : 0.9;
    lamp.intensity = on ? 16 : 0; scene.environmentIntensity = on ? 0.24 : 0.5; draw();
  }

  // ---- 載入模型 ----
  const items = [], ids = [...new Set(PLACE.map(p => p[0]))];
  let done = 0;
  async function loadAll() {
    // 用一般圖片解碼貼圖，避開部分環境對 blob fetch 的限制
    try { window.createImageBitmap = undefined; } catch (e) { /* 維持預設 */ }
    const loader = new THREE.GLTFLoader(), src = {};
    await Promise.all(ids.map(async id => {
      const buf = await fetch('models/' + id + '.glb').then(r => { if (!r.ok) throw new Error(id + ' ' + r.status); return r.arrayBuffer(); });
      src[id] = (await loader.parseAsync(buf, '')).scene;
      src[id].traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; for (const k of ['map', 'normalMap', 'roughnessMap']) if (o.material[k]) o.material[k].anisotropy = 4; } });
      $('loadBar').value = ++done / ids.length; $('loadText').textContent = `載入模型中… ${done}/${ids.length}`;
    }));
    for (const [id, x, y, z, r] of PLACE) {
      const g = src[id].clone(true); g.position.set(x, y, z); g.rotation.y = rad(r); g.userData.id = id;
      g.traverse(o => { if (/lid/i.test(o.name) && !g.userData.lid && o.parent === g) { g.userData.lid = o; o.userData.home = o.position.clone(); } });
      scene.add(g); items.push(g);
    }
    $('load').hidden = true; renderer.domElement.dataset.ready = '1'; draw();
  }

  // ---- 視角 ----
  let tween = null;
  function fly(pos, target) {
    const p = new THREE.Vector3(...pos), t = new THREE.Vector3(...target);
    // 直式螢幕拉遠，讓場景仍放得下
    const k = Math.max(1, Math.min(1.75, 1.25 / camera.aspect)); p.sub(t).multiplyScalar(k).add(t);
    if (calm || !camera.userData.set) { camera.position.copy(p); orbit.target.copy(t); camera.userData.set = 1; orbit.update(); draw(); return; }
    tween = { p0: camera.position.clone(), t0: orbit.target.clone(), p, t, s: performance.now() }; draw();
  }
  function view(name) { document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === name)); fly(...VIEWS[name]); }

  // ---- 點選 ----
  let picked = null;
  const outline = new THREE.BoxHelper(new THREE.Object3D(), '#b8321f'); outline.visible = false; scene.add(outline);
  function lidLabel() { $('lid').textContent = picked.userData.open ? '蓋上鍋蓋' : '打開鍋蓋'; }
  function pick(g) {
    picked = g; $('card').hidden = !g; outline.visible = !!g;
    if (g) {
      const m = byId[g.userData.id]; outline.setFromObject(g);
      $('cName').textContent = m.zh; $('cSize').textContent = m.size; $('cBy').textContent = m.by; $('cSrc').href = m.src;
      $('cMass').textContent = m.mass + (m.ok === '合理' ? '' : `（${m.ok}）`);
      $('lid').hidden = !g.userData.lid; if (g.userData.lid) lidLabel();
    }
    draw();
  }
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; tween = null; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    let o = (ray.intersectObjects(items, true)[0] || {}).object; while (o && !o.userData.id) o = o.parent; pick(o || null);
  });
  $('cardClose').onclick = () => pick(null);
  $('lid').onclick = () => {
    const u = picked.userData, l = u.lid; u.open = !u.open; l.position.copy(l.userData.home); l.rotation.set(0, 0, 0);
    if (u.open) { l.position.y += 0.1; l.position.x += 0.05; l.rotation.z = -0.5; }
    outline.setFromObject(picked); lidLabel(); draw();
  };
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => view(b.dataset.view));
  $('night').onclick = () => setNight(!document.body.classList.contains('night'));
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('list').open) pick(null); });
  $('openList').onclick = () => $('list').showModal();
  $('rows').append(...MODELS.map(m => {
    const li = document.createElement('li'), b = document.createElement('b'), a = document.createElement('a'), s = document.createElement('small');
    b.textContent = m.zh; a.textContent = '來源'; a.href = m.src; a.target = '_blank'; a.rel = 'noopener';
    s.textContent = `${m.id}，${m.by}，CC BY 4.0，標示質量 ${m.mass}（${m.ok}）`; li.append(b, a, s); return li;
  }));

  // ---- 繪製：只有畫面變動時才重畫，省電 ----
  let queued = false;
  function draw() { if (!queued) { queued = true; requestAnimationFrame(frame); } }
  function frame(now) {
    queued = false;
    if (tween) {
      const k = Math.min(1, Math.max(0, (now - tween.s) / 900)), e = k * k * (3 - 2 * k);
      camera.position.lerpVectors(tween.p0, tween.p, e); orbit.target.lerpVectors(tween.t0, tween.t, e); if (k === 1) tween = null; else draw();
    }
    orbit.update(); renderer.render(scene, camera);
  }
  orbit.addEventListener('change', draw);
  function resize() { const w = innerWidth, h = innerHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw(); }
  addEventListener('resize', resize); resize(); setNight(false); view('all');

  if (location.protocol === 'file:') fail('不能直接點兩下開啟，瀏覽器會擋下模型檔。請用網站或本機伺服器開啟（做法見「使用說明.md」）。');
  else loadAll().catch(e => { console.error(e); fail('模型載入失敗，請重新整理再試一次。'); });
})();
