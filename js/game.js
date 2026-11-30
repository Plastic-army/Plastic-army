/* Plastic Army — prototipo de un jugador.
 * Soldaditos de juguete en un jardín: cuatro equipos, cuatro mesas. Todo se dibuja con formas simples
 * (cajas, cilindros, esferas), así que no hace falta descargar modelos.
 */
'use strict';
(function () {
  const V3 = BABYLON.Vector3, C3 = BABYLON.Color3, C4 = BABYLON.Color4;
  const $ = (id) => document.getElementById(id);
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];

  // ------------------------------------------------------------------
  // Motor y escena
  // ------------------------------------------------------------------
  const canvas = $('game');
  let specPick = null; // a quién elegiste mirar cuando te eliminan
  let touchMode = window.matchMedia('(pointer: coarse)').matches;
  const engine = new BABYLON.Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }, true);
  const scene = new BABYLON.Scene(engine);
  const SKY_COLOR = C3.FromHexString('#cfe8ff'); // color del horizonte (la niebla se funde con el cielo)
  scene.clearColor = new C4(SKY_COLOR.r, SKY_COLOR.g, SKY_COLOR.b, 1);
  scene.ambientColor = new C3(0.35, 0.35, 0.35);
  scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
  scene.fogStart = 220; scene.fogEnd = 600; scene.fogColor = SKY_COLOR;
  scene.skipPointerMovePicking = true;
  scene.detachControl(); // los controles son nuestros; Babylon no debe tocar los clics

  const camera = new BABYLON.FreeCamera('cam', new V3(-34, 2, 0), scene);
  camera.minZ = 0.05; camera.maxZ = 900; camera.fov = 1.15;
  camera.inputs.clear();

  const SUN_DIR = new V3(-0.45, -1, -0.35).normalize();
  const hemi = new BABYLON.HemisphericLight('hemi', new V3(0.2, 1, -0.3), scene);
  hemi.intensity = 0.55; hemi.diffuse = C3.FromHexString('#dceeff'); hemi.groundColor = new C3(0.36, 0.42, 0.3);
  hemi.specular = C3.Black();
  const sun = new BABYLON.DirectionalLight('sun', SUN_DIR.clone(), scene);
  sun.position = new V3(90, 140, 90); sun.intensity = 1.05; sun.diffuse = C3.FromHexString('#fff1d6');

  // ------------------------------------------------------------------
  // Calidad de gráficos: Baja / Media / Alta (se elige en la tuerca y se guarda en el aparato)
  // ------------------------------------------------------------------
  const GFX = {
    low: { dpr: 1, shadow: 0, bump: false, gloss: false, post: false },
    medium: { dpr: 1.5, shadow: 1024, shadowSize: 70, bump: true, gloss: true, post: false },
    high: { dpr: 2, shadow: 2048, shadowSize: 110, bump: true, gloss: true, post: true }
  };
  let gfxLevel = (() => {
    try { const g = JSON.parse(localStorage.getItem('plasticArmy.settings.v1') || '{}').gfx; if (GFX[g]) return g; } catch (e) { /* nada */ }
    return touchMode ? 'medium' : 'high';
  })();
  let shadowGen = null, pipeline = null, ssao = null;
  const casterSet = new Set();
  const addCaster = (m) => { casterSet.add(m); if (shadowGen) shadowGen.addShadowCaster(m); };
  const removeCaster = (m) => { casterSet.delete(m); if (shadowGen) shadowGen.removeShadowCaster(m); };

  // Colores de cine: curva de tonos que respeta los colores de juguete, un poco más de contraste y viñeta suave
  const ipc = scene.imageProcessingConfiguration;
  ipc.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  ipc.exposure = 1.1; ipc.contrast = 1.15;
  ipc.colorCurvesEnabled = true;
  ipc.colorCurves = new BABYLON.ColorCurves(); ipc.colorCurves.globalSaturation = 22;
  ipc.vignetteWeight = 0.7; ipc.vignetteStretch = 0.4; ipc.vignetteColor = new C4(0.05, 0.08, 0.15, 0);
  ipc.vignetteCameraFov = 1.15;

  // Cielo: degradé de azul fuerte arriba a celeste claro en el horizonte, con un sol que brilla
  const skyTex = new BABYLON.DynamicTexture('skyTex', { width: 4, height: 512 }, scene, false);
  {
    const c = skyTex.getContext(), g = c.createLinearGradient(0, 0, 0, 512);
    // (en la esfera el dibujo queda al revés: abajo del lienzo = arriba del cielo)
    g.addColorStop(1, '#3a86e6'); g.addColorStop(0.75, '#62aaf2'); g.addColorStop(0.56, '#a9d4fb'); g.addColorStop(0.5, '#d6ecff'); g.addColorStop(0, '#bcd9ee');
    c.fillStyle = g; c.fillRect(0, 0, 4, 512); skyTex.update();
  }
  skyTex.wrapU = skyTex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  const skyMat = new BABYLON.StandardMaterial('skyMat', scene);
  skyMat.emissiveTexture = skyTex; skyMat.disableLighting = true; skyMat.backFaceCulling = false; skyMat.fogEnabled = false;
  skyMat.diffuseColor = skyMat.specularColor = C3.Black();
  const skyDome = BABYLON.MeshBuilder.CreateSphere('sky', { diameter: 1500, segments: 24, sideOrientation: BABYLON.Mesh.BACKSIDE }, scene);
  skyDome.material = skyMat; skyDome.infiniteDistance = true; skyDome.isPickable = false; skyDome.applyFog = false;
  skyDome.rotation.y = 0;
  const sunGlowTex = new BABYLON.DynamicTexture('sunGlow', { width: 256, height: 256 }, scene, true);
  {
    const c = sunGlowTex.getContext(), g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,245,1)'); g.addColorStop(0.12, 'rgba(255,250,225,1)'); g.addColorStop(0.2, 'rgba(255,240,200,0.55)'); g.addColorStop(0.5, 'rgba(255,230,180,0.12)'); g.addColorStop(1, 'rgba(255,230,180,0)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256); sunGlowTex.update(); sunGlowTex.hasAlpha = true;
  }
  const sunMat = new BABYLON.StandardMaterial('sunMat', scene);
  sunMat.emissiveTexture = sunGlowTex; sunMat.opacityTexture = sunGlowTex; sunMat.disableLighting = true; sunMat.fogEnabled = false;
  sunMat.diffuseColor = sunMat.specularColor = C3.Black();
  const sunDisc = BABYLON.MeshBuilder.CreatePlane('sunDisc', { size: 170 }, scene);
  sunDisc.material = sunMat; sunDisc.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; sunDisc.infiniteDistance = true; sunDisc.isPickable = false;
  sunDisc.position = SUN_DIR.scale(-680);

  // Reflejo del cielo en el plástico (se dibuja una sola vez): los soldaditos y juguetes brillan como plástico de verdad
  let skyCube = null;
  function getSkyCube() {
    if (skyCube) return skyCube;
    const probe = new BABYLON.ReflectionProbe('skyProbe', 128, scene, true, false);
    probe.renderList.push(skyDome); probe.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    probe.attachToMesh(null); probe.position = new V3(0, 0, 0);
    skyCube = probe.cubeTexture;
    return skyCube;
  }
  const glossMats = [];
  const glossFresnel = (() => { const f = new BABYLON.FresnelParameters(); f.bias = 0.05; f.power = 3; f.leftColor = new C3(0.28, 0.32, 0.38); f.rightColor = C3.Black(); return f; })();
  function setGloss(m, on) {
    m.reflectionTexture = on ? getSkyCube() : null;
    m.reflectionFresnelParameters = on ? glossFresnel : null;
  }

  // Relieve (mapa de normales) sacado del mismo dibujo de la textura: las vetas de la madera y el pasto se notan con la luz
  const bumpMats = [];
  function addBump(m, strength = 2) {
    const src = m.diffuseTexture; if (!src || !src.getContext) return m;
    const { width: w, height: h } = src.getSize();
    const data = src.getContext().getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) lum[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
    const nt = new BABYLON.DynamicTexture(m.name + 'N', { width: w, height: h }, scene, true);
    const ctx = nt.getContext(), out = ctx.createImageData(w, h);
    const L = (x, y) => lum[((y + h) % h) * w + ((x + w) % w)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (L(x + 1, y) - L(x - 1, y)) * strength, dy = (L(x, y + 1) - L(x, y - 1)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1), o = (y * w + x) * 4;
      out.data[o] = (-dx * inv * 0.5 + 0.5) * 255; out.data[o + 1] = (dy * inv * 0.5 + 0.5) * 255; out.data[o + 2] = (inv * 0.5 + 0.5) * 255; out.data[o + 3] = 255;
    }
    ctx.putImageData(out, 0, 0); nt.update();
    nt.uScale = src.uScale; nt.vScale = src.vScale; nt.wrapU = src.wrapU; nt.wrapV = src.wrapV;
    m.__bump = nt; bumpMats.push(m);
    if (GFX[gfxLevel].bump) m.bumpTexture = nt;
    return m;
  }

  function applyGraphics(level) {
    if (!GFX[level]) level = 'medium';
    gfxLevel = level;
    const q = GFX[level];
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, q.dpr));
    // Sombras que siguen a la cámara: nítidas cerca del jugador en vez de borrosas en todo el mapa
    if (shadowGen && (!q.shadow || shadowGen.getShadowMap().getSize().width !== q.shadow)) { shadowGen.dispose(); shadowGen = null; }
    if (q.shadow && !shadowGen) {
      shadowGen = new BABYLON.ShadowGenerator(q.shadow, sun);
      shadowGen.usePercentageCloserFiltering = true;
      shadowGen.filteringQuality = level === 'high' ? BABYLON.ShadowGenerator.QUALITY_HIGH : BABYLON.ShadowGenerator.QUALITY_LOW;
      shadowGen.bias = 0.0008; shadowGen.normalBias = 0.015; shadowGen.darkness = 0.25;
      sun.autoUpdateExtends = false; sun.autoCalcShadowZBounds = false;
      sun.shadowMinZ = 1; sun.shadowMaxZ = 420;
      for (const m of casterSet) if (!m.isDisposed()) shadowGen.addShadowCaster(m);
    }
    if (q.shadow) sun.shadowFrustumSize = q.shadowSize;
    // Relieve y brillo del plástico
    bumpMats.forEach((m) => { m.bumpTexture = q.bump ? m.__bump : null; });
    glossMats.forEach((m) => setGloss(m, q.gloss));
    ipc.vignetteEnabled = level !== 'low';
    // Efectos de cine (solo en Alta): resplandor de luces, sombras de contacto, bordes suaves y más nitidez
    if (q.post && !pipeline) {
      pipeline = new BABYLON.DefaultRenderingPipeline('gfx', true, scene, [camera]);
      pipeline.samples = 4;
      pipeline.bloomEnabled = true; pipeline.bloomThreshold = 0.95; pipeline.bloomWeight = 0.22; pipeline.bloomKernel = 40; pipeline.bloomScale = 0.5;
      pipeline.sharpenEnabled = true; pipeline.sharpen.edgeAmount = 0.18;
      pipeline.imageProcessingEnabled = true;
      try {
        if (BABYLON.SSAO2RenderingPipeline.IsSupported) {
          ssao = new BABYLON.SSAO2RenderingPipeline('ao', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [camera], true);
          ssao.radius = 1.2; ssao.totalStrength = 1.1; ssao.base = 0.12; ssao.samples = 12; ssao.maxZ = 120; ssao.minZAspect = 0.4; ssao.expensiveBlur = false;
        }
      } catch (e) { ssao = null; }
    } else if (!q.post && pipeline) {
      if (ssao) {
        const mgr = scene.postProcessRenderPipelineManager;
        mgr.detachCamerasFromRenderPipeline('ao', camera); ssao.dispose(); mgr.removePipeline('ao'); ssao = null;
      }
      pipeline.dispose(); pipeline = null;
    }
  }
  // Mueve la "caja" de sombras con la cámara, en pasitos fijos para que las sombras no tiemblen
  function updateShadowFollow() {
    if (!shadowGen) return;
    const size = sun.shadowFrustumSize, f = camera.getDirection(V3.Forward());
    const step = (size / shadowGen.getShadowMap().getSize().width) * 4;
    const cx = Math.round((camera.position.x + f.x * size * 0.3) / step) * step;
    const cz = Math.round((camera.position.z + f.z * size * 0.3) / step) * step;
    const cy = Math.round(camera.position.y / step) * step;
    sun.position.set(cx - SUN_DIR.x * 200, cy - SUN_DIR.y * 200, cz - SUN_DIR.z * 200);
  }
  applyGraphics(gfxLevel);

  // ------------------------------------------------------------------
  // Constantes del juego
  // ------------------------------------------------------------------
  const GRAV = 22, STEP = 0.65, RADIUS = 0.35, H = 1.8, H_CROUCH = 1.2, EYE = 1.55, EYE_CROUCH = 0.95;
  const WIN_SCORE = 50, TEAM_SIZE = 8, TEAMS = 4;
  const TEAM_NAME = ['Azul', 'Rojo', 'Verde', 'Amarillo'];
  const TEAM_HEX = ['#3a86ff', '#ef233c', '#2fb344', '#ffbe0b'];
  const TEAM_LIGHT = ['#8ec5ff', '#ff8a95', '#8fe39b', '#ffe08a'];

  const WEAPONS = [
    { id: 'rifle', name: 'Rifle de bolitas', mag: 30, rate: 9, dmg: 13, pellets: 1, spread: 0.012, speed: 95, gravity: 3, range: 90, reload: 1.6, kick: 0.012, proj: 'pellet', sound: 'rifle', ideal: 16 },
    { id: 'shotgun', name: 'Escopeta de corchos', mag: 6, rate: 1.4, dmg: 12, pellets: 8, spread: 0.075, speed: 70, gravity: 7, range: 30, reload: 2.0, kick: 0.05, proj: 'cork', sound: 'shotgun', ideal: 7 },
    { id: 'dart', name: 'Lanzadardos', mag: 5, rate: 1.3, dmg: 70, pellets: 1, spread: 0.002, speed: 150, gravity: 1.5, range: 140, reload: 2.2, kick: 0.04, proj: 'dart', sound: 'dart', zoom: true, ideal: 26 }
  ];
  // En la Batalla campal todos empiezan con esta pistolita y buscan las otras armas tiradas en el mapa
  const PISTOL = { id: 'pistol', name: 'Pistolita de bolitas', mag: 12, rate: 4, dmg: 12, pellets: 1, spread: 0.018, speed: 85, gravity: 3, range: 60, reload: 1.2, kick: 0.02, proj: 'pellet', sound: 'rifle', ideal: 12 };
  const ALL_GUNS = [...WEAPONS, PISTOL];
  const CLASSES = {
    fusilero: { name: 'Fusilero', hp: 100, speed: 6.2, jump: 8.3, nades: 2, reloadMul: 0.7 },
    escudero: { name: 'Escudero', hp: 150, speed: 5.3, jump: 7.8, nades: 2, reloadMul: 1 },
    explorador: { name: 'Explorador', hp: 80, speed: 7.6, jump: 9.8, nades: 1, reloadMul: 1 },
    ingeniero: { name: 'Ingeniero', hp: 100, speed: 6.0, jump: 8.3, nades: 4, reloadMul: 1 }
  };
  const DIFFS = {
    facil: { spread: 0.1, reaction: 0.85, dmg: 0.55, turn: 3.2, rateMul: 1.6 },
    normal: { spread: 0.055, reaction: 0.55, dmg: 0.75, turn: 4.8, rateMul: 1.25 },
    dificil: { spread: 0.03, reaction: 0.32, dmg: 0.95, turn: 7, rateMul: 1 }
  };
  const ALLY_SKILL = { spread: 0.05, reaction: 0.5, dmg: 0.8, turn: 5, rateMul: 1.2 };
  const BOT_RANKS = ['Cabo', 'Sargento', 'Soldado', 'Capitán', 'Teniente', 'Coronel'];
  const BOT_NOUNS = ['Botón', 'Tapita', 'Clip', 'Goma', 'Lápiz', 'Chicle', 'Dado', 'Canica', 'Tuerca', 'Crayón', 'Yoyó', 'Trompo', 'Globo', 'Cubito', 'Pincel', 'Tiza',
    'Corcho', 'Imán', 'Peón', 'Ficha', 'Resorte', 'Bolita', 'Chapita', 'Sacapuntas', 'Pompón', 'Galleta', 'Fideo', 'Piedrita', 'Hojita', 'Bellota', 'Semilla', 'Ramita', 'Pochoclo', 'Caramelo'];

  // ------------------------------------------------------------------
  // Materiales y utilidades de construcción
  // ------------------------------------------------------------------
  const matCache = {};
  function mat(hex, opt = {}) {
    const key = hex + JSON.stringify(opt);
    if (matCache[key]) return matCache[key];
    const m = new BABYLON.StandardMaterial('m' + hex, scene);
    m.diffuseColor = C3.FromHexString(hex);
    const s = opt.spec ?? 0.15;
    m.specularColor = new C3(s, s, s);
    m.specularPower = opt.power ?? 32;
    if (opt.emissive) m.emissiveColor = C3.FromHexString(opt.emissive);
    if (opt.alpha !== undefined) m.alpha = opt.alpha;
    if (opt.noFog) m.fogEnabled = false;
    matCache[key] = m;
    return m;
  }
  const plastic = (hex) => {
    const m = mat(hex, { spec: 0.55, power: 64 });
    if (!m.__gloss) { m.__gloss = true; glossMats.push(m); setGloss(m, GFX[gfxLevel].gloss); }
    return m;
  };

  let colliders = []; // los del mapa que se está jugando (cada mapa tiene los suyos)
  function addCollider(x0, y0, z0, x1, y1, z1) {
    const c = { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } };
    colliders.push(c);
    return c;
  }
  const statics = [];
  function finishStatic(m, shadow = true) {
    m.receiveShadows = true;
    if (shadow) addCaster(m);
    statics.push(m);
    return m;
  }
  // Caja apoyada en "y" (la base queda en y)
  // Huellas de cosas apoyadas en el piso: ahí no crece el pasto 3D
  function box(name, w, h, d, x, y, z, material, opt = {}) {
    const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y + h / 2, z);
    m.material = typeof material === 'string' ? plastic(material) : material;
    if (opt.collide !== false) addCollider(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
    return finishStatic(m, opt.shadow !== false);
  }
  function cyl(name, diam, h, x, y, z, material, opt = {}) {
    const m = BABYLON.MeshBuilder.CreateCylinder(name, { diameter: diam, height: h, tessellation: opt.tess || 28 }, scene);
    m.position.set(x, y + h / 2, z);
    m.material = typeof material === 'string' ? plastic(material) : material;
    if (opt.collide !== false) { const r = diam * 0.45; addCollider(x - r, y, z - r, x + r, y + h, z + r); }
    return finishStatic(m, opt.shadow !== false);
  }
  function beam(name, diam, a, b, material) {
    const dir = b.subtract(a); const len = dir.length(); dir.normalize();
    const m = BABYLON.MeshBuilder.CreateCylinder(name, { diameter: diam, height: len, tessellation: 16 }, scene);
    m.position = a.add(b).scale(0.5);
    const axis = V3.Cross(V3.Up(), dir);
    const ang = Math.acos(clamp(V3.Dot(V3.Up(), dir), -1, 1));
    if (axis.length() > 1e-6) m.rotationQuaternion = BABYLON.Quaternion.RotationAxis(axis.normalize(), ang);
    m.material = typeof material === 'string' ? plastic(material) : material;
    return finishStatic(m);
  }
  function textTexture(w, h, draw) {
    const t = new BABYLON.DynamicTexture('tt', { width: w, height: h }, scene, true);
    draw(t.getContext(), w, h); t.update();
    return t;
  }
  function logoTexture() {
    return textTexture(1024, 512, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#3a86ff'); g.addColorStop(1, '#8338ec');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) { c.fillStyle = pick(['#ffd23f', '#ff006e', '#9ef01a', '#5ec8ff', '#fff']); c.fillRect(Math.random() * w, Math.random() * h, 14, 8); }
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '900 150px "Arial Black", Arial, sans-serif';
      c.fillStyle = '#2b2d42'; c.fillText('PLASTIC', w / 2 + 6, h * 0.36 + 6); c.fillText('ARMY', w / 2 + 6, h * 0.68 + 6);
      c.fillStyle = '#9ef01a'; c.fillText('PLASTIC', w / 2, h * 0.36);
      c.fillStyle = '#ffd23f'; c.fillText('ARMY', w / 2, h * 0.68);
    });
  }

  // ------------------------------------------------------------------
  // El mapa: Jardín (al aire libre)
  // Cuatro mesas (una base por equipo) al norte, sur, este y oeste. Cada base tiene un
  // puente directo a la mesa redonda del centro y puentes a las bases vecinas (pasando
  // por los ladrillos de las esquinas). Si te caes al pasto, quedas eliminado.
  // ------------------------------------------------------------------
  const BASE_D = 70, TABLE_HALF = 15, BRIDGE_W = 7, RAIL = 0.3, CIRCLE_R = 22, CORNER_HALF = 6, ENTRY_R = 18;
  const GROUND_Y = -30;
  const TEAM_DIR = [[0, -1], [0, 1], [1, 0], [-1, 0]]; // Azul: sur, Rojo: norte, Verde: este, Amarillo: oeste
  const TEAM_PLACE = ['Sur', 'Norte', 'Este', 'Oeste'];
  const baseCenter = (t) => ({ x: TEAM_DIR[t][0] * BASE_D, z: TEAM_DIR[t][1] * BASE_D });

  // --- Mapa para los bots: zonas por donde se puede caminar y un grafo de caminos ---
  // Nodos: 0-3 centro de cada base, 4-7 ladrillos de las esquinas, 8-11 entradas del círculo (una por base)
  const CORN = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const NODES = [];
  for (let t = 0; t < TEAMS; t++) NODES.push(baseCenter(t));
  CORN.forEach(([x, z]) => NODES.push({ x: x * BASE_D, z: z * BASE_D }));
  TEAM_DIR.forEach(([x, z]) => NODES.push({ x: x * ENTRY_R, z: z * ENTRY_R }));
  const cornIdx = (x, z) => 4 + CORN.findIndex(([a, b]) => a === x && b === z);
  const baseCorners = (t) => { const [dx, dz] = TEAM_DIR[t]; return dx === 0 ? [[1, dz], [-1, dz]] : [[dx, 1], [dx, -1]]; };
  const EDGES = [];
  for (let t = 0; t < TEAMS; t++) {
    EDGES.push([t, 8 + t]); // puente directo al centro
    for (const [cx, cz] of baseCorners(t)) EDGES.push([t, cornIdx(cx, cz)]);
  }
  // dentro del círculo solo se une cada entrada con las de al lado (así nadie choca con la sombrilla del centro)
  EDGES.push([8, 10], [10, 9], [9, 11], [11, 8]);
  const NN = NODES.length;
  const ND = [], NEXT = [];
  for (let i = 0; i < NN; i++) { ND.push(new Array(NN).fill(Infinity)); NEXT.push(new Array(NN).fill(-1)); ND[i][i] = 0; NEXT[i][i] = i; }
  for (const [a, b] of EDGES) {
    const d = Math.hypot(NODES[a].x - NODES[b].x, NODES[a].z - NODES[b].z);
    ND[a][b] = ND[b][a] = d; NEXT[a][b] = b; NEXT[b][a] = a;
  }
  for (let k = 0; k < NN; k++) for (let i = 0; i < NN; i++) for (let j = 0; j < NN; j++) {
    if (ND[i][k] + ND[k][j] < ND[i][j]) { ND[i][j] = ND[i][k] + ND[k][j]; NEXT[i][j] = NEXT[i][k]; }
  }
  // Zonas: rectángulos [x0,z0,x1,z1] o el círculo, cada una con los nodos que la tocan
  const REGIONS = [];
  const BRIDGE_REGIONS = [];
  const addRect = (x0, z0, x1, z1, nodes) => { const r = { rect: [x0, z0, x1, z1], nodes }; REGIONS.push(r); return r; };
  const CIRCLE_REGION = { circle: true, nodes: [8, 9, 10, 11] };
  REGIONS.push(CIRCLE_REGION);
  function inRegion(r, x, z, m = 0) {
    if (r.circle) return x * x + z * z < (CIRCLE_R - 0.8 - m) ** 2;
    return x > r.rect[0] + m && x < r.rect[2] - m && z > r.rect[1] + m && z < r.rect[3] - m;
  }
  const regionsAt = (x, z) => REGIONS.filter((r) => inRegion(r, x, z));
  function walkable(x, z, m = 0) { for (const r of REGIONS) if (inRegion(r, x, z, m)) return true; return false; }
  // ¿El tramo recto A→B pasa cerca de la sombrilla del centro?
  function hitsCenter(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = clamp(-(ax * dx + az * dz) / L2, 0, 1);
    return Math.hypot(ax + dx * t, az + dz * t) < 2.6;
  }
  function lineWalkable(ax, az, bx, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az));
    for (let i = 1; i <= n; i++) { const k = i / n; if (!walkable(ax + (bx - ax) * k, az + (bz - az) * k, 0.5)) return false; }
    return true;
  }
  // Camino de (ax,az) a (tx,tz) como lista de puntos, o null si no hay
  function findRoute(ax, az, tx, tz) {
    const sR = regionsAt(ax, az), gR = regionsAt(tx, tz);
    if (!gR.length) return null;
    const inCircle = (x, z) => inRegion(CIRCLE_REGION, x, z);
    if (sR.some((r) => gR.includes(r)) && !(inCircle(ax, az) && hitsCenter(ax, az, tx, tz))) return [{ x: tx, z: tz }];
    let starts = [...new Set(sR.flatMap((r) => r.nodes))];
    if (!starts.length) { // fuera de toda zona: ir al nodo más cercano
      let bi = 0, bd = Infinity;
      NODES.forEach((n, i) => { const d = Math.hypot(n.x - ax, n.z - az); if (d < bd) { bd = d; bi = i; } });
      starts = [bi];
    }
    const goals = [...new Set(gR.flatMap((r) => r.nodes))];
    let best = null, bestC = Infinity;
    for (const s of starts) {
      if (inCircle(ax, az) && s >= 8 && hitsCenter(ax, az, NODES[s].x, NODES[s].z)) continue;
      for (const g of goals) {
        if (inCircle(tx, tz) && g >= 8 && hitsCenter(NODES[g].x, NODES[g].z, tx, tz)) continue;
        const c = Math.hypot(NODES[s].x - ax, NODES[s].z - az) + ND[s][g] + Math.hypot(NODES[g].x - tx, NODES[g].z - tz);
        if (c < bestC) { bestC = c; best = [s, g]; }
      }
    }
    if (!best) return null;
    const pts = [];
    let n = best[0];
    pts.push(NODES[n]);
    while (n !== best[1]) { n = NEXT[n][best[1]]; if (n < 0) return null; pts.push(NODES[n]); }
    pts.push({ x: tx, z: tz });
    // atajo: si se puede ir derecho al punto siguiente sin pisar el vacío, se salta el primero
    while (pts.length >= 2 && lineWalkable(ax, az, pts[1].x, pts[1].z) && !hitsCenter(ax, az, pts[1].x, pts[1].z)) pts.shift();
    return pts.map((p) => ({ x: p.x, z: p.z }));
  }
  // Puntos donde pueden aparecer las cajas sorpresa
  const BOX_SPOTS = [];

  function stripeTexture(colors, n) {
    return textTexture(512, 64, (c, w, h) => { for (let i = 0; i < n; i++) { c.fillStyle = colors[i % colors.length]; c.fillRect((i * w) / n, 0, w / n + 1, h); } });
  }

  function buildWorld() {
    // --- Pasto, cielo y alrededores ---
    const grassMat = new BABYLON.StandardMaterial('grass', scene);
    grassMat.diffuseTexture = textTexture(512, 512, (c, w, h) => {
      c.fillStyle = '#6cc04a'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { c.fillStyle = pick(['#5fb33e', '#7ccd55', '#58a83a', '#86d65f']); c.fillRect(Math.random() * w, Math.random() * h, 2, 5 + Math.random() * 6); }
    });
    grassMat.diffuseTexture.uScale = 40; grassMat.diffuseTexture.vScale = 40;
    grassMat.specularColor = C3.Black(); addBump(grassMat, 2.5);
    const ground = BABYLON.MeshBuilder.CreateGround('ground', { width: 1200, height: 1200 }, scene);
    ground.position.y = GROUND_Y; ground.material = grassMat; finishStatic(ground, false);

    // árboles lejanos
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand(-0.15, 0.15), r = rand(210, 290);
      const x = Math.cos(a) * r, z = Math.sin(a) * r, th = rand(70, 110);
      cyl('trunk', rand(7, 11), th, x, GROUND_Y, z, mat('#8d5a34'), { collide: false, shadow: false, tess: 12 });
      for (let k = 0; k < 3; k++) {
        const f = BABYLON.MeshBuilder.CreateSphere('leaf', { diameter: rand(45, 65), segments: 8 }, scene);
        f.position.set(x + rand(-14, 14), GROUND_Y + th + rand(-6, 14), z + rand(-14, 14));
        f.material = mat(pick(['#3f9b3a', '#4caf50', '#2e8b3a'])); finishStatic(f, false);
      }
    }
    // nubes
    const cloudMat = mat('#ffffff', { emissive: '#e8f4ff', noFog: true });
    for (let i = 0; i < 10; i++) {
      const a = rand(0, Math.PI * 2), r = rand(150, 320), x = Math.cos(a) * r, z = Math.sin(a) * r, y = rand(120, 170);
      for (let k = 0; k < 4; k++) {
        const c = BABYLON.MeshBuilder.CreateSphere('cloud', { diameter: rand(22, 38), segments: 8 }, scene);
        c.position.set(x + k * rand(12, 18) - 25, y + rand(-4, 4), z + rand(-8, 8)); c.scaling.y = 0.55;
        c.material = cloudMat; finishStatic(c, false);
      }
    }
    // flores gigantes y arbustos que asoman entre las mesas
    const flower = (x, z, hgt, petal) => {
      cyl('stem', 0.9, hgt, x, GROUND_Y, z, mat('#3c9a3c'), { collide: false, shadow: false, tess: 8 });
      const top = GROUND_Y + hgt;
      for (let k = 0; k < 6; k++) {
        const p = BABYLON.MeshBuilder.CreateSphere('petal', { diameter: 3.2, segments: 8 }, scene);
        p.position.set(x + Math.cos(k * 1.047) * 2.2, top, z + Math.sin(k * 1.047) * 2.2); p.scaling.y = 0.35;
        p.material = plastic(petal); finishStatic(p, false);
      }
      const ctr = BABYLON.MeshBuilder.CreateSphere('fc', { diameter: 2.6, segments: 8 }, scene);
      ctr.position.set(x, top + 0.3, z); ctr.scaling.y = 0.6; ctr.material = plastic('#ffd23f'); finishStatic(ctr, false);
    };
    [[38, 38, 22], [-38, -38, 21], [-38, 38, 20], [38, -38, 23], [104, 45, 30], [-104, -45, 29], [45, -104, 31], [-45, 104, 28], [100, 100, 27], [-100, -100, 26]]
      .forEach(([x, z, hh], i) => flower(x, z, hh, ['#ff70a6', '#ffffff', '#c77dff', '#ff9f1c'][i % 4]));
    for (const [x, z] of [[-122, 30], [122, -30], [30, 124], [-30, -124], [112, 112], [-114, -112]]) {
      const b = BABYLON.MeshBuilder.CreateSphere('bush', { diameter: rand(22, 30), segments: 10 }, scene);
      b.position.set(x, GROUND_Y + 6, z); b.scaling.y = 0.75; b.material = mat('#4e9f3d'); finishStatic(b, false);
    }
    // una pelota gigante tirada en el pasto
    const ball = BABYLON.MeshBuilder.CreateSphere('ball', { diameter: 26, segments: 20 }, scene);
    ball.position.set(-52, GROUND_Y + 13, 118);
    const bm = new BABYLON.StandardMaterial('ballMat', scene); bm.diffuseTexture = stripeTexture(['#ff006e', '#ffffff', '#3a86ff', '#ffffff', '#ffd23f', '#ffffff'], 6); bm.specularColor = new C3(0.4, 0.4, 0.4);
    ball.material = bm; finishStatic(ball, false);

    // --- Materiales ---
    const wood = new BABYLON.StandardMaterial('wood', scene);
    wood.diffuseTexture = textTexture(512, 512, (c, w, h) => {
      c.fillStyle = '#d4a373'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        c.strokeStyle = `rgba(120,70,30,${0.06 + Math.random() * 0.14})`; c.lineWidth = 1 + Math.random() * 3;
        const y = Math.random() * h; c.beginPath(); c.moveTo(0, y);
        for (let x = 0; x <= w; x += 32) c.lineTo(x, y + Math.sin(x / 70 + i) * 5);
        c.stroke();
      }
    });
    wood.diffuseTexture.uScale = 2; wood.diffuseTexture.vScale = 2;
    wood.specularColor = new C3(0.12, 0.1, 0.08); addBump(wood, 3);
    const rulerMat = new BABYLON.StandardMaterial('ruler', scene);
    rulerMat.diffuseTexture = textTexture(512, 64, (c, w, h) => {
      c.fillStyle = '#ffd166'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#7a5c12';
      for (let i = 0; i <= 50; i++) { const x = (i * w) / 50; c.fillRect(x, 0, 2, i % 5 === 0 ? 14 : 7); c.fillRect(x, h - (i % 5 === 0 ? 14 : 7), 2, 14); }
    });
    rulerMat.specularColor = new C3(0.3, 0.3, 0.3);

    // --- Mesa redonda del centro (con sombrilla) ---
    cyl('roundTop', CIRCLE_R * 2, 2, 0, -2, 0, wood, { collide: false, shadow: false, tess: 64 });
    cyl('roundRim', CIRCLE_R * 2 + 0.4, 0.5, 0, -2.2, 0, '#a47148', { collide: false, shadow: false, tess: 64 });
    cyl('roundLeg', 4, 28, 0, GROUND_Y, 0, '#a47148', { collide: false, shadow: false });
    cyl('roundFoot', 16, 1.2, 0, GROUND_Y, 0, '#a47148', { collide: false, shadow: false });
    // el piso del círculo se arma con franjas cruzadas (la física solo entiende cajas)
    const STRIPS = 16, sw = (CIRCLE_R * 2) / STRIPS;
    for (let i = 0; i < STRIPS; i++) {
      const z0 = -CIRCLE_R + i * sw, z1 = z0 + sw, zEdge = Math.max(Math.abs(z0), Math.abs(z1));
      const hw = Math.sqrt(Math.max(0, CIRCLE_R * CIRCLE_R - zEdge * zEdge));
      if (hw > 0.5) { addCollider(-hw, -2, z0, hw, 0, z1); addCollider(z0, -2, -hw, z1, 0, hw); }
    }
    cyl('umbPole', 0.8, 16, 0, 0, 0, '#f1f3f5', { tess: 12 });
    cyl('umbBase', 4, 0.8, 0, 0, 0, '#495057');
    const canopy = BABYLON.MeshBuilder.CreateCylinder('canopy', { diameterTop: 0.6, diameterBottom: 30, height: 5, tessellation: 16 }, scene);
    canopy.position.set(0, 14.5, 0);
    const cm = new BABYLON.StandardMaterial('canopyMat', scene); cm.diffuseTexture = stripeTexture(['#ff4d6d', '#ffffff'], 16); cm.specularColor = new C3(0.2, 0.2, 0.2); cm.backFaceCulling = false;
    canopy.material = cm; finishStatic(canopy);
    // bloques de juguete para cubrirse en el centro
    [[1, 1, 2.4, '#ff9f1c'], [-1, -1, 2.4, '#8338ec'], [1, -1, 1.2, '#06d6a0'], [-1, 1, 1.2, '#ff70a6']].forEach(([sx, sz, hh, col]) => {
      box('block', 2.4, hh, 2.4, sx * 4.2, 0, sz * 4.2, col);
    });
    [[0.38, 0.92], [-0.92, 0.38], [-0.38, -0.92], [0.92, -0.38]].forEach(([x, z], i) => {
      box('cBlock', 2, 1.2, 2, x * 16.5, 0, z * 16.5, ['#3a86ff', '#ef233c', '#2fb344', '#ffbe0b'][i]);
    });
    // más cobertura en la mesa redonda (ahora es más grande)
    [[1, 0, 2.2, '#ffd23f'], [0, 1, 1.2, '#3a86ff'], [-1, 0, 2.2, '#ef233c'], [0, -1, 1.2, '#2fb344']].forEach(([sx, sz, hh, col]) => box('mBlock', 2.2, hh, 2.2, sx * 8.5, 0, sz * 8.5, col));
    // las cajas sorpresa aparecen solo acá, en el medio
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; BOX_SPOTS.push({ x: Math.cos(a) * 10, z: Math.sin(a) * 10 }); }

    // --- Puentes anchos (reglas) con barandas de lápiz y cosas para cubrirse ---
    const railMats = ['#ffbe0b', '#fb5607', '#8338ec', '#06d6a0'];
    const coverCols = ['#ff70a6', '#3a86ff', '#9ef01a', '#ff9f1c', '#8338ec', '#ffd23f'];
    function bridge(ax, az, bx, bz, nodes) {
      const alongX = az === bz, hw = BRIDGE_W / 2;
      const x0 = alongX ? Math.min(ax, bx) : ax - hw, x1 = alongX ? Math.max(ax, bx) : ax + hw;
      const z0 = alongX ? az - hw : Math.min(az, bz), z1 = alongX ? az + hw : Math.max(az, bz);
      const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const len = alongX ? w : d;
      const m = BABYLON.MeshBuilder.CreateBox('bridge', { width: len, height: 0.6, depth: BRIDGE_W }, scene);
      m.position.set(cx, -0.3, cz); if (!alongX) m.rotation.y = Math.PI / 2;
      m.material = rulerMat; finishStatic(m, false);
      addCollider(x0, -0.6, z0, x1, 0, z1);
      for (const s of [-1, 1]) {
        const rc = s * (hw - RAIL / 2);
        if (alongX) addCollider(x0, 0, az + rc - RAIL / 2, x1, 1.1, az + rc + RAIL / 2);
        else addCollider(ax + rc - RAIL / 2, 0, z0, ax + rc + RAIL / 2, 1.1, z1);
        const a = alongX ? new V3(x0, 1.0, az + rc) : new V3(ax + rc, 1.0, z0);
        const b = alongX ? new V3(x1, 1.0, az + rc) : new V3(ax + rc, 1.0, z1);
        beam('rail', 0.32, a, b, pick(railMats));
        const posts = Math.max(2, Math.round(len / 4));
        for (let i = 0; i <= posts; i++) {
          const k = i / posts;
          const px = alongX ? x0 + w * k : ax + rc, pz = alongX ? az + rc : z0 + d * k;
          box('post', 0.25, 1.0, 0.25, px, 0, pz, '#adb5bd', { collide: false });
        }
      }
      // cosas para cubrirse a los costados (el medio queda libre para pasar)
      const n = Math.max(1, Math.floor((len - 4) / 6.5));
      for (let i = 0; i < n; i++) {
        const k = (i + 1) / (n + 1), side = i % 2 ? 1 : -1, tall = i % 3 === 1;
        const along = (alongX ? x0 : z0) + len * k, lat = side * 2.25;
        const bxp = alongX ? along : ax + lat, bzp = alongX ? az + lat : along;
        const hh = tall ? 2.3 : 1.25;
        box('bCover', alongX ? 1.8 : 1.5, hh, alongX ? 1.5 : 1.8, bxp, 0, bzp, coverCols[(i + Math.abs(Math.round(ax + az))) % coverCols.length]);
      }
      // zona caminable (un poco más larga para que empalme con lo que une)
      const r = alongX ? addRect(x0 - 1.5, z0 + RAIL, x1 + 1.5, z1 - RAIL, nodes) : addRect(x0 + RAIL, z0 - 1.5, x1 - RAIL, z1 + 1.5, nodes);
      BRIDGE_REGIONS.push(r);
    }
    // esquinas: ladrillos de juguete
    CORN.forEach(([kx, kz], j) => {
      const x = kx * BASE_D, z = kz * BASE_D, s = CORNER_HALF * 2;
      box('brick', s, 2, s, x, -2, z, '#e63946', { shadow: false });
      for (const ox of [-2.5, 2.5]) for (const oz of [-2.5, 2.5]) cyl('stud', 2.8, 0.25, x + ox, 0, z + oz, '#e63946', { collide: false, shadow: false, tess: 16 });
      cyl('brickLeg', 2, 28, x, GROUND_Y, z, '#adb5bd', { collide: false, shadow: false, tess: 10 });
      box('cornerWall', 2, 2.3, 2, x + kx * 2.6, 0, z + kz * 2.6, '#ffd23f'); // refugio en la punta de afuera
      addRect(x - CORNER_HALF, z - CORNER_HALF, x + CORNER_HALF, z + CORNER_HALF, [4 + j]);
    });
    for (let t = 0; t < TEAMS; t++) {
      const [dx, dz] = TEAM_DIR[t], cx = dx * BASE_D, cz = dz * BASE_D;
      // puente directo al centro
      if (dz === 0) bridge(dx * (BASE_D - TABLE_HALF), 0, dx * (CIRCLE_R - 0.1), 0, [t, 8 + t]);
      else bridge(0, dz * (BASE_D - TABLE_HALF), 0, dz * (CIRCLE_R - 0.1), [t, 8 + t]);
      // puentes a las bases vecinas (por las esquinas)
      for (const [kx, kz] of baseCorners(t)) {
        if (dz === 0) bridge(cx, kz * TABLE_HALF, cx, kz * (BASE_D - CORNER_HALF), [t, cornIdx(kx, kz)]);
        else bridge(kx * TABLE_HALF, cz, kx * (BASE_D - CORNER_HALF), cz, [t, cornIdx(kx, kz)]);
      }
    }
    // --- Las cuatro bases: una mesa por equipo ---
    for (let t = 0; t < TEAMS; t++) buildBase(t, wood);

    mergeStatics();
    statics.forEach((m) => m.freezeWorldMatrix());
  }

  // Junta las piezas quietas que comparten material en una sola malla: muchas menos llamadas de dibujo (clave en celulares)
  function mergeStatics() {
    const groups = new Map();
    for (const m of statics) {
      if (!m.material) continue;
      const casts = casterSet.has(m);
      const key = m.material.uniqueId + (casts ? 's' : 'n');
      if (!groups.has(key)) groups.set(key, { mtl: m.material, casts, list: [] });
      groups.get(key).list.push(m);
    }
    statics.length = 0;
    for (const { mtl, casts, list } of groups.values()) {
      if (list.length === 1) { statics.push(list[0]); continue; }
      if (casts) list.forEach(removeCaster);
      const merged = BABYLON.Mesh.MergeMeshes(list, true, true);
      if (!merged) { statics.push(...list); continue; }
      merged.material = mtl; merged.receiveShadows = true;
      if (casts) addCaster(merged);
      statics.push(merged);
    }
  }

  function buildBase(t, wood) {
    const [dx, dz] = TEAM_DIR[t], cx = dx * BASE_D, cz = dz * BASE_D, H2 = TABLE_HALF;
    // (u, v) son coordenadas de la base: v positivo = hacia afuera del mapa, u = hacia los costados
    const L = (u, v) => [cx - u * dz + v * dx, cz + u * dx + v * dz];
    const team = TEAM_HEX[t];
    box('table', H2 * 2, 2, H2 * 2, cx, -2, cz, wood, { shadow: false });
    for (const a of [-1, 1]) for (const b of [-1, 1]) box('tLeg', 2.4, 28, 2.4, cx + a * (H2 - 2), GROUND_Y, cz + b * (H2 - 2), '#a47148', { collide: false, shadow: false });
    addRect(cx - H2, cz - H2, cx + H2, cz + H2, [t]);
    // mantel a cuadros del color del equipo
    const cloth = new BABYLON.StandardMaterial('cloth' + t, scene);
    cloth.diffuseTexture = textTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.fillStyle = team; c.globalAlpha = 0.55;
      for (let i = 0; i < 8; i++) { c.fillRect(i * 32, 0, 16, h); c.fillRect(0, i * 32, w, 16); }
    });
    cloth.diffuseTexture.uScale = cloth.diffuseTexture.vScale = 3; cloth.specularColor = C3.Black(); addBump(cloth, 1.2);
    box('cloth', H2 * 2 - 1.5, 0.05, H2 * 2 - 1.5, cx, 0, cz, cloth, { collide: false, shadow: false });
    // bandera en el borde de afuera
    const [fx, fz] = L(0, H2 - 1.5);
    cyl('flagPole', 0.4, 10, fx, 0, fz, '#f1f3f5', { tess: 10 });
    const flag = BABYLON.MeshBuilder.CreateBox('flag', { width: dz ? 4 : 0.12, height: 2.6, depth: dz ? 0.12 : 4 }, scene);
    flag.position.set(fx + (dz ? 2.1 : 0), 8.6, fz + (dz ? 0 : 2.1)); flag.material = plastic(team); finishStatic(flag);
    // cosas para cubrirse (dejando libres los pasillos hacia los tres puentes)
    for (const s of [-1, 1]) {
      const [lx, lz] = L(s * 9, -9);
      box('lunchbox', 4.5, 2.6, 4.5, lx, 0, lz, team);
      box('lunchLid', 4.7, 0.4, 4.7, lx, 2.6, lz, TEAM_LIGHT[t], { collide: false });
      const [ux, uz] = L(s * 9, 9);
      cyl('cup', 3, 4, ux, 0, uz, s < 0 ? '#ffffff' : TEAM_LIGHT[t]);
    }
    const [px, pz] = L(-4, 5);
    cyl('plate', 5, 0.15, px, 0, pz, '#f8f9fa', { collide: false, shadow: false });
  }

  // ------------------------------------------------------------------
  // Mapas de la Batalla campal: Plaza y Casa de 2 pisos.
  // Cada mapa guarda sus piezas y sus paredes (colliders); se arma la primera vez que se juega
  // y después solo se prende o se apaga.
  // ------------------------------------------------------------------
  const MAPS = {
    jardin: { id: 'jardin', name: 'Jardín', built: true, meshes: [], colliders: [] },
    plaza: { id: 'plaza', name: 'Plaza', players: 50, drop: 12, built: false, meshes: [], colliders: [], nav: null },
    casa: { id: 'casa', name: 'Casa', players: 50, drop: 12, built: false, meshes: [], colliders: [], nav: null },
    barrio: { id: 'barrio', name: 'Barrio', players: 50, drop: 12, built: false, meshes: [], colliders: [], nav: null },
    cubos: { id: 'cubos', name: 'Cubos', built: false, meshes: [], colliders: [], nav: null }
  };
  let curMap = MAPS.jardin;
  // Los mapas se arman siempre igual (números al azar con semilla): así todos los jugadores online ven lo mismo
  function withSeed(key, fn) {
    let seed = 7; for (const ch of key) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
    const real = Math.random;
    Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    try { fn(); } finally { Math.random = real; }
  }
  function setMap(id) {
    const m = MAPS[id];
    if (!m.built) {
      colliders = m.colliders; colGrid = null; statics.length = 0;
      withSeed(id, ({ plaza: buildPlaza, casa: buildCasa, barrio: buildBarrio, cubos: buildCubos })[id]);
      mergeStatics();

      statics.forEach((s) => s.freezeWorldMatrix());
      m.meshes = statics.slice(); statics.length = 0;
      m.grid = colGrid = buildColGrid(m.colliders);
      if (!m.noNav) m.nav = buildNav(m.bounds);
      m.built = true;
    }
    for (const k in MAPS) if (MAPS[k] !== m) MAPS[k].meshes.forEach((s) => s.setEnabled(false));
    m.meshes.forEach((s) => s.setEnabled(true));
    colliders = m.colliders; colGrid = m.grid; curMap = m;
    scene.fogStart = m.fog ? m.fog[0] : 220; scene.fogEnd = m.fog ? m.fog[1] : 600;
  }

  // --- Caminos para los bots: grilla de baldosas donde uno se puede parar (puede haber varias
  // alturas en la misma baldosa, como el piso 1 y el piso 2) y búsqueda A* ---
  const navQ = [];
  function buildNav(bd) {
    const [x0, z0, x1, z1, cell] = bd;
    const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell);
    const cols = new Array(nx * nz), nodes = [];
    const probe = { pos: new V3(), r: 0.45, h: 1.7 };
    for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
      const x = x0 + (ix + 0.5) * cell, z = z0 + (iz + 0.5) * cell, list = [];
      const tops = [];
      for (const c of queryBox(x, z, x, z, navQ)) if (x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z) tops.push(c.max.y);
      tops.sort((a, b) => a - b);
      for (const y of tops) {
        if (list.length && y - nodes[list[list.length - 1]].y < 0.05) continue;
        probe.pos.set(x, y + 0.02, z);
        if (collidesAny(probe)) continue;
        list.push(nodes.length); nodes.push({ x, y, z, ix, iz, nb: [] });
      }
      cols[ix * nz + iz] = list;
    }
    const colAt = (ix, iz) => (ix < 0 || iz < 0 || ix >= nx || iz >= nz ? null : cols[ix * nz + iz]);
    const near = (list, y) => { let best = -1, bd2 = STEP + 0.01; if (list) for (const k of list) { const d = Math.abs(nodes[k].y - y); if (d < bd2) { bd2 = d; best = k; } } return best; };
    for (const n of nodes) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dz) continue;
        const k = near(colAt(n.ix + dx, n.iz + dz), n.y);
        if (k < 0) continue;
        if (dx && dz && (near(colAt(n.ix + dx, n.iz), n.y) < 0 || near(colAt(n.ix, n.iz + dz), n.y) < 0)) continue;
        n.nb.push(k);
      }
    }
    // solo sirve la parte más grande conectada (el techo o la punta de una pared no cuentan)
    const comp = new Int32Array(nodes.length).fill(-1);
    let bestC = -1, bestN = 0;
    for (let i = 0, c = 0; i < nodes.length; i++) {
      if (comp[i] >= 0) continue;
      let cnt = 0; const st = [i]; comp[i] = c;
      while (st.length) { const u = st.pop(); cnt++; for (const v of nodes[u].nb) if (comp[v] < 0) { comp[v] = c; st.push(v); } }
      if (cnt > bestN) { bestN = cnt; bestC = c; }
      c++;
    }
    const main = [];
    for (let i = 0; i < cols.length; i++) if (cols[i]) cols[i] = cols[i].filter((k) => comp[k] === bestC);
    nodes.forEach((n, i) => { if (comp[i] === bestC) main.push(i); });
    function nodeAt(x, y, z) {
      const ix = Math.floor((x - x0) / cell), iz = Math.floor((z - z0) / cell);
      let best = -1, bdd = Infinity;
      for (let r = 0; r <= 4 && best < 0; r++) {
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
          if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
          const list = colAt(ix + a, iz + b); if (!list) continue;
          for (const k of list) {
            const n = nodes[k], dy = n.y - y;
            if (dy > 1.2) continue;
            const d = Math.hypot(n.x - x, n.z - z) + Math.abs(dy) * 2;
            if (d < bdd) { bdd = d; best = k; }
          }
        }
      }
      return best;
    }
    // ¿se puede ir derecho de a hasta b sin cambiar de altura?
    function flatLine(a, b) {
      if (Math.abs(a.y - b.y) > 0.05) return false;
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
      for (let i = 1; i < n; i++) {
        const k = i / n, x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
        const list = colAt(Math.floor((x - x0) / cell), Math.floor((z - z0) / cell));
        if (!list || !list.some((q) => Math.abs(nodes[q].y - a.y) < 0.05)) return false;
      }
      return true;
    }
    const N = nodes.length, gs = new Float32Array(N), came = new Int32Array(N), seen = new Int32Array(N), closed = new Int32Array(N);
    let stamp = 0;
    function route(ax, ay, az, tx, ty, tz) {
      const s = nodeAt(ax, ay, az), g = nodeAt(tx, ty, tz);
      if (s < 0 || g < 0) return null;
      stamp++;
      const G = nodes[g], hf = (k) => Math.hypot(nodes[k].x - G.x, nodes[k].y - G.y, nodes[k].z - G.z);
      const heap = [], hk = [];
      const push = (k, f) => { heap.push(f); hk.push(k); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p] <= heap[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [hk[p], hk[i]] = [hk[i], hk[p]]; i = p; } };
      const pop = () => {
        const top = hk[0], lf = heap.pop(), lk = hk.pop();
        if (heap.length) { heap[0] = lf; hk[0] = lk; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l] < heap[m]) m = l; if (r < heap.length && heap[r] < heap[m]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [hk[m], hk[i]] = [hk[i], hk[m]]; i = m; } }
        return top;
      };
      gs[s] = 0; seen[s] = stamp; came[s] = -1; push(s, hf(s));
      let found = false, exp = 0;
      while (hk.length) {
        const u = pop();
        if (closed[u] === stamp) continue;
        closed[u] = stamp;
        if (u === g) { found = true; break; }
        if (++exp > 9000) break;
        const U = nodes[u];
        for (const v of U.nb) {
          if (closed[v] === stamp) continue;
          const V = nodes[v], ng = gs[u] + Math.hypot(V.x - U.x, (V.y - U.y) * 1.5, V.z - U.z);
          if (seen[v] !== stamp || ng < gs[v]) { seen[v] = stamp; gs[v] = ng; came[v] = u; push(v, ng + hf(v)); }
        }
      }
      if (!found) return null;
      const path = [];
      for (let k = g; k >= 0; k = came[k]) path.push(nodes[k]);
      path.reverse();
      // atajos: en los tramos planos se va derecho
      const out = [];
      let cur = path[0], i = 1;
      if (path.length === 1) return [{ x: G.x, y: G.y, z: G.z }];
      while (i < path.length) {
        let j = i;
        while (j + 1 < path.length && j - i < 14 && flatLine(cur, path[j + 1])) j++;
        out.push({ x: path[j].x, y: path[j].y, z: path[j].z }); cur = path[j]; i = j + 1;
      }
      return out;
    }
    const randomPoint = () => { const n = nodes[pick(main)]; return { x: n.x, y: n.y, z: n.z }; };
    const pointNear = (x, y, z) => { const k = nodeAt(x, y, z); return k < 0 ? null : { x: nodes[k].x, y: nodes[k].y, z: nodes[k].z }; };
    return { route, randomPoint, nodeAt, pointNear, size: main.length, nodes, main };
  }

  function grassMaterial(name, scale) {
    const g = new BABYLON.StandardMaterial(name, scene);
    g.diffuseTexture = textTexture(512, 512, (c, w, h) => {
      c.fillStyle = '#6cc04a'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { c.fillStyle = pick(['#5fb33e', '#7ccd55', '#58a83a', '#86d65f']); c.fillRect(Math.random() * w, Math.random() * h, 2, 5 + Math.random() * 6); }
    });
    g.diffuseTexture.uScale = g.diffuseTexture.vScale = scale;
    g.specularColor = C3.Black(); addBump(g, 2.5);
    return g;
  }
  function woodMaterial(name, base, line, scale) {
    const w = new BABYLON.StandardMaterial(name, scene);
    w.diffuseTexture = textTexture(512, 512, (c, W, Hh) => {
      c.fillStyle = base; c.fillRect(0, 0, W, Hh);
      for (let i = 0; i < 8; i++) { c.fillStyle = line; c.fillRect(0, (i * Hh) / 8, W, 3); }
      for (let i = 0; i < 60; i++) { c.strokeStyle = 'rgba(90,50,20,0.12)'; c.lineWidth = 1 + Math.random() * 2; const y = Math.random() * Hh; c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= W; x += 32) c.lineTo(x, y + Math.sin(x / 60 + i) * 3); c.stroke(); }
    });
    w.diffuseTexture.uScale = w.diffuseTexture.vScale = scale;
    w.specularColor = new C3(0.1, 0.08, 0.06); addBump(w, 3);
    return w;
  }
  function sphereDeco(d, x, y, z, hex, sy = 1) {
    const s = BABYLON.MeshBuilder.CreateSphere('deco', { diameter: d, segments: 10 }, scene);
    s.position.set(x, y, z); s.scaling.y = sy; s.material = typeof hex === 'string' ? mat(hex) : hex; finishStatic(s, false);
    return s;
  }
  function tree(x, z, h = 7, leaf = '#4caf50', collide = true) {
    cyl('trunk', 1.6, h, x, 0, z, mat('#8d5a34'), { tess: 12, collide });
    for (let k = 0; k < 3; k++) sphereDeco(rand(6, 8), x + rand(-1.8, 1.8), h + rand(-0.5, 2), z + rand(-1.8, 1.8), pick([leaf, '#3f9b3a', '#5cbf4f']));
  }
  // Pared con huecos (puertas o ventanas). Recta en X (en z fijo) o en Z (en x fijo).
  // holes: [centro a lo largo de la pared, ancho, y0, y1]
  function wall(alongX, fixed, a0, a1, y0, y1, th, material, holes = [], opt = {}) {
    const cuts = [a0, a1];
    holes.forEach(([c, w]) => cuts.push(c - w / 2, c + w / 2));
    const xs = [...new Set(cuts)].sort((p, q) => p - q).filter((v) => v >= a0 && v <= a1);
    for (let i = 0; i < xs.length - 1; i++) {
      const s0 = xs[i], s1 = xs[i + 1], mid = (s0 + s1) / 2, len = s1 - s0;
      if (len < 0.01) continue;
      const hs = holes.filter(([c, w]) => mid > c - w / 2 && mid < c + w / 2);
      const pieces = [];
      if (!hs.length) pieces.push([y0, y1]);
      else { const [, , hy0, hy1] = hs[0]; if (hy0 > y0) pieces.push([y0, hy0]); if (hy1 < y1) pieces.push([hy1, y1]); }
      for (const [p0, p1] of pieces) {
        if (alongX) box('wall', len, p1 - p0, th, mid, p0, fixed, material, opt);
        else box('wall', th, p1 - p0, len, fixed, p0, mid, material, opt);
      }
    }
  }
  // Losa (piso o techo) con agujeros rectangulares [x0,z0,x1,z1]
  function slab(x0, z0, x1, z1, y0, y1, material, holes = []) {
    const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[2]])])].filter((v) => v >= x0 && v <= x1).sort((a, b) => a - b);
    for (let i = 0; i < xs.length - 1; i++) {
      const xa = xs[i], xb = xs[i + 1], xm = (xa + xb) / 2;
      const hs = holes.filter((h) => xm > h[0] && xm < h[2]).map((h) => [h[1], h[3]]).sort((a, b) => a[0] - b[0]);
      let z = z0;
      const spans = [];
      for (const [hz0, hz1] of hs) { if (hz0 > z) spans.push([z, hz0]); z = Math.max(z, hz1); }
      if (z < z1) spans.push([z, z1]);
      for (const [za, zb] of spans) box('slab', xb - xa, y1 - y0, zb - za, xm, y0, (za + zb) / 2, material, { shadow: false });
    }
  }
  // Escalera de escalones de 0,5 (los soldaditos los suben solos). dir: hacia dónde sube (+1/-1) a lo largo de X
  function stairsX(xStart, dir, zc, width, topY, material) {
    const n = Math.round(topY / 0.5), depth = 1; // 1 m: coincide con las baldosas del mapa de los bots
    for (let i = 0; i < n; i++) {
      const xa = xStart + dir * i * depth, xm = xa + dir * depth / 2;
      box('step', depth, 0.5 * (i + 1), width, xm, 0, zc, i % 2 ? material : mat('#f8f9fa'));
    }
    return xStart + dir * n * depth;
  }

  // --- PLAZA: al aire libre, con pasto, fuente, juegos, arenero y glorieta ---
  function buildPlaza() {
    const S = 100;
    MAPS.plaza.bounds = [-S, -S, S, S, 1.25];
    const ground = BABYLON.MeshBuilder.CreateGround('pGround', { width: 900, height: 900 }, scene);
    ground.material = grassMaterial('pGrass', 70); finishStatic(ground, false);
    addCollider(-S - 6, -1, -S - 6, S + 6, 0, S + 6);
    // caminos de piedra en cruz y un anillo alrededor de la fuente
    const stone = mat('#eadfc8');
    box('path', 6, 0.04, 2 * S, 0, 0, 0, stone, { collide: false, shadow: false });
    box('path', 2 * S, 0.04, 6, 0, 0, 0, stone, { collide: false, shadow: false });
    const ring = BABYLON.MeshBuilder.CreateTorus('pRing', { diameter: 30, thickness: 6, tessellation: 64 }, scene);
    ring.scaling.y = 0.012; ring.position.y = 0.03; ring.material = stone; finishStatic(ring, false);
    // fuente en el medio
    cyl('basin', 14, 0.9, 0, 0, 0, '#d6ccc2', { collide: false, tess: 40 });
    cyl('water', 12.6, 0.95, 0, 0, 0, mat('#5ec8ff', { emissive: '#1b6a9c', alpha: 0.85 }), { collide: false, shadow: false, tess: 40 });
    for (let i = 0; i < 14; i++) { const z0 = -7 + i, z1 = z0 + 1, ze = Math.max(Math.abs(z0), Math.abs(z1)), hw = Math.sqrt(Math.max(0, 49 - ze * ze)); if (hw > 0.3) addCollider(-hw, 0, z0, hw, 0.9, z1); }
    cyl('fCol', 2.2, 3.6, 0, 0.9, 0, '#c9bba9', { tess: 16 });
    cyl('fBowl', 5.2, 0.6, 0, 4.4, 0, '#d6ccc2', { tess: 24 });
    cyl('fJet', 0.5, 2.4, 0, 5, 0, mat('#8fd8ff', { emissive: '#4aa8e0', alpha: 0.7 }), { collide: false, shadow: false, tess: 8 });
    sphereDeco(1.6, 0, 7.4, 0, mat('#8fd8ff', { emissive: '#4aa8e0', alpha: 0.7 }));
    // bancos al lado de los caminos
    const bench = (x, z, alongZ, back) => {
      const w = alongZ ? 1.2 : 4, d = alongZ ? 4 : 1.2;
      box('bench', w, 0.6, d, x, 0, z, '#b5651d');
      if (alongZ) box('bBack', 0.3, 1.0, 4, x + back * 0.55, 0.6, z, '#8d4b16'); else box('bBack', 4, 1.0, 0.3, x, 0.6, z + back * 0.55, '#8d4b16');
    };
    for (const s of [-1, 1]) for (const d of [17, 40, 64, 86]) { bench(4.6, s * d, true, 1); bench(-4.6, s * d + 6 * s, true, -1); bench(s * d, 4.6, false, 1); bench(s * d + 6 * s, -4.6, false, -1); }
    // faroles
    for (const [x, z] of [[11, 11], [-11, 11], [11, -11], [-11, -11], [4, 30], [-4, -30], [30, -4], [-30, 4], [-4, 58], [4, -58], [58, 4], [-58, -4], [4, 84], [-4, -84], [84, -4], [-84, 4]]) {
      cyl('lamp', 0.35, 6, x, 0, z, '#495057', { tess: 8 });
      sphereDeco(1.1, x, 6.3, z, mat('#fff3b0', { emissive: '#ffd23f' }));
    }
    // árboles
    for (const [x, z] of [[22.4, 35.2], [38.4, 19.2], [-22.4, 35.2], [-35.2, 22.4], [22.4, -35.2], [38.4, -22.4], [-25.6, -32], [-38.4, -19.2], [16, 83.2], [-16, 83.2], [83.2, 16], [83.2, -16], [-83.2, 16], [-83.2, -16], [16, -83.2], [-16, -83.2], [40, 72], [-72, -40]]) tree(x, z, rand(6.5, 8.5));
    // canteros con flores (sirven para cubrirse)
    for (const [x, z, w, d] of [[29, 50, 6, 2], [-29, -50, 6, 2], [50, -29, 2, 6], [-50, 29, 2, 6], [70, 32, 2, 6], [-70, -32, 2, 6], [18, 31, 6, 2], [-18, -31, 6, 2]]) {
      box('planter', w, 0.9, d, x, 0, z, '#bc6c25');
      box('soil', w - 0.3, 0.1, d - 0.3, x, 0.9, z, '#6b4226', { collide: false, shadow: false });
      for (let k = 0; k < 4; k++) sphereDeco(0.8, x + rand(-w / 2 + 0.5, w / 2 - 0.5), 1.25, z + rand(-d / 2 + 0.5, d / 2 - 0.5), pick(['#ff70a6', '#ffd23f', '#c77dff', '#ffffff']));
    }

    // Juegos (noreste): torre con escalones, tobogán y hamacas
    const TX = 58, TZ = 58;
    box('tower', 5, 3, 5, TX, 0, TZ, '#ff9f1c');
    for (let i = 0; i < 6; i++) box('tStep', 2.4, 0.5 * (i + 1), 0.8, TX - 0.8, 0, TZ - 2.5 - 0.4 - (5 - i) * 0.8, i % 2 ? '#3a86ff' : '#ffd23f');
    for (const [a, b, w, d] of [[0, 2.35, 5, 0.3], [2.35, 0, 0.3, 5], [-2.35, 0.9, 0.3, 3.2]]) box('tRail', w, 1.0, d, TX + a, 3, TZ + b, '#ef233c');
    for (const [a, b] of [[-2.3, -2.3], [2.3, -2.3], [-2.3, 2.3], [2.3, 2.3]]) cyl('tPost', 0.35, 3.6, TX + a, 3, TZ + b, '#ef233c', { tess: 8, collide: false });
    const roofT = BABYLON.MeshBuilder.CreateCylinder('tRoof', { diameterTop: 0, diameterBottom: 7.6, height: 2.4, tessellation: 4 }, scene);
    roofT.position.set(TX, 7.8, TZ); roofT.rotation.y = Math.PI / 4; roofT.material = plastic('#3a86ff'); finishStatic(roofT);
    const slide = BABYLON.MeshBuilder.CreateBox('slide', { width: 7, height: 0.2, depth: 1.8 }, scene);
    slide.position.set(TX + 2.5 + 3.1, 1.5, TZ); slide.rotation.z = -0.44; slide.material = plastic('#9ef01a'); finishStatic(slide);
    // hamacas
    const SX = 36, SZ = 74;
    for (const s of [-1, 1]) { beam('swA', 0.3, new V3(SX + s * 5, 0, SZ - 1.5), new V3(SX + s * 5, 5, SZ), '#8338ec'); beam('swB', 0.3, new V3(SX + s * 5, 0, SZ + 1.5), new V3(SX + s * 5, 5, SZ), '#8338ec'); addCollider(SX + s * 5 - 0.2, 0, SZ - 1.6, SX + s * 5 + 0.2, 4.5, SZ + 1.6); }
    beam('swTop', 0.35, new V3(SX - 5, 5, SZ), new V3(SX + 5, 5, SZ), '#ff006e');
    for (const s of [-2, 2]) { beam('rope', 0.06, new V3(SX + s - 0.6, 5, SZ), new V3(SX + s - 0.6, 1.0, SZ), '#adb5bd'); beam('rope', 0.06, new V3(SX + s + 0.6, 5, SZ), new V3(SX + s + 0.6, 1.0, SZ), '#adb5bd'); box('seat', 1.5, 0.15, 0.6, SX + s, 0.85, SZ, '#ffd23f', { collide: false }); }
    // sube y baja
    box('seesawBase', 0.8, 0.8, 0.8, 74, 0, 36, '#495057');
    const ss = BABYLON.MeshBuilder.CreateBox('seesaw', { width: 0.8, height: 0.2, depth: 8 }, scene); ss.position.set(74, 0.9, 36); ss.rotation.x = 0.18; ss.material = plastic('#06d6a0'); finishStatic(ss);

    // Arenero (suroeste) con balde gigante y castillo de arena
    const AX = -58, AZ = -58, AH = 9;
    const sand = mat('#f2d398');
    for (const [a, b, w, d] of [[0, -AH, 2 * AH, 0.6], [0, AH, 2 * AH, 0.6], [-AH, 0, 0.6, 2 * AH], [AH, 0, 0.6, 2 * AH]]) box('sbEdge', w, 0.5, d, AX + a, 0, AZ + b, '#e76f51');
    box('sand', 2 * AH - 0.6, 0.3, 2 * AH - 0.6, AX, 0, AZ, sand, { shadow: false });
    cyl('bucket', 3.2, 3.6, AX + 4, 0.3, AZ + 3, '#ef233c', { tess: 20 });
    box('bHandle', 3.4, 0.2, 0.2, AX + 4, 4.2, AZ + 3, '#ffd23f', { collide: false });
    for (const [a, b, s, h] of [[-3, -3, 4, 2.2], [-3, -3, 2.4, 3.6], [-6, -5, 1.6, 2.6], [-0.5, -6, 1.6, 2.6], [-6, -0.5, 1.6, 2.6]]) box('castle', s, h, s, AX + a, 0.3, AZ + b, sand);
    box('shovel', 0.4, 0.3, 5, AX + 5, 0.3, AZ - 5, '#3a86ff', { collide: false });

    // Glorieta (noroeste)
    const GX = -58, GZ = 58;
    box('gFloor', 11, 0.5, 11, GX, 0, GZ, '#f1e3c8');
    for (const [a, b] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) box('gPost', 0.6, 4.5, 0.6, GX + a, 0.5, GZ + b, '#ffffff');
    for (const s of [-1, 1]) { wall(true, GZ + s * 5, GX - 5, GX + 5, 0.5, 1.5, 0.3, '#ffffff', [[GX, 3, 0, 9]]); wall(false, GX + s * 5, GZ - 5, GZ + 5, 0.5, 1.5, 0.3, '#ffffff', [[GZ, 3, 0, 9]]); }
    const gRoof = BABYLON.MeshBuilder.CreateCylinder('gRoof', { diameterTop: 0.5, diameterBottom: 16.5, height: 3.4, tessellation: 4 }, scene);
    gRoof.position.set(GX, 6.7, GZ); gRoof.rotation.y = Math.PI / 4; gRoof.material = plastic('#ef233c'); finishStatic(gRoof, false);
    box('gTable', 2.4, 1.1, 2.4, GX, 0.5, GZ, '#a47148');

    // Setos y juguetes gigantes (sureste)
    const hedge = mat('#3f8f3a');
    for (const [x, z, w, d] of [[38, -38, 10, 1.4], [42.3, -42, 1.4, 8], [67, -32, 1.4, 10], [58, -67, 12, 1.4], [77, -54, 1.4, 8], [35, -70, 1.4, 8]]) box('hedge', w, 2.4, d, x, 0, z, hedge);
    box('toyBlock', 3, 3, 3, 58, 0, -48, '#ff006e'); box('toyBlock', 2, 2, 2, 58, 3, -48, '#ffd23f');
    box('toyBlock', 2.5, 2.5, 2.5, 74, 0, -74, '#3a86ff');
    const ball = BABYLON.MeshBuilder.CreateSphere('pBall', { diameter: 4, segments: 16 }, scene);
    ball.position.set(48, 2, -77); const bm = new BABYLON.StandardMaterial('pBallM', scene); bm.diffuseTexture = stripeTexture(['#ff006e', '#ffffff', '#3a86ff', '#ffffff', '#ffd23f', '#ffffff'], 6); ball.material = bm; finishStatic(ball);
    addCollider(46.6, 0, -78.4, 49.4, 3.6, -75.6);
    // tachos de basura
    for (const [x, z] of [[8, 4], [-8, -4], [4, -8], [-4, 8]]) cyl('bin', 1.1, 1.3, x + Math.sign(x) * 8, 0, z + Math.sign(z) * 8, '#2fb344', { tess: 12 });

    // borde: un seto alto alrededor de toda la plaza
    for (const s of [-1, 1]) { box('border', 2 * S + 4, 3.2, 2, 0, 0, s * (S + 1), hedge); box('border', 2, 3.2, 2 * S + 4, s * (S + 1), 0, 0, hedge); }
    // ciudad alrededor (solo para mirar)
    const bCols = ['#ffd6a5', '#caffbf', '#9bf6ff', '#ffc6ff', '#fdffb6', '#bdb2ff', '#ffadad'];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, r = rand(150, 190), x = Math.cos(a) * r, z = Math.sin(a) * r;
      const w = rand(14, 24), h = rand(18, 46);
      box('bld', w, h, w, x, 0, z, bCols[i % bCols.length], { collide: false, shadow: false });
      for (let k = 0; k < 3; k++) box('win', w + 0.2, 1.4, w * 0.7, x, h * (0.25 + k * 0.22), z, mat('#7aa5d8'), { collide: false, shadow: false });
    }
    for (let i = 0; i < 20; i++) { const a = rand(0, Math.PI * 2), r = rand(108, 130); tree(Math.cos(a) * r, Math.sin(a) * r, rand(7, 10), '#4caf50', false); }
    // estanque con patitos de goma (noroeste, entre la glorieta y el centro)
    cyl('pond', 16, 0.5, -30, 0, 70, '#9c6644', { collide: false, tess: 32 });
    cyl('pondW', 15, 0.55, -30, 0, 70, mat('#4cc9f0', { emissive: '#1b6a9c', alpha: 0.9 }), { collide: false, shadow: false, tess: 32 });
    for (let i = 0; i < 8; i++) { const z0 = 62 + i * 2, ze = Math.abs(z0 + 1 - 70), hw = Math.sqrt(Math.max(0, 56 - ze * ze)); if (hw > 0.5) addCollider(-30 - hw, 0, z0, -30 + hw, 0.55, z0 + 2); }
    for (const [x, z] of [[-33, 68], [-27, 73], [-29, 66]]) { sphereDeco(1.2, x, 0.9, z, '#ffd23f', 0.8); sphereDeco(0.7, x + 0.5, 1.6, z, '#ffd23f'); }
    // cancha con arcos (sureste)
    box('court', 26, 0.04, 16, 22, 0, -84, '#e76f51', { collide: false, shadow: false });
    for (const s of [-1, 1]) { box('goalPost', 0.4, 2.6, 0.4, 22 + s * 12.6, 0, -87, '#ffffff'); box('goalPost', 0.4, 2.6, 0.4, 22 + s * 12.6, 0, -81, '#ffffff'); box('goalBar', 0.4, 0.4, 6.4, 22 + s * 12.6, 2.6, -84, '#ffffff', { collide: false }); }
    scatter(70, S - 4, (x, z) => Math.abs(x) < 6 || Math.abs(z) < 6 || Math.hypot(x, z) < 22);
  }
  // Rellena un mapa grande con cosas para cubrirse (árboles, arbustos, bloques, canteros, autitos)
  function scatter(n, S, avoid) {
    const probe = { pos: new V3(), r: 3.2, h: 3 };
    for (let i = 0, tries = 0; i < n && tries < n * 30; tries++) {
      const x = rand(-S, S), z = rand(-S, S);
      if (avoid(x, z)) continue;
      probe.pos.set(x, 0.05, z);
      if (collidesAny(probe)) continue;
      i++;
      const k = Math.random();
      if (k < 0.3) tree(x, z, rand(6, 8.5));
      else if (k < 0.5) { box('bushC', 2.6, 1.6, 2.6, x, 0, z, mat('#3f8f3a'), { shadow: false }); sphereDeco(3.4, x, 1.4, z, pick(['#4e9f3d', '#5cbf4f', '#3f8f3a']), 0.7); }
      else if (k < 0.7) { const s1 = rand(2, 3.2); box('sBlock', s1, s1, s1, x, 0, z, pick(['#ff006e', '#3a86ff', '#ffd23f', '#8338ec', '#06d6a0', '#fb5607'])); if (Math.random() < 0.5) box('sBlock', s1 * 0.6, s1 * 0.6, s1 * 0.6, x, s1, z, pick(['#ffffff', '#ffd23f', '#ef233c'])); }
      else if (k < 0.85) { const along = Math.random() < 0.5; box('planterS', along ? 6 : 1.8, 0.9, along ? 1.8 : 6, x, 0, z, '#bc6c25'); for (let q = 0; q < 3; q++) sphereDeco(0.8, x + (along ? rand(-2.5, 2.5) : rand(-0.5, 0.5)), 1.2, z + (along ? rand(-0.5, 0.5) : rand(-2.5, 2.5)), pick(['#ff70a6', '#ffd23f', '#c77dff', '#ffffff'])); }
      else toyCar(x, z, Math.random() < 0.5, pick(['#ef233c', '#3a86ff', '#ffbe0b', '#06d6a0', '#8338ec']));
    }
  }
  function toyCar(x, z, alongX, hex) {
    const L = 5, W = 2.4;
    box('carB', alongX ? L : W, 1.4, alongX ? W : L, x, 0.3, z, hex, { collide: false });
    box('carT', alongX ? 2.6 : W - 0.3, 1.0, alongX ? W - 0.3 : 2.6, x, 1.7, z, '#bde0fe', { collide: false });
    addCollider(x - (alongX ? L : W) / 2, 0, z - (alongX ? W : L) / 2, x + (alongX ? L : W) / 2, 2.7, z + (alongX ? W : L) / 2);
    for (const a of [-1.6, 1.6]) for (const b of [-1.25, 1.25]) cyl('wheelC', 1, 0.3, x + (alongX ? a : b), 0, z + (alongX ? b : a), '#212529', { collide: false, shadow: false, tess: 10 });
  }

  // --- CASA DE 2 PISOS, con patio y cerca ---
  function buildCasa() {
    const HX = 24, HZ = 16, F2 = 5, TOP = 10, T = 0.4, YX = 80, YZ = 64;
    MAPS.casa.bounds = [-YX, -YZ, YX, YZ, 1.0];
    MAPS.casa.fog = [120, 400];
    const ground = BABYLON.MeshBuilder.CreateGround('cGround', { width: 900, height: 900 }, scene);
    ground.material = grassMaterial('cGrass', 70); finishStatic(ground, false);
    addCollider(-YX - 4, -1, -YZ - 4, YX + 4, 0, YZ + 4);
    // pisos y paredes
    const floor1 = woodMaterial('floor1', '#d9a066', '#b5783e', 6);
    const floor2 = woodMaterial('floor2', '#e8c39e', '#c99a6b', 6);
    box('f1', 2 * HX, 0.04, 2 * HZ, 0, 0, 0, floor1, { collide: false, shadow: false });
    const ext = mat('#fff1d6'), in1 = mat('#bde0fe', { emissive: '#2c3e50' }), in2 = mat('#ffd6e0', { emissive: '#4a2f36' }), trim = mat('#e07a5f');
    const D = 3.2, Wn = 3, w1 = [1.3, 3.1], w2 = [F2 + 1.3, F2 + 3.1];
    const door = (c) => [c, D, 0, 3.4];
    const win = (c, f) => [c, Wn, ...(f === 1 ? w1 : w2)];
    // fachadas (de 0 a 10, con puertas abajo y ventanas en los dos pisos)
    wall(true, -HZ + T / 2, -HX, HX, 0, TOP, T, ext, [win(-20, 1), door(-14), win(-6, 1), door(4), win(12, 1), win(20, 1), win(-18, 2), win(-8, 2), win(4, 2), win(16, 2)], { shadow: false });
    wall(true, HZ - T / 2, -HX, HX, 0, TOP, T, ext, [win(-20, 1), win(-12, 1), door(-4), win(4, 1), win(14, 1), win(20, 1), win(-18, 2), win(-6, 2), win(6, 2), win(18, 2)], { shadow: false });
    wall(false, -HX + T / 2, -HZ + T, HZ - T, 0, TOP, T, ext, [door(-8), win(4, 1), win(-8, 2), win(8, 2)], { shadow: false });
    wall(false, HX - T / 2, -HZ + T, HZ - T, 0, TOP, T, ext, [door(8), win(-6, 1), win(-8, 2), win(8, 2)], { shadow: false });
    // detalles de afuera: postigos en las ventanas, una franja entre pisos y un zócalo de piedra
    const shutter = mat('#2a9d8f'), out = 0.3;
    const facade = (alongX, fixed, sign, holes) => holes.forEach(([c, w, y0, y1]) => {
      if (y0 <= 0) { // puerta: marco de color arriba
        if (alongX) box('lintel', w + 0.8, 0.4, 0.2, c, y1, fixed + sign * out, trim, { collide: false, shadow: false });
        else box('lintel', 0.2, 0.4, w + 0.8, fixed + sign * out, y1, c, trim, { collide: false, shadow: false });
        return;
      }
      for (const k of [-1, 1]) {
        if (alongX) box('shutter', 0.9, y1 - y0, 0.12, c + k * (w / 2 + 0.5), y0, fixed + sign * out, shutter, { collide: false, shadow: false });
        else box('shutter', 0.12, y1 - y0, 0.9, fixed + sign * out, y0, c + k * (w / 2 + 0.5), shutter, { collide: false, shadow: false });
      }
      if (alongX) box('sill', w + 0.4, 0.2, 0.4, c, y0 - 0.2, fixed + sign * out, '#ffffff', { collide: false, shadow: false });
      else box('sill', 0.4, 0.2, w + 0.4, fixed + sign * out, y0 - 0.2, c, '#ffffff', { collide: false, shadow: false });
    });
    facade(true, -HZ, -1, [win(-20, 1), door(-14), win(-6, 1), door(4), win(12, 1), win(20, 1), win(-18, 2), win(-8, 2), win(4, 2), win(16, 2)]);
    facade(true, HZ, 1, [win(-20, 1), win(-12, 1), door(-4), win(4, 1), win(14, 1), win(20, 1), win(-18, 2), win(-6, 2), win(6, 2), win(18, 2)]);
    facade(false, -HX, -1, [door(-8), win(4, 1), win(-8, 2), win(8, 2)]);
    facade(false, HX, 1, [door(8), win(-6, 1), win(-8, 2), win(8, 2)]);
    for (const sg of [-1, 1]) {
      box('band', 2 * HX + 0.6, 0.45, 0.3, 0, F2 - 0.45, sg * (HZ + 0.1), trim, { collide: false, shadow: false });
      box('band', 0.3, 0.45, 2 * HZ + 0.6, sg * (HX + 0.1), F2 - 0.45, 0, trim, { collide: false, shadow: false });
    }
    // escalón de entrada y techito sobre la puerta principal
    box('porch', 6, 0.3, 2.4, 4, 0, -HZ - 1.2, '#d6ccc2');
    box('porchRoof', 6.4, 0.3, 2.6, 4, 3.9, -HZ - 1.3, '#d1495b', { collide: false });
    // escaleras: A en la cocina (sube hacia +x), B en el comedor (sube hacia -x)
    const holeA = [10, -HZ + T, 20.1, -12.2], holeB = [-20.1, 12.2, -10, HZ - T];
    stairsX(10, 1, -14, 3.2, F2, mat('#f4a261'));
    stairsX(-10, -1, 14, 3.2, F2, mat('#2a9d8f'));
    // losa entre pisos (con los huecos de las escaleras) y techo
    slab(-HX + T, -HZ + T, HX - T, HZ - T, F2 - 0.5, F2, floor2, [holeA, holeB]);
    slab(-HX, -HZ, HX, HZ, TOP - 0.5, TOP, mat('#f8edeb'));
    // cielorrasos claritos (la cara de abajo de las losas queda oscura si no)
    const ceil = mat('#fffaf0', { emissive: '#8c857a' });
    slab(-HX + T, -HZ + T, HX - T, HZ - T, F2 - 0.53, F2 - 0.5, ceil, [holeA, holeB]);
    slab(-HX + T, -HZ + T, HX - T, HZ - T, TOP - 0.53, TOP - 0.5, ceil);
    // barandas alrededor de los huecos de arriba
    box('rail', 10.1, 1.0, 0.25, 15.05, F2, -12.1, trim); box('rail', 0.25, 1.0, 3.6, 9.9, F2, -14.2, trim);
    box('rail', 10.1, 1.0, 0.25, -15.05, F2, 12.1, trim); box('rail', 0.25, 1.0, 3.6, -9.9, F2, 14.2, trim);
    // paredes de adentro, piso 1: cocina, living, comedor, cuarto de juegos
    wall(true, 0, -HX + T, HX - T, 0, F2 - 0.5, T, in1, [door(-16), [0, 5, 0, 3.6], door(15)], { shadow: false });
    wall(false, -8, -HZ + T, 0, 0, F2 - 0.5, T, in1, [door(-8)], { shadow: false });
    wall(false, 6, 0, HZ - T, 0, F2 - 0.5, T, in1, [door(6)], { shadow: false });
    // piso 2: dormitorios y pasillo
    wall(true, 2, -HX + T, HX - T, F2, TOP - 0.5, T, in2, [door(-15), door(0), door(16)], { shadow: false });
    wall(false, -2, -HZ + T, 2, F2, TOP - 0.5, T, in2, [door(-8)], { shadow: false });
    wall(false, 2, 2, HZ - T, F2, TOP - 0.5, T, in2, [door(9)], { shadow: false });
    // techo a dos aguas (solo para mirar)
    const roof = BABYLON.MeshBuilder.CreateCylinder('roof', { diameter: 1, height: 2 * HX + 2, tessellation: 3 }, scene);
    roof.rotation.z = Math.PI / 2; roof.scaling.set(8, 1, 41); roof.position.set(0, TOP + 2, 0);
    roof.material = plastic('#d1495b'); finishStatic(roof, false);
    box('chimney', 2.5, 6, 2.5, 14, TOP, 6, '#9c6644', { collide: false });

    // --- Muebles, piso 1 ---
    // cocina (sureste): mesada, heladera, isla
    box('counter', 14, 1.4, 1.6, 4, 0, -HZ + T + 0.8 + 3.5, '#f8f9fa'); // isla
    box('fridge', 2.2, 4, 2, HX - T - 1.2, 0, -2, '#dee2e6');
    box('counter', 1.6, 1.4, 8, HX - T - 0.8, 0, -8.5, '#adb5bd');
    box('oven', 2, 1.4, 1.6, -2, 0, -1.2, '#495057');
    // living (suroeste): sillón, mesita, tele
    box('sofa', 7, 1.0, 2.2, -16, 0, -6, '#8338ec'); box('sofaBack', 7, 1.0, 0.6, -16, 1.0, -5.2, '#6a2fc0');
    box('coffee', 3, 0.6, 1.6, -16, 0, -10, '#a47148');
    box('tvStand', 6, 1.2, 1.2, -16, 0, -HZ + T + 0.6, '#343a40'); box('tv', 5, 2.6, 0.3, -16, 1.2, -HZ + T + 0.4, '#212529', { collide: false });
    box('rug', 10, 0.03, 7, -16, 0.04, -8.5, '#ffafcc', { collide: false, shadow: false });
    // comedor (noroeste): mesa larga con sillas (debajo te podés agachar)
    box('tableTop', 8, 0.25, 3.4, -10, 1.25, 6, '#a47148');
    for (const [a, b] of [[-3.7, -1.5], [3.7, -1.5], [-3.7, 1.5], [3.7, 1.5]]) box('tLeg', 0.3, 1.25, 0.3, -10 + a, 0, 6 + b, '#7f5539');
    for (const a of [-2.5, 0, 2.5]) for (const s of [-1, 1]) box('chair', 1.2, 0.9, 1.2, -10 + a, 0, 6 + s * 2.6, '#ffbe0b');
    box('shelf', 1.2, 3.5, 5, -HX + T + 0.6, 0, 3.5, '#9c6644');
    // cuarto de juegos (noreste): bloques gigantes y una pelota
    box('pBlock', 3, 3, 3, 15, 0, 9, '#ef233c'); box('pBlock', 2, 2, 2, 15, 3, 9, '#ffd23f');
    box('pBlock', 2.5, 2.5, 2.5, 19.5, 0, 4, '#3a86ff'); box('pBlock', 2.2, 1.4, 4, 11, 0, 3.5, '#2fb344');
    box('toyChest', 4, 1.6, 2, 19, 0, HZ - T - 1.2, '#e76f51');
    box('rug2', 9, 0.03, 8, 15, 0.04, 8, '#a2d2ff', { collide: false, shadow: false });
    // --- Muebles, piso 2 ---
    box('rug3', 44, 0.03, 0.01, 0, F2 + 0.02, 0, '#ffffff', { collide: false, shadow: false });
    box('bed', 4.4, 1.0, 6.5, -19, F2, -11, '#ff70a6'); box('pillow', 3.6, 0.4, 1.2, -19, F2 + 1.0, -13.4, '#ffffff', { collide: false });
    box('bed', 4.4, 1.0, 6.5, -7, F2, -11, '#06d6a0'); box('pillow', 3.6, 0.4, 1.2, -7, F2 + 1.0, -13.4, '#ffffff', { collide: false });
    box('wardrobe', 4.5, 3.6, 1.4, -13, F2, -1, '#9c6644');
    box('bedBig', 7, 1.1, 7, 10, F2, -6, '#4361ee'); box('pillow', 6, 0.4, 1.2, 10, F2 + 1.1, -9, '#ffffff', { collide: false });
    box('desk', 4, 1.3, 1.8, 20, F2, -4, '#a47148');
    box('dresser', 1.4, 2.2, 4, 2.9, F2, 6, '#c08552');
    box('bunk', 3.6, 1.0, 6, -21, F2, 7, '#ffbe0b'); box('bunkTop', 3.6, 0.4, 6, -21, F2 + 2.6, 7, '#ffbe0b'); box('bunkPost', 0.3, 2.6, 0.3, -19.4, F2 + 1.0, 4.2, '#bc6c25');
    box('toys2', 2.4, 2.4, 2.4, -6, F2, 9, '#9ef01a'); box('toys2', 3, 1.2, 1.8, -12, F2, 4.5, '#ff9f1c');
    box('bath', 5, 1.2, 2.6, 12, F2, 13.6, '#ffffff'); box('sink', 1.6, 1.6, 1.4, 20, F2, 13.9, '#e9ecef');
    box('boxes', 3, 2.2, 3, 19, F2, 6, '#ddb892');

    // --- Patio: cerca, árboles, galpón, pileta inflable y juguetes ---
    const fence = mat('#ffffff');
    for (const s of [-1, 1]) {
      box('fence', 2 * YX, 2.6, 0.3, 0, 0, s * YZ, fence); box('fence', 0.3, 2.6, 2 * YZ, s * YX, 0, 0, fence);
      for (let x = -YX; x <= YX; x += 4) box('picket', 0.5, 3.0, 0.5, x, 0, s * YZ, fence, { collide: false });
      for (let z = -YZ; z <= YZ; z += 4) box('picket', 0.5, 3.0, 0.5, s * YX, 0, z, fence, { collide: false });
    }
    for (const [x, z] of [[-32, -24], [32, 24], [-32, 22], [30, -24], [0, 25], [-8, -25]]) tree(x, z, rand(6, 8));
    box('shed', 6, 4, 5, 31, 0, -2, '#81b29a'); const shedRoof = BABYLON.MeshBuilder.CreateBox('shedRoof', { width: 7, height: 0.4, depth: 6 }, scene); shedRoof.position.set(31, 4.3, -2); shedRoof.rotation.z = 0.15; shedRoof.material = plastic('#3d405b'); finishStatic(shedRoof);
    cyl('pool', 8, 0.8, -31, 0, -6, '#4cc9f0', { tess: 32 }); cyl('poolW', 7, 0.82, -31, 0, -6, mat('#90e0ef', { emissive: '#2a9dc0' }), { collide: false, shadow: false, tess: 32 });
    box('car', 4, 1.6, 2.2, 10, 0, 22, '#ef233c'); box('carTop', 2.2, 1, 2, 9.6, 1.6, 22, '#ff8a95');
    for (const a of [-1.3, 1.3]) for (const b of [-1.1, 1.1]) cyl('wheel', 1, 0.3, 10 + a, 0.2, 22 + b, '#212529', { collide: false, tess: 12 });
    box('yBlock', 2.5, 2.5, 2.5, -20, 0, 23, '#ffbe0b'); box('yBlock', 2.5, 2.5, 2.5, -2, 0, -23, '#8338ec'); box('yBlock', 3, 1.5, 3, 20, 0, -23, '#06d6a0');
    box('hedgeY', 8, 2.2, 1.4, -26, 0, 18, '#3f8f3a'); box('hedgeY', 1.4, 2.2, 8, 34, 0, 14, '#3f8f3a');
    box('kennel', 3, 2.6, 3, -30, 0, 10, '#bc6c25');
    // patio grande: garaje, invernadero, pileta de verdad, casita del árbol y huerta
    wall(true, -50, 46, 62, 0, 4, 0.4, mat('#adb5bd'), [[54, 6, 0, 3.4]]); wall(true, -38, 46, 62, 0, 4, 0.4, mat('#adb5bd'));
    wall(false, 46, -50, -38, 0, 4, 0.4, mat('#adb5bd')); wall(false, 62, -50, -38, 0, 4, 0.4, mat('#adb5bd'), [[-44, 3, 1.3, 3]]);
    slab(46, -50, 62, -38, 4, 4.4, mat('#6c757d')); toyCar(51, -44, false, '#3a86ff');
    const glass = mat('#caf0f8', { alpha: 0.45, emissive: '#5a8fa0' });
    wall(true, 40, -60, -44, 0, 3.6, 0.3, glass, [[-52, 3, 0, 3]]); wall(true, 52, -60, -44, 0, 3.6, 0.3, glass);
    wall(false, -60, 40, 52, 0, 3.6, 0.3, glass); wall(false, -44, 40, 52, 0, 3.6, 0.3, glass);
    for (const z of [43, 46.5, 49.5]) box('plantBed', 12, 0.8, 1.6, -52, 0, z, '#9c6644');
    for (let i = 0; i < 10; i++) sphereDeco(1, rand(-57, -47), 1.2, pick([43, 46.5, 49.5]), pick(['#2fb344', '#ef233c', '#ffbe0b']));
    box('poolEdge', 22, 0.8, 1, 0, 0, -45, '#e9ecef'); box('poolEdge', 22, 0.8, 1, 0, 0, -57, '#e9ecef');
    box('poolEdge', 1, 0.8, 13, -11, 0, -51, '#e9ecef'); box('poolEdge', 1, 0.8, 13, 11, 0, -51, '#e9ecef');
    box('poolWater', 21, 0.05, 11, 0, 0.3, -51, mat('#48cae4', { emissive: '#1f7a9c', alpha: 0.9 }), { collide: false, shadow: false });
    box('diving', 1.2, 1.4, 3.5, 0, 0, -59, '#ffffff');
    // casita del árbol: tronco grueso, plataforma con escalones
    cyl('bigTrunk', 3, 8, 58, 0, 40, mat('#8d5a34'));
    box('thFloor', 8, 0.5, 8, 58, 3.5, 40, '#c08552');
    for (let i = 0; i < 7; i++) box('thStep', 2, 0.5 * (i + 1), 1, 58 - 6 + 0.5, 0, 40 - 4 - 0.5 - (6 - i), '#ddb892');
    box('thWall', 8, 1.2, 0.3, 58, 4, 43.9, '#ffbe0b'); box('thWall', 0.3, 1.2, 8, 61.9, 4, 40, '#ffbe0b');
    for (let k = 0; k < 4; k++) sphereDeco(rand(8, 10), 58 + rand(-3, 3), 11 + rand(-1, 2), 40 + rand(-3, 3), pick(['#3f9b3a', '#4caf50']));
    scatter(55, Math.min(YX, YZ) - 3, (x, z) => (Math.abs(x) < HX + 4 && Math.abs(z) < HZ + 5) || Math.abs(x) > YX - 3 || Math.abs(z) > YZ - 3);
    scatter(25, YX - 3, (x, z) => Math.abs(z) < YZ - 2 || Math.abs(x) > YX - 3 || Math.abs(z) > YZ - 3 || Math.abs(x) < HX + 4);
    // vecindario a lo lejos
    for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2, r = rand(120, 150); tree(Math.cos(a) * r, Math.sin(a) * r, rand(8, 12), '#4caf50', false); }
  }

  // --- BARRIO: casas a los costados y una plaza en el medio ---
  function fountain(x, z, R) {
    cyl('basin', 2 * R, 0.9, x, 0, z, '#d6ccc2', { collide: false, tess: 40 });
    cyl('water', 2 * R - 1.4, 0.95, x, 0, z, mat('#5ec8ff', { emissive: '#1b6a9c', alpha: 0.85 }), { collide: false, shadow: false, tess: 40 });
    for (let i = 0; i < 2 * R; i++) { const z0 = -R + i, z1 = z0 + 1, ze = Math.max(Math.abs(z0), Math.abs(z1)), hw = Math.sqrt(Math.max(0, R * R - ze * ze)); if (hw > 0.3) addCollider(x - hw, 0, z + z0, x + hw, 0.9, z + z1); }
    cyl('fCol', 2, 3.2, x, 0.9, z, '#c9bba9', { tess: 16 });
    cyl('fBowl', 4.6, 0.6, x, 4, z, '#d6ccc2', { tess: 24 });
    sphereDeco(1.4, x, 5.4, z, mat('#8fd8ff', { emissive: '#4aa8e0', alpha: 0.7 }));
  }
  // Casa de un piso que se puede recorrer: puerta del lado "face", ventanas, una pared adentro y muebles
  function house(cx, cz, w, d, face, hex, roofHex) {
    const T = 0.4, H1 = 4.5, x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const wallM = mat(hex), inM = mat('#fdf0d5', { emissive: '#4a4030' });
    const D = 3.2, win = (c) => [c, 2.6, 1.3, 3.0], door = (c) => [c, D, 0, 3.4];
    const sides = {
      s: [true, z0 + T / 2, x0, x1], n: [true, z1 - T / 2, x0, x1],
      w: [false, x0 + T / 2, z0 + T, z1 - T], e: [false, x1 - T / 2, z0 + T, z1 - T]
    };
    const back = { n: 's', s: 'n', e: 'w', w: 'e' }[face];
    for (const k in sides) {
      const [ax, fixed, a0, a1] = sides[k], L = a1 - a0, mid = (a0 + a1) / 2;
      const holes = k === face ? [door(mid), win(a0 + L * 0.2), win(a1 - L * 0.2)] : k === back ? [door(a0 + L * 0.3), win(a1 - L * 0.25)] : [win(mid)];
      wall(ax, fixed, a0, a1, 0, H1, T, wallM, holes, { shadow: false });
    }
    // pared de adentro con puerta (divide en dos cuartos)
    if (w >= d) wall(false, cx + w * 0.1, z0 + T, z1 - T, 0, H1, 0.3, inM, [door(cz)], { shadow: false });
    else wall(true, cz + d * 0.1, x0 + T, x1 - T, 0, H1, 0.3, inM, [door(cx)], { shadow: false });
    box('hFloor', w - 0.2, 0.04, d - 0.2, cx, 0, cz, mat('#e0b083'), { collide: false, shadow: false });
    slab(x0, z0, x1, z1, H1, H1 + 0.5, mat('#f8edeb'));
    slab(x0 + T, z0 + T, x1 - T, z1 - T, H1 - 0.03, H1, mat('#fffaf0', { emissive: '#8c857a' }));
    const roof = BABYLON.MeshBuilder.CreateCylinder('hRoof', { diameter: 1, height: w + 1.2, tessellation: 3 }, scene);
    roof.rotation.z = Math.PI / 2; roof.scaling.set(5, 1, (d + 1.6) / 0.866); roof.position.set(cx, H1 + 0.5 + 1.25, cz);
    roof.material = plastic(roofHex); finishStatic(roof, false);
    // muebles
    const fx = (u) => cx + u * (w / 2 - 2.2), fz = (v) => cz + v * (d / 2 - 2.2);
    box('sofa', 4, 1.0, 1.6, fx(-0.55), 0, fz(-0.6), pick(['#8338ec', '#ef233c', '#3a86ff']));
    box('bedH', 3, 0.9, 4.4, fx(0.6), 0, fz(0.5), pick(['#ff70a6', '#06d6a0', '#ffbe0b']));
    box('tableH', 2.4, 1.1, 1.6, fx(-0.5), 0, fz(0.55), '#a47148');
    box('closet', 1.2, 3.2, 3, fx(0.85), 0, fz(-0.55), '#9c6644');
  }
  function buildBarrio() {
    const S = 110;
    MAPS.barrio.bounds = [-S, -S, S, S, 1.25];
    const ground = BABYLON.MeshBuilder.CreateGround('bGround', { width: 900, height: 900 }, scene);
    ground.material = grassMaterial('bGrass', 70); finishStatic(ground, false);
    addCollider(-S - 6, -1, -S - 6, S + 6, 0, S + 6);
    const asphalt = mat('#5c5f66'), walk = mat('#d9d4cc'), stripe = mat('#ffd23f', { emissive: '#7a6200' });
    // calles: un anillo alrededor de la plaza y otro más afuera, y calles que los cruzan
    const road = (x0, z0, x1, z1) => box('road', x1 - x0, 0.03, z1 - z0, (x0 + x1) / 2, 0, (z0 + z1) / 2, asphalt, { collide: false, shadow: false });
    for (const sg of [-1, 1]) {
      road(-46, sg > 0 ? 32 : -46, 46, sg > 0 ? 46 : -32); road(sg > 0 ? 32 : -46, -46, sg > 0 ? 46 : -32, 46);
      road(-84, sg > 0 ? 72 : -84, 84, sg > 0 ? 84 : -72); road(sg > 0 ? 72 : -84, -84, sg > 0 ? 84 : -72, 84);
      road(-6, sg > 0 ? 46 : -72, 6, sg > 0 ? 72 : -46); road(sg > 0 ? 46 : -72, -6, sg > 0 ? 72 : -46, 6);
    }
    for (let i = -40; i <= 40; i += 8) for (const sg of [-1, 1]) { box('line', 4, 0.04, 0.4, i, 0.01, sg * 39, stripe, { collide: false, shadow: false }); box('line', 0.4, 0.04, 4, sg * 39, 0.01, i, stripe, { collide: false, shadow: false }); }
    for (let i = -76; i <= 76; i += 8) for (const sg of [-1, 1]) { box('line', 4, 0.04, 0.4, i, 0.01, sg * 78, stripe, { collide: false, shadow: false }); box('line', 0.4, 0.04, 4, sg * 78, 0.01, i, stripe, { collide: false, shadow: false }); }
    // plaza del medio
    box('plazaWalk', 64, 0.05, 64, 0, 0, 0, walk, { collide: false, shadow: false });
    box('plazaGrass', 58, 0.06, 58, 0, 0, 0, mat('#7ccd55'), { collide: false, shadow: false });
    box('pathA', 5, 0.07, 58, 0, 0, 0, walk, { collide: false, shadow: false }); box('pathB', 58, 0.07, 5, 0, 0, 0, walk, { collide: false, shadow: false });
    fountain(0, 0, 6);
    for (const [x, z] of [[14, 14], [-14, 14], [14, -14], [-14, -14], [24, 8], [-24, -8], [8, -24], [-8, 24]]) tree(x, z, rand(6.5, 8));
    for (const sg of [-1, 1]) for (const dd of [12, 22]) { box('benchB', 1.2, 0.6, 4, sg * 4.4, 0, dd * sg, '#b5651d'); box('benchB', 4, 0.6, 1.2, dd * sg, 0, -sg * 4.4, '#b5651d'); }
    box('kiosk', 5, 3, 4, 20, 0, 22, '#ff70a6'); box('kioskRoof', 6.4, 0.4, 5.4, 20, 3, 22, '#ffd23f', { collide: false });
    box('statueBase', 3, 1.4, 3, -20, 0, -21, '#adb5bd'); cyl('statue', 1.4, 3.6, -20, 1.4, -21, '#3a86ff');
    for (const [x, z] of [[30, 30], [-30, 30], [30, -30], [-30, -30], [30, 0], [-30, 0], [0, 30], [0, -30]]) { cyl('lampB', 0.35, 6, x, 0, z, '#495057', { tess: 8 }); sphereDeco(1.1, x, 6.3, z, mat('#fff3b0', { emissive: '#ffd23f' })); }
    // casas: una fila mirando a la plaza y otra fila más afuera
    const wallCols = ['#ffd6a5', '#caffbf', '#9bf6ff', '#ffc6ff', '#fdffb6', '#bdb2ff', '#ffadad', '#f1faee'];
    const roofCols = ['#d1495b', '#3d405b', '#2a9d8f', '#e76f51', '#8338ec', '#264653'];
    let hi = 0;
    const H = (x, z, w, d, f) => house(x, z, w, d, f, wallCols[hi % wallCols.length], roofCols[hi++ % roofCols.length]);
    for (const x of [-38, -14, 14, 38]) { if (Math.abs(x) < 10) continue; H(x, 58, 16, 13, 's'); H(x, -58, 16, 13, 'n'); }
    for (const z of [-38, -14, 14, 38]) { H(58, z, 13, 16, 'w'); H(-58, z, 13, 16, 'e'); }
    for (const x of [-62, -32, 0, 32, 62]) { H(x, 95, 18, 14, 's'); H(x, -95, 18, 14, 'n'); }
    for (const z of [-62, -32, 0, 32, 62]) { H(95, z, 14, 18, 'w'); H(-95, z, 14, 18, 'e'); }
    // autos estacionados, buzones y arbolitos en las veredas
    const carCols = ['#ef233c', '#3a86ff', '#ffbe0b', '#06d6a0', '#8338ec', '#ffffff', '#212529'];
    for (const sg of [-1, 1]) for (const t of [-26, 6, 22]) {
      toyCar(t, sg * 35, true, pick(carCols)); toyCar(sg * 35, t + 3, false, pick(carCols));
      toyCar(t * 2.2, sg * 81.5, true, pick(carCols)); toyCar(sg * 81.5, t * 2.2 + 4, false, pick(carCols));
    }
    for (const sg of [-1, 1]) for (const t of [-70, -50, -26, 26, 50, 70]) { tree(t, sg * 68, rand(6, 7.5)); tree(sg * 68, t + 4, rand(6, 7.5)); }
    for (const sg of [-1, 1]) for (const t of [-45, -20, 20, 45]) { cyl('mailbox', 0.5, 1.6, t + 4, 0, sg * 49.5, '#ef233c', { tess: 8 }); cyl('hydrant', 0.8, 1.1, sg * 49.5, 0, t - 4, '#ffbe0b', { tess: 10 }); }
    // esquinas: canchita, juegos y estacionamiento
    box('court', 18, 0.04, 14, 92, 0, 92, '#e76f51', { collide: false, shadow: false });
    for (const s1 of [-1, 1]) { box('hoop', 0.4, 4, 0.4, 92 + s1 * 8, 0, 92, '#ffffff'); box('board', 0.2, 1.4, 2.2, 92 + s1 * 7.7, 3.4, 92, '#ffffff', { collide: false }); }
    box('slideTower', 4, 2.5, 4, -92, 0, 92, '#ff9f1c'); for (let i = 0; i < 5; i++) box('stStep', 2, 0.5 * (i + 1), 0.8, -92, 0, 92 - 2 - 0.4 - (4 - i) * 0.8, '#3a86ff');
    for (let i = 0; i < 4; i++) toyCar(-100 + i * 6, -92, false, pick(carCols));
    for (let i = 0; i < 3; i++) toyCar(86 + i * 6, -96, false, pick(carCols));
    // borde: un paredón de ladrillos
    for (const sg of [-1, 1]) { box('borderB', 2 * S + 4, 3.4, 2, 0, 0, sg * (S + 1), '#c1666b'); box('borderB', 2, 3.4, 2 * S + 4, sg * (S + 1), 0, 0, '#c1666b'); }
    scatter(40, S - 4, (x, z) => Math.abs(x) < 33 && Math.abs(z) < 33 || (Math.max(Math.abs(x), Math.abs(z)) > 30 && Math.max(Math.abs(x), Math.abs(z)) < 48) || (Math.max(Math.abs(x), Math.abs(z)) > 70 && Math.max(Math.abs(x), Math.abs(z)) < 86) || Math.abs(x) < 8 || Math.abs(z) < 8);
    const bCols = ['#ffd6a5', '#caffbf', '#9bf6ff', '#ffc6ff', '#fdffb6', '#bdb2ff', '#ffadad'];
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, r = rand(150, 190), x = Math.cos(a) * r, z = Math.sin(a) * r, w = rand(14, 24), h = rand(14, 40);
      box('bld', w, h, w, x, 0, z, bCols[i % bCols.length], { collide: false, shadow: false });
    }
  }

  // --- CUBOS (PvP online): zona plana con cubos de juguete por todos lados ---
  // Se arma siempre igual (números al azar con semilla fija), así los 3 jugadores ven el mismo mapa.
  const CUBOS_S = 38;
  function buildCubos() {
    const S = CUBOS_S;
    MAPS.cubos.bounds = [-S, -S, S, S, 1.25];
    let seed = 20261128;
    const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const rr = (a, b) => a + rnd() * (b - a);
    // pasto afuera y una alfombra de juegos a cuadros adentro
    const ground = BABYLON.MeshBuilder.CreateGround('cGround', { width: 700, height: 700 }, scene);
    ground.material = grassMaterial('cGrass', 50); finishStatic(ground, false);
    addCollider(-S - 6, -1, -S - 6, S + 6, 0, S + 6);
    const matTex = new BABYLON.StandardMaterial('cMat', scene);
    matTex.diffuseTexture = textTexture(256, 256, (c, w, h) => {
      const cols = ['#fff3c4', '#d7f0ff', '#ffe0ec', '#dcf7d4'];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = cols[(i + j * 2) % 4]; c.fillRect(i * 64, j * 64, 64, 64); }
      c.strokeStyle = 'rgba(0,0,0,.08)'; c.lineWidth = 3;
      for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, h); c.stroke(); c.beginPath(); c.moveTo(0, i * 64); c.lineTo(w, i * 64); c.stroke(); }
    });
    matTex.diffuseTexture.uScale = matTex.diffuseTexture.vScale = S / 8; matTex.specularColor = new C3(0.05, 0.05, 0.05);
    box('cFloor', 2 * S, 0.06, 2 * S, 0, -0.04, 0, matTex, { collide: false, shadow: false });
    // borde: paredes bajas de bloques para no salirse
    const rim = ['#3a86ff', '#ef233c', '#ffbe0b', '#2fb344'];
    for (let k = 0; k < 4; k++) {
      const along = k < 2, sgn = k % 2 ? 1 : -1;
      for (let i = 0; i < 8; i++) {
        const a = -S + (i + 0.5) * (2 * S / 8), len = 2 * S / 8;
        if (along) box('cRim', len, 3, 1.2, a, 0, sgn * (S + 0.6), rim[(i + k) % 4], { shadow: false });
        else box('cRim', 1.2, 3, len, sgn * (S + 0.6), 0, a, rim[(i + k + 1) % 4], { shadow: false });
      }
    }
    addCollider(-S - 2, 0, -S - 2, S + 2, 30, -S); addCollider(-S - 2, 0, S, S + 2, 30, S + 2);
    addCollider(-S - 2, 0, -S - 2, -S, 30, S + 2); addCollider(S, 0, -S - 2, S + 2, 30, S + 2);
    // cubos: en una grilla de celdas, cada una con algo distinto (o vacía para correr)
    const COLS = ['#3a86ff', '#ef233c', '#ffbe0b', '#2fb344', '#8338ec', '#ff70a6', '#fb5607', '#06d6a0'];
    const col = () => COLS[(rnd() * COLS.length) | 0];
    const cube = (s, x, y, z) => box('cube', s, s, s, x, y, z, col());
    const CELL = 7.5, N = Math.floor((2 * S - 4) / CELL);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const cx = -S + 2 + (i + 0.5) * CELL + rr(-1.2, 1.2), cz = -S + 2 + (j + 0.5) * CELL + rr(-1.2, 1.2);
      const r = rnd();
      if (r < 0.22 || Math.hypot(cx, cz) < 6) continue; // espacio libre (y lugar para la torre del medio)
      if (r < 0.45) cube(rr(1.6, 2.6), cx, 0, cz); // cubo para cubrirse
      else if (r < 0.62) { cube(2.4, cx, 0, cz); cube(1.2, cx + 1.8, 0, cz + rr(-0.6, 0.6)); } // cubo con escalón para subirse
      else if (r < 0.75) { cube(2.4, cx, 0, cz); cube(1.6, cx + rr(-0.3, 0.3), 2.4, cz + rr(-0.3, 0.3)); } // dos apilados
      else if (r < 0.86) { cube(1.2, cx - 0.7, 0, cz); cube(1.2, cx + 0.7, 0, cz + rr(-0.4, 0.4)); } // cubitos bajos (se saltan)
      else { const alongX = rnd() < 0.5; for (let k = -1; k <= 1; k++) cube(1.8, cx + (alongX ? k * 1.8 : 0), 0, cz + (alongX ? 0 : k * 1.8)); } // pared de 3 cubos
    }
    // torre en el medio
    cube(3.2, 0, 0, 0); cube(2.2, 0, 3.2, 0); cube(1.2, 2.2, 0, 0); cube(1.2, -2.2, 0, 0);
    MAPS.cubos.fog = [90, 260];
  }

  // ------------------------------------------------------------------
  // Soldaditos (modelo hecho de piezas, un solo color como los de verdad)
  // ------------------------------------------------------------------
  // Soldadito moldeado: base, botas, piernas dando un paso, cinturón con cartucheras, mochila con manta enrollada,
  // cantimplora, cara con nariz, casco con ala y brazos sosteniendo el arma. El arma va aparte, con sus propios colores.
  // Con un traje (skin) cada parte toma el color del traje y se le suman sus adornos (gorro, barba, bufanda...).
  // La base donde está parado siempre es del color de tu equipo, así se sabe de qué lado está.
  function makeSoldierMesh(name, hex, skinId) {
    const skin = SKINS[skinId] || null;
    const parts = [];
    const MB = BABYLON.MeshBuilder;
    let role = 'body';
    const add = (m, x, y, z, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.paRole = role; parts.push(m); return m; };
    const B = (w, h, d) => MB.CreateBox('p', { width: w, height: h, depth: d }, scene);
    const C = (dt, db, h, t = 14) => MB.CreateCylinder('p', { diameterTop: dt, diameterBottom: db, height: h, tessellation: t }, scene);
    const S = (d, seg = 10) => MB.CreateSphere('p', { diameter: d, segments: seg }, scene);
    const T = (d, th, t = 18) => MB.CreateTorus('p', { diameter: d, thickness: th, tessellation: t }, scene);
    const limb = (a, b, r) => { // cápsula de a hasta b (brazos y piernas redonditos)
      const dir = b.subtract(a), len = dir.length(); dir.normalize();
      const m = MB.CreateCapsule('p', { radius: r, height: len + r * 2, tessellation: 10, subdivisions: 1, capSubdivisions: 4 }, scene);
      m.position = a.add(b).scale(0.5);
      const axis = V3.Cross(V3.Up(), dir), ang = Math.acos(clamp(V3.Dot(V3.Up(), dir), -1, 1));
      if (axis.length() > 1e-6) m.rotationQuaternion = BABYLON.Quaternion.RotationAxis(axis.normalize(), ang);
      m.paRole = role; parts.push(m); return m;
    };
    // base con borde
    role = 'base';
    add(C(0.92, 0.96, 0.06, 28), 0, 0.03, 0); add(C(0.84, 0.9, 0.03, 28), 0, 0.075, 0);
    // botas (pie izquierdo adelante)
    role = 'boots';
    add(B(0.19, 0.13, 0.32), -0.13, 0.15, 0.1); add(B(0.19, 0.13, 0.32), 0.13, 0.15, -0.06);
    // piernas
    role = 'legs';
    limb(new V3(-0.13, 0.22, 0.05), new V3(-0.12, 0.88, -0.01), 0.1);
    limb(new V3(0.13, 0.22, -0.07), new V3(0.12, 0.88, 0.0), 0.1);
    // cadera, torso que se ensancha hacia el pecho y cinturón
    role = 'body';
    add(C(0.46, 0.44, 0.2, 12), 0, 0.92, 0).scaling.z = 0.72;
    add(C(0.58, 0.46, 0.5, 12), 0, 1.25, 0).scaling.z = 0.66;
    role = 'belt';
    add(C(0.5, 0.5, 0.07, 16), 0, 1.0, 0).scaling.z = 0.74;
    add(B(0.1, 0.1, 0.06), -0.13, 1.0, 0.18); add(B(0.1, 0.1, 0.06), 0.13, 1.0, 0.18); // cartucheras
    role = 'body';
    add(B(0.13, 0.12, 0.07), -0.12, 1.3, 0.18); add(B(0.13, 0.12, 0.07), 0.12, 1.3, 0.18); // bolsillos del pecho
    // mochila, manta enrollada y cantimplora
    role = 'pack';
    add(B(0.36, 0.4, 0.16), 0, 1.22, -0.24); add(B(0.3, 0.12, 0.06), 0, 1.12, -0.33);
    add(C(0.13, 0.13, 0.44, 12), 0, 1.47, -0.22, 0, 0, Math.PI / 2);
    add(C(0.13, 0.13, 0.17, 12), 0.27, 0.97, -0.06);
    // cuello, cabeza, nariz y orejas
    role = 'face';
    add(C(0.16, 0.18, 0.12, 12), 0, 1.53, 0);
    add(S(0.3, 12), 0, 1.66, 0.01).scaling.y = 1.1;
    if (!(skin && skin.noNose)) add(S(0.06, 6), 0, 1.64, 0.15);
    add(S(0.06, 6), -0.15, 1.66, 0); add(S(0.06, 6), 0.15, 1.66, 0);
    // casco (media esfera) con ala y correa (los trajes con gorro no lo llevan)
    if (!(skin && skin.noHelmet)) {
      role = 'helmet';
      const helm = add(MB.CreateSphere('p', { diameter: 0.42, segments: 12, slice: 0.5 }, scene), 0, 1.71, 0); helm.scaling.y = 0.82;
      add(C(0.5, 0.5, 0.025, 24), 0, 1.71, 0.01);
      add(B(0.28, 0.025, 0.025), 0, 1.55, 0.06, 0.4);
    }
    // brazos sosteniendo el arma
    role = 'arms';
    limb(new V3(0.31, 1.42, 0.0), new V3(0.24, 1.2, 0.14), 0.075);
    limb(new V3(0.24, 1.2, 0.14), new V3(0.12, 1.3, 0.32), 0.07);
    limb(new V3(-0.31, 1.42, 0.0), new V3(-0.2, 1.28, 0.28), 0.075);
    limb(new V3(-0.2, 1.28, 0.28), new V3(0.06, 1.33, 0.55), 0.07);
    role = 'hands';
    add(S(0.11, 8), 0.12, 1.29, 0.33); add(S(0.11, 8), 0.06, 1.33, 0.56); // manos
    role = 'arms';
    add(S(0.17, 8), 0.31, 1.44, 0).scaling.y = 0.7; add(S(0.17, 8), -0.31, 1.44, 0).scaling.y = 0.7; // hombros
    let m;
    if (!skin) { // soldadito clásico: todo de un color, una sola pieza
      m = BABYLON.Mesh.MergeMeshes(parts, true, true);
      m.material = plastic(hex);
    } else {
      // adornos del traje: cada uno con su color
      skin.extras({ add: (col, mesh, x, y, z, rx, ry, rz) => { role = '#' + col; return add(mesh, x, y, z, rx, ry, rz); }, B, C, S, T, limb: (col, a, b, r) => { role = '#' + col; return limb(a, b, r); } });
      // juntamos las piezas del mismo color y después todo en una pieza con varios colores
      const groups = new Map();
      for (const p of parts) {
        const r = p.paRole, col = r === 'base' ? hex : '#' + (r[0] === '#' ? r.slice(1) : skin.colors[r] || skin.colors.body);
        if (!groups.has(col)) groups.set(col, []);
        groups.get(col).push(p);
      }
      const cols = [...groups.keys()];
      const merged = cols.map((col) => { const g = BABYLON.Mesh.MergeMeshes(groups.get(col), true, true); g.material = plastic(col); return g; });
      m = BABYLON.Mesh.MergeMeshes(merged, true, true, undefined, false, true);
      const key = skin.id + '|' + cols.join(',');
      if (!skinMats[key]) { const mm = new BABYLON.MultiMaterial('skin_' + skin.id, scene); mm.subMaterials = cols.map((c) => plastic(c)); skinMats[key] = mm; }
      const made = m.material; m.material = skinMats[key]; if (made && made !== skinMats[key]) made.dispose();
    }
    m.name = name;
    m.receiveShadows = true; addCaster(m);
    return m;
  }
  const skinMats = {};
  // Cambia el traje de un soldadito ya armado (le pasa sus cosas: arma, nombre, marquita)
  function reskin(s, hex, skinId) {
    const old = s.mesh;
    const nm = makeSoldierMesh(old ? old.name : 's', hex, skinId);
    s.meshKey = (skinId || '') + '|' + hex;
    if (old) {
      nm.position.copyFrom(old.position);
      if (old.rotationQuaternion) nm.rotationQuaternion = old.rotationQuaternion.clone(); else nm.rotation.copyFrom(old.rotation);
      nm.scaling.copyFrom(old.scaling);
      for (const c of old.getChildren()) c.parent = nm;
      nm.setEnabled(old.isEnabled());
      removeCaster(old); old.dispose();
    }
    s.mesh = nm;
  }
  // ------------------------------------------------------------------
  // Trajes (skins) de la Temporada 1: Navidad. Cada uno pinta las partes del soldadito y le agrega adornos.
  // Partes: boots, legs, body, belt, pack, face (cabeza y cuello), helmet, arms, hands.
  // ------------------------------------------------------------------
  const PIEL = 'f6c9a0';
  const SKINS = {
    jengibre: {
      id: 'jengibre', name: 'Soldadito de Jengibre', icon: '🍪', desc: 'Hecho de galletita, con glaseado blanco y botones de caramelo.', noHelmet: true, noNose: true,
      colors: { body: 'b8743c', belt: 'fdfdfd', pack: '8a5226', hands: 'b8743c', face: 'b8743c', boots: 'fdfdfd' },
      extras({ add, S, T }) {
        add('fdfdfd', S(0.05, 6), -0.055, 1.71, 0.14); add('fdfdfd', S(0.05, 6), 0.055, 1.71, 0.14); // ojitos de glaseado
        for (let i = -2; i <= 2; i++) add('fdfdfd', S(0.035, 5), i * 0.035, 1.6 + [0, 0.01, 0.035][Math.abs(i)], 0.15 - Math.abs(i) * 0.01); // sonrisa
        add('fdfdfd', T(0.33, 0.025), 0, 1.79, 0, 0.15); // glaseado en la cabeza
        add('ef233c', S(0.065, 6), 0, 1.4, 0.2); add('2fb344', S(0.065, 6), 0, 1.25, 0.21); add('ef233c', S(0.065, 6), 0, 1.11, 0.2); // botones de caramelo
        add('fdfdfd', T(0.2, 0.025), 0.31, 1.44, 0, 0, 0, Math.PI / 2); add('fdfdfd', T(0.2, 0.025), -0.31, 1.44, 0, 0, 0, Math.PI / 2); // glaseado en los hombros
      }
    },
    duende: {
      id: 'duende', name: 'Duende Comando', icon: '🧝', desc: 'Verde y rojo, con gorro de cascabel y orejas puntiagudas.', noHelmet: true,
      colors: { body: '2fb344', legs: 'ef233c', belt: '6b3e1e', pack: '6b3e1e', face: PIEL, hands: PIEL, boots: 'ef233c', arms: '2fb344' },
      extras({ add, C, S, T }) {
        add('2fb344', C(0.02, 0.36, 0.5, 16), 0, 1.98, -0.06, -0.35); // gorro
        add('ef233c', T(0.36, 0.06), 0, 1.76, 0); // borde rojo
        add('ffd23f', S(0.1, 8), 0, 2.2, -0.15); // cascabel
        add(PIEL, C(0, 0.09, 0.18, 8), -0.2, 1.7, -0.01, 0, 0, Math.PI / 2 + 0.35); add(PIEL, C(0, 0.09, 0.18, 8), 0.2, 1.7, -0.01, 0, 0, -Math.PI / 2 - 0.35); // orejas
        add('ffd23f', C(0.1, 0.1, 0.075, 12), 0, 1.0, 0.18, Math.PI / 2); // hebilla dorada
        add('ef233c', T(0.22, 0.05), 0, 1.53, 0); // cuello rojo
      }
    },
    nieve: {
      id: 'nieve', name: 'Muñeco de Nieve Táctico', icon: '⛄', desc: 'Blanco como la nieve, bufanda roja, nariz de zanahoria y casco de balde.', noHelmet: true, noNose: true,
      colors: { body: 'f4f6fa', legs: 'f4f6fa', boots: '3a3f47', belt: '3a3f47', pack: '5f6b7a', face: 'f4f6fa', hands: '3a3f47', arms: 'f4f6fa' },
      extras({ add, B, C, S, T }) {
        add('6c7a89', C(0.34, 0.4, 0.28, 18), 0, 1.86, 0, -0.12); add('8d99ae', T(0.4, 0.03), 0, 1.74, 0.01, -0.12); // balde
        add('fb8500', C(0, 0.07, 0.2, 10), 0, 1.65, 0.24, Math.PI / 2); // nariz de zanahoria
        add('1b1b1b', S(0.05, 6), -0.06, 1.72, 0.13); add('1b1b1b', S(0.05, 6), 0.06, 1.72, 0.13); // ojos de carbón
        add('ef233c', T(0.27, 0.08), 0, 1.53, 0); add('ef233c', B(0.09, 0.26, 0.04), 0.1, 1.38, 0.17, 0, 0, 0.15); // bufanda
        add('1b1b1b', S(0.06, 6), 0, 1.25, 0.21); add('1b1b1b', S(0.06, 6), 0, 1.12, 0.2); // botones de carbón
      }
    },
    cascanueces: {
      id: 'cascanueces', name: 'Cascanueces', icon: '🥁', desc: 'Uniforme rojo y dorado, sombrero alto y bigote blanco.', noHelmet: true,
      colors: { body: 'd62828', legs: '1d3557', boots: '1b1b1b', belt: 'f2c14e', pack: '1d3557', face: PIEL, hands: 'fdfdfd', arms: 'd62828' },
      extras({ add, B, C, S, T }) {
        add('1b1b1b', C(0.32, 0.34, 0.44, 18), 0, 1.97, 0); // sombrero alto
        add('f2c14e', T(0.34, 0.04), 0, 1.8, 0); add('f2c14e', S(0.09, 8), 0, 2.21, 0.06); // cinta y pompón dorado
        add('fdfdfd', B(0.2, 0.05, 0.06), 0, 1.6, 0.15); add('fdfdfd', B(0.14, 0.09, 0.08), 0, 1.53, 0.12); // bigote y barba
        add('f2c14e', C(0.2, 0.2, 0.05, 14), 0.32, 1.52, 0); add('f2c14e', C(0.2, 0.2, 0.05, 14), -0.32, 1.52, 0); // charreteras
        add('f2c14e', S(0.05, 6), 0, 1.38, 0.2); add('f2c14e', S(0.05, 6), 0, 1.26, 0.21); add('f2c14e', S(0.05, 6), 0, 1.14, 0.2); // botones dorados
      }
    },
    papanoel: {
      id: 'papanoel', name: 'Papá Noel', icon: '🎅', desc: 'La skin final del pase: traje rojo, barba blanca y bolsa de regalos.', noHelmet: true,
      colors: { body: 'e63946', legs: 'e63946', boots: '1b1b1b', belt: '1b1b1b', pack: '8d5524', face: PIEL, hands: '1b1b1b', arms: 'e63946' },
      extras({ add, B, C, S, T }) {
        add('e63946', C(0.04, 0.37, 0.44, 16), 0, 1.93, -0.07, -0.5); add('fdfdfd', T(0.36, 0.07), 0, 1.77, 0); add('fdfdfd', S(0.11, 8), 0, 2.09, -0.27); // gorro con pompón
        const beard = add('fdfdfd', S(0.3, 10), 0, 1.56, 0.08); beard.scaling.set(1, 1.15, 0.75); // barba
        add('fdfdfd', B(0.18, 0.05, 0.05), 0, 1.62, 0.15); // bigote
        add('f2c14e', B(0.12, 0.1, 0.04), 0, 1.0, 0.2); // hebilla dorada
        add('fdfdfd', T(0.48, 0.07), 0, 0.84, 0); // piel blanca abajo del saco
        add('fdfdfd', T(0.13, 0.04), 0.12, 1.3, 0.3, Math.PI / 2 - 0.4); add('fdfdfd', T(0.13, 0.04), 0.03, 1.33, 0.5, Math.PI / 2 - 0.4); // puños blancos
        add('8d5524', S(0.42, 10), 0, 1.3, -0.33); add('ffd23f', S(0.1, 6), 0.05, 1.52, -0.32); // bolsa de regalos
      }
    }
  };
  // El arma que lleva cada soldadito (copia liviana del modelo de la mano, con sus colores)
  const gunMasters = {};
  function setSoldierGun(s, id) {
    if (!s.mesh || s.gunId === id) return;
    if (s.gun) s.gun.dispose();
    s.gunId = id;
    const master = gunMasters[id] || (gunMasters[id] = (() => { const g = gunMesh(id); g.position.y = -999; addCaster(g); return g; })());
    const g = master.createInstance('sGun');
    g.parent = s.mesh; g.position.set(0.09, 1.34, 0.42); g.scaling.setAll(id === 'pistol' ? 1.25 : 1.05);
    s.gun = g;
  }

  // ------------------------------------------------------------------
  // Efectos: confeti, polvito, destellos
  // ------------------------------------------------------------------
  const squareTex = textTexture(16, 16, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 16, 16); });
  const softTex = textTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
  softTex.hasAlpha = true;
  function makePS(cap, c1, c2) {
    const ps = new BABYLON.ParticleSystem('ps', cap, scene);
    ps.particleTexture = squareTex; ps.emitter = new V3(0, -200, 0);
    ps.emitRate = 0; ps.manualEmitCount = 0;
    ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
    ps.color1 = C4.FromHexString(c1 + 'ff'); ps.color2 = C4.FromHexString(c2 + 'ff'); ps.colorDead = new C4(1, 1, 1, 0);
    ps.start();
    return ps;
  }
  const confettiPS = [['#ff006e', '#ffd23f'], ['#3a86ff', '#9ef01a'], ['#8338ec', '#fb5607']].map(([a, b]) => {
    const ps = makePS(touchMode ? 400 : 900, a, b);
    ps.minEmitBox = new V3(-0.3, -0.4, -0.3); ps.maxEmitBox = new V3(0.3, 0.4, 0.3);
    ps.direction1 = new V3(-3, 5, -3); ps.direction2 = new V3(3, 9, 3);
    ps.minEmitPower = 0.5; ps.maxEmitPower = 1.1; ps.minLifeTime = 1.1; ps.maxLifeTime = 2.2;
    ps.minSize = 0.07; ps.maxSize = 0.17; ps.minAngularSpeed = -9; ps.maxAngularSpeed = 9;
    ps.gravity = new V3(0, -9, 0);
    return ps;
  });
  const puffPS = makePS(400, '#ffffff', '#dddddd');
  puffPS.particleTexture = softTex;
  // Humo de las explosiones: nubes redondas que suben y se desvanecen
  const smokePS = makePS(touchMode ? 120 : 260, '#f4f1ea', '#cfc8bd');
  smokePS.particleTexture = softTex; smokePS.colorDead = new C4(0.85, 0.83, 0.8, 0);
  smokePS.minEmitBox = new V3(-1, 0, -1); smokePS.maxEmitBox = new V3(1, 1, 1);
  smokePS.direction1 = new V3(-1.5, 1.5, -1.5); smokePS.direction2 = new V3(1.5, 3.5, 1.5);
  smokePS.minEmitPower = 0.6; smokePS.maxEmitPower = 1.6; smokePS.minLifeTime = 0.9; smokePS.maxLifeTime = 1.8;
  smokePS.minSize = 1.6; smokePS.maxSize = 3.4; smokePS.gravity = new V3(0, 1.2, 0);
  smokePS.minAngularSpeed = -1; smokePS.maxAngularSpeed = 1;
  smokePS.addSizeGradient(0, 0.5); smokePS.addSizeGradient(1, 1.6);
  // Chispas brillantes (con el resplandor de la calidad Alta se ven como luces)
  const sparkPS = makePS(touchMode ? 150 : 300, '#fff3b0', '#ffb703');
  sparkPS.particleTexture = softTex; sparkPS.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
  sparkPS.minEmitBox = V3.Zero(); sparkPS.maxEmitBox = V3.Zero();
  sparkPS.direction1 = new V3(-6, 4, -6); sparkPS.direction2 = new V3(6, 12, 6);
  sparkPS.minEmitPower = 0.8; sparkPS.maxEmitPower = 1.6; sparkPS.minLifeTime = 0.3; sparkPS.maxLifeTime = 0.7;
  sparkPS.minSize = 0.12; sparkPS.maxSize = 0.3; sparkPS.gravity = new V3(0, -14, 0);
  puffPS.minEmitBox = V3.Zero(); puffPS.maxEmitBox = V3.Zero();
  puffPS.direction1 = new V3(-1, 1, -1); puffPS.direction2 = new V3(1, 2.5, 1);
  puffPS.minEmitPower = 0.6; puffPS.maxEmitPower = 1.4; puffPS.minLifeTime = 0.2; puffPS.maxLifeTime = 0.45;
  puffPS.minSize = 0.04; puffPS.maxSize = 0.1; puffPS.gravity = new V3(0, -6, 0);
  const burstQueue = [];
  function confetti(pos, amount = 1) {
    confettiPS.forEach((ps) => burstQueue.push({ ps, pos: pos.clone(), n: Math.round((touchMode ? 25 : 45) * amount), power: amount > 1.5 ? 2.2 : 1 }));
  }
  function puff(x, y, z) { burstQueue.push({ ps: puffPS, pos: new V3(x, y, z), n: 6, power: 1 }); }
  function flushBursts() {
    const used = new Set();
    for (let i = 0; i < burstQueue.length; i++) {
      const b = burstQueue[i];
      if (used.has(b.ps)) continue;
      used.add(b.ps);
      b.ps.emitter = b.pos; b.ps.manualEmitCount = b.n;
      if (confettiPS.includes(b.ps)) { b.ps.minEmitPower = 0.5 * b.power; b.ps.maxEmitPower = 1.1 * b.power; }
      burstQueue.splice(i, 1); i--;
    }
  }
  const fxList = [];
  function flashSphere(pos, size, hex) {
    const s = BABYLON.MeshBuilder.CreateSphere('flash', { diameter: 1, segments: 10 }, scene);
    s.position.copyFrom(pos);
    const m = new BABYLON.StandardMaterial('fm', scene); m.emissiveColor = C3.FromHexString(hex); m.disableLighting = true; m.alpha = 0.8;
    s.material = m;
    fxList.push({ t: 0, dur: 0.35, upd: (k) => { s.scaling.setAll(size * (0.3 + k)); m.alpha = 0.8 * (1 - k); }, end: () => { s.dispose(); m.dispose(); } });
  }

  // ------------------------------------------------------------------
  // Sonido (sintetizado, sin archivos)
  // ------------------------------------------------------------------
  let actx = null, master = null, noiseBuf = null;
  function initAudio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = 0.45; master.connect(actx.destination);
      noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      musicStart();
    } catch (e) { actx = null; }
  }
  function tone(type, f0, f1, dur, vol, delay = 0) {
    const t = actx.currentTime + delay;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, ftype, freq, vol, delay = 0) {
    const t = actx.currentTime + delay;
    const s = actx.createBufferSource(); s.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = ftype; f.frequency.value = freq;
    const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.02);
  }
  function sfx(kind, v = 1) {
    if (!actx || v <= 0.01) return;
    switch (kind) {
      case 'rifle': tone('square', 950, 280, 0.06, 0.09 * v); noise(0.04, 'highpass', 2500, 0.08 * v); break;
      case 'shotgun': tone('sine', 520, 120, 0.12, 0.35 * v); noise(0.16, 'lowpass', 1400, 0.3 * v); break;
      case 'dart': noise(0.14, 'bandpass', 1800, 0.35 * v); tone('sine', 280, 900, 0.12, 0.12 * v); break;
      case 'boom': noise(0.9, 'lowpass', 700, 0.9 * v); tone('sine', 110, 35, 0.6, 0.6 * v); tone('triangle', 900, 1400, 0.2, 0.1 * v, 0.05); break;
      case 'hit': tone('sine', 1300, 1250, 0.05, 0.15); break;
      case 'head': tone('sine', 1900, 1800, 0.08, 0.18); break;
      case 'kill': [660, 880, 1320].forEach((f, i) => tone('triangle', f, f, 0.09, 0.15, i * 0.07)); break;
      case 'hurt': tone('square', 170, 70, 0.14, 0.12); break;
      case 'jump': tone('sine', 300, 620, 0.1, 0.05); break;
      case 'slide': noise(0.45, 'lowpass', 900, 0.18); break;
      case 'climb': noise(0.08, 'bandpass', 1200, 0.12); tone('sine', 240, 420, 0.18, 0.05, 0.05); break;
      case 'reload': noise(0.03, 'highpass', 3000, 0.15); noise(0.03, 'highpass', 2500, 0.15, 0.18); break;
      case 'empty': noise(0.02, 'highpass', 4000, 0.1); break;
      case 'throw': noise(0.18, 'bandpass', 900, 0.2); break;
      case 'clink': tone('sine', 2200, 2100, 0.04, 0.08 * v); break;
      case 'swap': noise(0.04, 'highpass', 2000, 0.1); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.18, 0.18, i * 0.13)); break;
      case 'lose': [392, 330, 262].forEach((f, i) => tone('triangle', f, f * 0.98, 0.25, 0.15, i * 0.2)); break;
    }
  }
  const volAt = (pos) => clamp(1 - V3.Distance(pos, camera.position) / 70, 0, 1) * 0.7;

  // ------------------------------------------------------------------
  // Música del menú: un tema de acción original, hecho con código (sin
  // archivos). Beat fuerte, bajo que empuja, colchón de sintes, arpegio y
  // una melodía heroica. Suena solo en el menú; en la partida se apaga sola.
  // ------------------------------------------------------------------
  const MUS = { bus: null, on: false, next: 0, step: 0, timer: 0, padF: null, arpF: null, lead: null };
  const MUS_BPM = 124, MUS_STEP = 60 / MUS_BPM / 4, MUS_BARS = 16; // cada paso es una semicorchea
  // Acorde de cada compás (re menor): [bajo, notas del colchón]
  const Dm = [38, [62, 65, 69]], Bb = [34, [58, 62, 65]], F_ = [41, [60, 65, 69]], C_ = [36, [60, 64, 67]], Gm = [43, [62, 67, 70]], A_ = [33, [61, 64, 69]];
  const MUS_CH = [Dm, Bb, F_, C_, Dm, Bb, F_, C_, Dm, Bb, F_, C_, Gm, Bb, C_, A_];
  // Melodía heroica de la segunda parte (en corcheas; 0 = silencio, -1 = sigue sonando la nota anterior)
  const MUS_LEAD = [
    74,-1,-1,69,74,-1,76,77,  77,-1,-1,76,74,-1,-1,-1,  72,-1,-1,77,81,-1,-1,79,  79,-1,-1,-1,76,-1,-1,-1,
    74,-1,79,-1,81,-1,82,-1,  81,-1,-1,77,74,-1,77,-1,  79,-1,-1,-1,76,-1,72,-1,  73,-1,-1,-1,76,-1,-1,-1,
  ];
  const MUS_KICK = [1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0];
  const mfreq = (n) => 440 * Math.pow(2, (n - 69) / 12);
  function mVoice(type, f, t, dur, vol, att, rel, dest, det = 0) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = det;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + att);
    g.gain.setValueAtTime(vol, t + Math.max(att, dur)); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(att, dur) + rel);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + Math.max(att, dur) + rel + 0.03);
  }
  function mNoise(t, dur, ftype, freq, vol, f1 = 0) {
    const s = actx.createBufferSource(); s.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(freq, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = actx.createGain();
    if (f1) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05); }
    else { g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
    s.connect(f); f.connect(g); g.connect(MUS.bus); s.start(t, Math.random() * 0.4); s.stop(t + dur + 0.08);
  }
  function mDrum(t, f0, f1, dur, vol) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(MUS.bus); o.start(t); o.stop(t + dur + 0.02);
  }
  function musStep(i, t) {
    const bar = Math.floor(i / 16) % MUS_BARS, s = i % 16, ch = MUS_CH[bar], barLen = MUS_STEP * 16;
    const fill = (bar === 7 || bar === 15) && s >= 8, intro = bar < 2;
    // Golpe de cine al empezar cada parte
    if ((bar === 0 || bar === 8) && s === 0) { mDrum(t, 90, 28, 1.3, 0.55); mNoise(t, 1.1, 'lowpass', 900, 0.35); }
    // Batería: bombo, palmas/redoblante y platillos
    if (!fill && MUS_KICK[s]) mDrum(t, 160, 42, 0.22, 0.55);
    if (!intro && (s === 4 || s === 12)) { mNoise(t, 0.16, 'bandpass', 1900, 0.32); mDrum(t, 230, 160, 0.08, 0.14); }
    if (!fill) mNoise(t, s === 14 ? 0.14 : 0.03, 'highpass', 8000, s === 14 ? 0.07 : (s % 2 ? 0.025 : 0.05));
    // Redoble de tambores grandes antes de cambiar de parte, con un barrido que sube
    if (fill) { mDrum(t, [180, 160, 140, 120, 110, 100, 90, 80][s - 8], 60, 0.25, 0.4); if (s % 2) mNoise(t, 0.12, 'bandpass', 1700, 0.2); }
    if (fill && s === 8) mNoise(t, barLen / 2, 'bandpass', 400, 0.12, 6000);
    // Bajo que empuja en corcheas, con salto de octava
    if (s % 2 === 0 && !(fill && s >= 12)) mVoice('sawtooth', mfreq(ch[0] + (s === 6 || s === 14 ? 12 : 0)), t, 0.07, 0.11, 0.005, 0.06, MUS.padF.bass);
    // Colchón de sintes (un acorde largo por compás)
    if (s === 0) for (const n of ch[1]) { mVoice('sawtooth', mfreq(n), t, barLen - 0.25, 0.022, 0.25, 0.3, MUS.padF, -8); mVoice('sawtooth', mfreq(n), t, barLen - 0.25, 0.022, 0.25, 0.3, MUS.padF, 8); }
    // Arpegio rápido desde el compás 5
    if (bar >= 4 && !fill) { const a = ch[1], n = [a[0], a[1], a[2], a[1]][s % 4] + 12 + (s >= 8 && bar >= 8 ? 12 : 0); mVoice('square', mfreq(n), t, 0.05, 0.02, 0.003, 0.05, MUS.arpF); }
    // Melodía heroica en la segunda parte
    if (bar >= 8 && s % 2 === 0) {
      const k = (bar - 8) * 8 + s / 2, n = MUS_LEAD[k];
      if (n > 0) {
        let len = 1; while (k + len < MUS_LEAD.length && MUS_LEAD[k + len] === -1) len++;
        const d = len * MUS_STEP * 2 - 0.04;
        mVoice('sawtooth', mfreq(n), t, d, 0.05, 0.02, 0.18, MUS.lead, -6);
        mVoice('square', mfreq(n), t, d, 0.03, 0.02, 0.18, MUS.lead, 6);
      }
    }
  }
  function musWanted() { return state === 'menu' && !document.hidden ? clamp(+cfg.music, 0, 1) : 0; }
  function musTick() {
    if (!actx || !MUS.bus) return;
    const want = musWanted(), now = actx.currentTime;
    MUS.bus.gain.setTargetAtTime(want * 0.55, now, want > 0 ? 0.6 : 0.25);
    if (want <= 0) { if (MUS.on && MUS.bus.gain.value < 0.002) MUS.on = false; if (!MUS.on) return; }
    if (!MUS.on) { MUS.on = true; MUS.step = 0; MUS.next = now + 0.1; }
    if (MUS.next < now - 0.5) MUS.next = now + 0.05; // el aparato estuvo dormido: seguir sin amontonar notas
    while (MUS.next < now + 0.15) { musStep(MUS.step, MUS.next); MUS.step = (MUS.step + 1) % (MUS_BARS * 16); MUS.next += MUS_STEP; }
  }
  function musicStart() {
    if (!actx || MUS.bus) return;
    MUS.bus = actx.createGain(); MUS.bus.gain.value = 0.0001; MUS.bus.connect(actx.destination);
    const lp = (freq, q = 0.8) => { const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q; f.connect(MUS.bus); return f; };
    MUS.padF = lp(1300); MUS.padF.bass = lp(700, 4); MUS.arpF = lp(2600, 2);
    // La melodía pasa por un eco para sonar más grande
    MUS.lead = lp(2400);
    const dl = actx.createDelay(1), fb = actx.createGain(), wet = actx.createGain();
    dl.delayTime.value = MUS_STEP * 3; fb.gain.value = 0.32; wet.gain.value = 0.35;
    MUS.lead.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(MUS.bus);
    MUS.timer = setInterval(musTick, 40);
  }
  // La primera vez que el jugador toca, hace clic o aprieta una tecla, arranca el sonido (los navegadores lo piden así)
  for (const ev of ['pointerdown', 'touchstart', 'keydown']) window.addEventListener(ev, () => initAudio(), { capture: true, passive: true });

  // ------------------------------------------------------------------
  // Física sencilla: cajas alineadas (AABB)
  // ------------------------------------------------------------------
  // Grilla de paredes: así cada choque o disparo solo revisa las paredes cercanas (clave con 50 soldaditos)
  const GRID_C = 8;
  let colGrid = null, gridStamp = 0;
  function buildColGrid(list) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const c of list) { x0 = Math.min(x0, c.min.x); z0 = Math.min(z0, c.min.z); x1 = Math.max(x1, c.max.x); z1 = Math.max(z1, c.max.z); }
    const nx = Math.floor((x1 - x0) / GRID_C) + 1, nz = Math.floor((z1 - z0) / GRID_C) + 1;
    const cells = Array.from({ length: nx * nz }, () => []);
    for (const c of list) {
      c.st = 0;
      const ia = Math.floor((c.min.x - x0) / GRID_C), ib = Math.floor((c.max.x - x0) / GRID_C);
      const ja = Math.floor((c.min.z - z0) / GRID_C), jb = Math.floor((c.max.z - z0) / GRID_C);
      for (let i = ia; i <= ib; i++) for (let j = ja; j <= jb; j++) cells[i * nz + j].push(c);
    }
    return { x0, z0, nx, nz, cells };
  }
  function addCell(g, i, j, buf) {
    if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return;
    for (const c of g.cells[i * g.nz + j]) if (c.st !== gridStamp) { c.st = gridStamp; buf.push(c); }
  }
  function queryBox(x0, z0, x1, z1, buf) {
    const g = colGrid;
    if (!g) return colliders;
    gridStamp++; buf.length = 0;
    const ia = Math.max(0, Math.floor((x0 - g.x0) / GRID_C)), ib = Math.min(g.nx - 1, Math.floor((x1 - g.x0) / GRID_C));
    const ja = Math.max(0, Math.floor((z0 - g.z0) / GRID_C)), jb = Math.min(g.nz - 1, Math.floor((z1 - g.z0) / GRID_C));
    for (let i = ia; i <= ib; i++) for (let j = ja; j <= jb; j++) addCell(g, i, j, buf);
    return buf;
  }
  // celdas por las que pasa un segmento (recorrido tipo DDA)
  function querySeg(px, pz, dx, dz, buf) {
    const g = colGrid;
    if (!g) return colliders;
    gridStamp++; buf.length = 0;
    let i = Math.floor((px - g.x0) / GRID_C), j = Math.floor((pz - g.z0) / GRID_C);
    const ei = Math.floor((px + dx - g.x0) / GRID_C), ej = Math.floor((pz + dz - g.z0) / GRID_C);
    const si = Math.sign(dx), sj = Math.sign(dz);
    let tx = dx ? ((i + (si > 0 ? 1 : 0)) * GRID_C + g.x0 - px) / dx : Infinity, tz = dz ? ((j + (sj > 0 ? 1 : 0)) * GRID_C + g.z0 - pz) / dz : Infinity;
    const ddx = dx ? GRID_C / Math.abs(dx) : Infinity, ddz = dz ? GRID_C / Math.abs(dz) : Infinity;
    for (let n = 0; n < 500; n++) {
      addCell(g, i, j, buf);
      if (i === ei && j === ej) break;
      if (tx < tz) { if (tx > 1) break; i += si; tx += ddx; } else { if (tz > 1) break; j += sj; tz += ddz; }
    }
    return buf;
  }
  const qA = [], qB = [], qC = [], qD = [];
  function overlaps(b, c) {
    return b.pos.x - b.r < c.max.x && b.pos.x + b.r > c.min.x && b.pos.y < c.max.y && b.pos.y + b.h > c.min.y && b.pos.z - b.r < c.max.z && b.pos.z + b.r > c.min.z;
  }
  function collidesAny(b) { for (const c of queryBox(b.pos.x - b.r, b.pos.z - b.r, b.pos.x + b.r, b.pos.z + b.r, qA)) if (overlaps(b, c)) return true; return false; }
  function axisMove(b, ax, d) {
    if (d === 0) return;
    b.pos[ax] += d;
    const m = b.r + Math.abs(d) + 0.1;
    for (const c of queryBox(b.pos.x - m, b.pos.z - m, b.pos.x + m, b.pos.z + m, qB)) {
      if (!overlaps(b, c)) continue;
      if (ax === 'y') {
        if (d < 0) { b.pos.y = c.max.y; b.vel.y = 0; b.onGround = true; }
        else { b.pos.y = c.min.y - b.h - 0.001; b.vel.y = 0; }
      } else {
        const rise = c.max.y - b.pos.y;
        if (rise > 0 && rise <= STEP && b.wasGround) {
          const oy = b.pos.y; b.pos.y = c.max.y + 0.001;
          if (!collidesAny(b)) continue;
          b.pos.y = oy;
        }
        b.pos[ax] = d > 0 ? c.min[ax] - b.r - 0.001 : c.max[ax] + b.r + 0.001;
        b.blocked = true;
      }
    }
  }
  function moveBody(b, dt) {
    b.vel.y = Math.max(b.vel.y - GRAV * dt, -45);
    b.wasGround = b.onGround; b.blocked = false;
    axisMove(b, 'x', b.vel.x * dt);
    axisMove(b, 'z', b.vel.z * dt);
    b.onGround = false;
    axisMove(b, 'y', b.vel.y * dt);
  }
  function segBox(px, py, pz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
    let tmin = 0, tmax = 1, t1, t2, s;
    if (Math.abs(dx) < 1e-9) { if (px < x0 || px > x1) return -1; } else { t1 = (x0 - px) / dx; t2 = (x1 - px) / dx; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) return -1; }
    if (Math.abs(dy) < 1e-9) { if (py < y0 || py > y1) return -1; } else { t1 = (y0 - py) / dy; t2 = (y1 - py) / dy; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) return -1; }
    if (Math.abs(dz) < 1e-9) { if (pz < z0 || pz > z1) return -1; } else { t1 = (z0 - pz) / dz; t2 = (z1 - pz) / dz; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) return -1; }
    return tmin;
  }
  function segWorld(p, d, maxT = 1) {
    let best = maxT;
    for (const c of querySeg(p.x, p.z, d.x * maxT, d.z * maxT, qC)) {
      const t = segBox(p.x, p.y, p.z, d.x, d.y, d.z, c.min.x, c.min.y, c.min.z, c.max.x, c.max.y, c.max.z);
      if (t >= 0 && t < best) best = t;
    }
    return best;
  }
  function segSoldier(p, d, s, pad = 0) {
    const r = s.r + 0.05 + pad;
    const x = s.pos.x + (s.lox || 0), z = s.pos.z + (s.loz || 0); // asomado: el cuerpo se corre al costado
    return segBox(p.x, p.y, p.z, d.x, d.y, d.z, x - r, s.pos.y, z - r, x + r, s.pos.y + s.h + pad, z + r);
  }
  const eyeOf = (s) => new V3(s.pos.x + (s.lox || 0), s.pos.y + (s.h - 0.25), s.pos.z + (s.loz || 0));
  const chestOf = (s) => new V3(s.pos.x + (s.lox || 0), s.pos.y + s.h * 0.62, s.pos.z + (s.loz || 0));
  // Asomarse por una esquina: la cabeza y el pecho se corren hasta medio metro al costado (sin atravesar paredes).
  // Sirve para el jugador y para los de online (los dibuja inclinados y les corre el lugar donde se les pega).
  const LEAN_D = 0.5;
  function updLean(s, dt) {
    s.lean = (s.lean || 0) + ((s.leanDir || 0) - (s.lean || 0)) * Math.min(1, 10 * dt);
    if (Math.abs(s.lean) < 0.01 || !s.alive) { s.lox = 0; s.loz = 0; return; }
    const rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw), sg = Math.sign(s.lean);
    const eye = new V3(s.pos.x, s.pos.y + s.h - 0.25, s.pos.z), want = Math.abs(s.lean) * LEAN_D, reach = want + 0.25;
    const free = segWorld(eye, new V3(rx * sg * reach, 0, rz * sg * reach)) * reach - 0.25;
    const d = Math.max(0, Math.min(want, free)) * sg;
    s.lox = rx * d; s.loz = rz * d;
  }
  function canSee(a, b) { const d = b.subtract(a); return segWorld(a, d) >= 1; }
  function freeSpot(x, z) {
    const t = { pos: new V3(x, 0, z), r: 0.6, h: H };
    return !collidesAny(t);
  }

  // ------------------------------------------------------------------
  // Soldados (jugador y bots)
  // ------------------------------------------------------------------
  function makeSoldier(team, isBot, name) {
    return {
      team, isBot, name, pos: new V3(), vel: new V3(), r: RADIUS, h: H, onGround: false, wasGround: false, blocked: false,
      alive: true, hp: 100, maxHp: 100, kills: 0, deaths: 0, spawnProt: 0, yaw: 0, pitch: 0, nextShot: 0, reloadT: 0,
      lastHurtT: -99
    };
  }
  const P = makeSoldier(0, false, 'Tú');
  P.cls = CLASSES.fusilero;
  P.weapons = WEAPONS.map((def) => ({ def, ammo: def.mag }));
  P.wi = 0; P.nades = 2; P.crouch = false; P.eyeH = EYE; P.deathT = 0; P.bobT = 0;
  let bots = [], soldiers = [P];
  let diff = DIFFS.normal;
  let mode = 'teams'; // 'teams' = por equipos en el Jardín, 'ffa' = Batalla campal (todos contra todos)
  const FFA_COLORS = ['#ef233c', '#2fb344', '#ffbe0b', '#8338ec', '#ff70a6', '#fb5607', '#06d6a0', '#ff9f1c', '#9ef01a', '#f15bb5', '#8d5524', '#e9ecef', '#495057', '#00b4d8', '#c77dff', '#d00000', '#ffd6a5', '#6a994e', '#b5838d', '#f4a261', '#264653', '#e5989b', '#80ed99', '#ffafcc'];
  // Batalla campal en equipos: 1 Solo, 2 Dúos, 3 Tríos, 4 Escuadrón (los lugares sin amigo los ocupan bots)
  const SQUADS = { solo: 1, duo: 2, trio: 3, squad: 4 };
  const SQ_NAME = { 1: 'Solo', 2: 'Dúos', 3: 'Tríos', 4: 'Escuadrón' };
  let sqN = 1, duo = false; // duo = hay compañeros (sqN > 1)
  const matesOf = (s) => (duo ? s.mates || [] : []);
  const aliveMates = (s) => matesOf(s).filter((m) => m.alive);
  const isMate = (s, o) => matesOf(s).includes(o);
  const nearestOf = (b, list) => { let best = null, bd = Infinity; for (const o of list) { const d = Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z); if (d < bd) { bd = d; best = o; } } return best; };
  const linkMates = () => { for (const s of soldiers) s.mates = duo ? soldiers.filter((o) => o !== s && o.team === s.team) : []; };
  let pvpKind = '3'; // PvP por rondas: '3' = 1 vs 1 vs 1, '2v2' = 2 contra 2
  // Partida online: con NM = null juegas solo con bots. Con NM, el que armó la partida (host) decide todo
  // (vida, eliminaciones, bots) y los demás (clientes) ven una copia que les va mandando.
  let NM = null;
  const isClient = () => !!(NM && !NM.host);
  const isHostNet = () => !!(NM && NM.host);

  // Batalla campal: aparecés en un lugar al azar, lejos de los demás (en la Plaza caés desde el cielo)
  function ffaSpawn() {
    const nav = curMap.nav;
    for (let tries = 0; tries < 60; tries++) {
      const p = nav.randomPoint(), minD = tries < 40 ? 12 : 5;
      if (soldiers.some((s) => s.alive && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < minD && Math.abs(s.pos.y - p.y) < 3)) continue;
      const v = new V3(p.x, p.y + 0.05, p.z);
      if (curMap.drop) { const hi = { pos: new V3(p.x, p.y + curMap.drop, p.z), r: 0.5, h: H }; if (!collidesAny(hi) && segWorld(new V3(p.x, p.y + 2, p.z), new V3(0, curMap.drop, 0)) >= 1) v.y = p.y + curMap.drop; }
      return v;
    }
    const p = nav.randomPoint();
    return new V3(p.x, p.y + 0.05, p.z);
  }
  function spawnPoint(team) {
    if (mode === 'ffa') return ffaSpawn();
    if (mode === 'pvp') return pvpSpawn(team);
    // en la parte de afuera de la mesa de su equipo
    const [dx, dz] = TEAM_DIR[team], c = baseCenter(team);
    for (let i = 0; i < 40; i++) {
      const u = rand(-(TABLE_HALF - 2), TABLE_HALF - 2), v = rand(2, TABLE_HALF - 1.5);
      const x = c.x - u * dz + v * dx, z = c.z + u * dx + v * dz;
      if (!freeSpot(x, z)) continue;
      if (soldiers.some((s) => s.alive && s !== undefined && Math.hypot(s.pos.x - x, s.pos.z - z) < 1.4)) continue;
      return new V3(x, 0.05, z);
    }
    return new V3(c.x + dx * rand(2, 5), 0.05, c.z + dz * rand(2, 5));
  }
  function respawn(s) {
    s.pos.copyFrom(spawnPoint(s.team)); s.vel.setAll(0);
    s.alive = true; s.hp = s.maxHp; s.spawnProt = mode === 'ffa' ? 3 : 1.5;
    if (s === P) { P.deathT = 0; P.killer = null; P.fallSent = false; specPick = null; }
    s.yaw = Math.atan2(-s.pos.x, -s.pos.z); s.pitch = 0;
    if (s.remote) { if (s.tgt) s.tgt.copyFrom(s.pos); s.hasState = true; s.deadT = 0; }
    s.reloadT = 0; s.h = H; s.item = null; s.shieldT = 0; setShield(s, false);
    if (s === P) {
      P.weapons.forEach((w) => (w.ammo = w.def.mag)); P.nades = mode === 'teams' ? P.cls.nades : 0; P.crouch = false;
      showMsg(''); updateHud(true);
    } else {
      if (mode === 'ffa') { s.wdef = PISTOL; s.nades = 0; } else if (mode === 'pvp') { s.wdef = gunDef(pick(LOADOUTS[RD.lo].guns)); s.nades = 0; }
      s.ammo = s.wdef.mag; s.target = null; s.route = null; s.lastSeen = null; s.pusher = Math.random() < 0.65; s.retreatT = 0; s.boxGoal = null; s.goal = null; s.deathT = 0; s.stuckT = 0;
      s.mesh.setEnabled(true); s.mesh.rotation.set(0, s.yaw, 0);
      if (s.marker) s.marker.setEnabled(true);
    }
  }

  // Borra los soldaditos de la partida anterior (bots y otros jugadores), menos el tuyo
  function disposeOthers() {
    const all = new Set([...soldiers, ...bots]);
    for (const s of all) {
      if (s === P || !s.mesh) continue;
      if (s.label) { s.label.material.emissiveTexture.dispose(); s.label.material.dispose(); s.label = null; }
      removeCaster(s.mesh); s.mesh.dispose(); s.mesh = null;
    }
    bots = []; soldiers = [P];
  }
  // Triangulito celeste arriba de tus compañeros
  function addMarker(b) {
    const mk = BABYLON.MeshBuilder.CreateDisc('mk', { radius: 0.2, tessellation: 3 }, scene);
    mk.material = mat('#8ec5ff', { emissive: '#3a86ff' }); mk.parent = b.mesh; mk.position.y = 2.25;
    mk.rotation.z = -Math.PI / 2; mk.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; b.marker = mk;
  }
  function createBots() {
    disposeOthers();
    if (mode === 'pvp') { // PvP por rondas: 1 vs 1 vs 1 o 2 vs 2 (los lugares sin jugador los ocupan bots)
      const sizes = pvpKind === '2v2' ? [2, 2] : [1, 1, 1], used = new Set();
      P.team = 0; P.mates = []; P.hex = PVP_COLORS[0];
      sizes.forEach((n, team) => {
        for (let i = 0; i < n - (team === 0 ? 1 : 0); i++) {
          let nm = 'Soldadito';
          for (let k = 0; k < 30; k++) { nm = pick(BOT_RANKS) + ' ' + pick(BOT_NOUNS); if (!used.has(nm)) break; }
          used.add(nm);
          const b = makeSoldier(team, true, nm);
          b.skill = diff; b.wdef = WEAPONS[0]; b.hex = PVP_COLORS[team];
          b.mesh = makeSoldierMesh(b.name, b.hex);
          if (team === 0) addMarker(b);
          b.strafeDir = Math.random() < 0.5 ? -1 : 1; b.think = Math.random() * 0.3; b.burst = 0; b.nadeCd = 99;
          bots.push(b);
        }
      });
      soldiers = [P, ...bots];
      return;
    }
    if (mode === 'ffa') { // todos contra todos: cada uno es su propio "equipo"
      const used = new Set();
      const botName = () => { for (let k = 0; k < 50; k++) { const n = pick(BOT_RANKS) + ' ' + pick(BOT_NOUNS); if (!used.has(n)) { used.add(n); return n; } } return 'Soldadito ' + (used.size + 1); };
      P.team = 0; P.mates = []; P.hex = '#5aa2ff';
      for (let i = 0; i < curMap.players - 1; i++) {
        const team = duo ? Math.floor((i + 1) / sqN) : i + 1;
        const b = makeSoldier(team, true, botName());
        b.skill = team === 0 ? ALLY_SKILL : diff; b.wdef = PISTOL;
        b.hex = team === 0 ? '#5aa2ff' : FFA_COLORS[(duo ? team : i) % FFA_COLORS.length];
        b.mesh = makeSoldierMesh(b.name, b.hex);
        if (team === 0) { // tu compañero lleva un triangulito celeste arriba
          const mk = BABYLON.MeshBuilder.CreateDisc('mk', { radius: 0.2, tessellation: 3 }, scene);
          mk.material = mat('#8ec5ff', { emissive: '#3a86ff' }); mk.parent = b.mesh; mk.position.y = 2.25;
          mk.rotation.z = -Math.PI / 2; mk.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; b.marker = mk;
        }
        b.strafeDir = Math.random() < 0.5 ? -1 : 1; b.think = Math.random() * 0.3; b.burst = 0; b.nadeCd = rand(6, 14);
        bots.push(b);
      }
      soldiers = [P, ...bots];
      linkMates();
      return;
    }
    // 8 por equipo: tu equipo tiene 7 bots + tú, los otros tres equipos 8 bots cada uno
    const nouns = BOT_NOUNS.slice().sort(() => Math.random() - 0.5);
    for (let team = 0; team < TEAMS; team++) {
      for (let i = 0; i < TEAM_SIZE - (team === 0 ? 1 : 0); i++) {
        const b = makeSoldier(team, true, pick(BOT_RANKS) + ' ' + (nouns.pop() || 'Juguete'));
        b.skill = team === 0 ? ALLY_SKILL : diff;
        b.wdef = WEAPONS[i % 3 === 2 ? (Math.random() < 0.5 ? 2 : 1) : (i % 3 === 1 ? 1 : 0)];
        b.mesh = makeSoldierMesh(b.name, TEAM_HEX[team]);
        if (team === 0) {
          const mk = BABYLON.MeshBuilder.CreateDisc('mk', { radius: 0.2, tessellation: 3 }, scene);
          mk.material = mat('#8ec5ff', { emissive: '#3a86ff' }); mk.parent = b.mesh; mk.position.y = 2.25;
          mk.rotation.z = -Math.PI / 2; mk.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; b.marker = mk;
        }
        b.strafeDir = Math.random() < 0.5 ? -1 : 1; b.think = Math.random() * 0.3; b.burst = 0; b.nadeCd = rand(6, 14);
        bots.push(b);
      }
    }
    soldiers = [P, ...bots];
  }

  // ------------------------------------------------------------------
  // Proyectiles (bolitas, corchos, dardos) y canicas
  // ------------------------------------------------------------------
  const projMasters = {};
  function buildProjMasters() {
    const mk = (key, mesh, hex) => { mesh.material = mat(hex, { emissive: hex }); mesh.position.y = -999; projMasters[key] = mesh; };
    mk('pellet0', BABYLON.MeshBuilder.CreateSphere('pel', { diameter: 0.14, segments: 6 }, scene), '#7bdff2');
    mk('pellet1', BABYLON.MeshBuilder.CreateSphere('pel', { diameter: 0.14, segments: 6 }, scene), '#ff9e00');
    mk('pellet2', BABYLON.MeshBuilder.CreateSphere('pel', { diameter: 0.14, segments: 6 }, scene), '#b8f35a');
    mk('pellet3', BABYLON.MeshBuilder.CreateSphere('pel', { diameter: 0.14, segments: 6 }, scene), '#fff275');
    const cork = BABYLON.MeshBuilder.CreateCylinder('cork', { diameterTop: 0.15, diameterBottom: 0.19, height: 0.22, tessellation: 8 }, scene);
    cork.rotation.x = Math.PI / 2; cork.bakeCurrentTransformIntoVertices();
    projMasters.cork = cork; cork.material = mat('#e0b084', { emissive: '#7a5a3a' }); cork.position.y = -999;
    const dart = BABYLON.MeshBuilder.CreateCylinder('dart', { diameter: 0.07, height: 0.6, tessellation: 6 }, scene);
    dart.rotation.x = Math.PI / 2; dart.bakeCurrentTransformIntoVertices();
    projMasters.dart = dart; dart.material = mat('#9ef01a', { emissive: '#5a9e00' }); dart.position.y = -999;
    const nade = BABYLON.MeshBuilder.CreateSphere('nade', { diameter: 0.36, segments: 12 }, scene);
    nade.material = mat('#5ec8ff', { spec: 1, power: 96, emissive: '#1d5f8a', alpha: 0.9 }); nade.position.y = -999;
    projMasters.nade = nade;
    const mega = BABYLON.MeshBuilder.CreateSphere('mega', { diameter: 0.6, segments: 14 }, scene);
    mega.material = mat('#ff4d6d', { spec: 1, power: 96, emissive: '#b5172f' }); mega.position.y = -999;
    projMasters.mega = mega;
  }
  const pools = {};
  function takeMesh(key) {
    const pool = pools[key] || (pools[key] = []);
    const m = pool.pop() || projMasters[key].createInstance(key);
    m.setEnabled(true);
    return m;
  }
  function giveMesh(key, m) { m.setEnabled(false); pools[key].push(m); }

  const projectiles = [], grenades = [];
  function spawnProjectile(owner, def, origin, dir, dmgMul) {
    const key = def.proj === 'pellet' ? 'pellet' + (owner.team % 4) : def.proj;
    const m = takeMesh(key);
    m.position.copyFrom(origin);
    projectiles.push({ pos: origin.clone(), vel: dir.scale(def.speed * rand(0.95, 1.05)), owner, team: owner.team, def, dmg: def.dmg * dmgMul, life: def.range / def.speed + 0.3, mesh: m, key });
  }
  const tmpD = new V3();
  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.vel.y -= p.def.gravity * dt;
      p.vel.scaleToRef(dt, tmpD);
      let best = segWorld(p.pos, tmpD, 1.0001), hitS = null;
      for (const s of soldiers) {
        if (!s.alive || s.team === p.team) continue;
        const t = segSoldier(p.pos, tmpD, s);
        if (t >= 0 && t < best) { best = t; hitS = s; }
      }
      p.life -= dt;
      if (best <= 1) {
        const hx = p.pos.x + tmpD.x * best, hy = p.pos.y + tmpD.y * best, hz = p.pos.z + tmpD.z * best;
        if (hitS) {
          const head = hy > hitS.pos.y + hitS.h - 0.36;
          let dmg = p.dmg * (head ? 1.6 : 1);
          if (p.def.id === 'shotgun') { const dist = V3.Distance(new V3(hx, hy, hz), p.owner.pos); dmg *= clamp(1.25 - dist / 22, 0.3, 1); }
          if (p.dmg <= 0) puff(hx, hy, hz); // tiro que solo se ve (online lo calcula otro)
          else if (isClient()) { if (p.owner === P) netHit(hitS, dmg, head, p.def.id); else puff(hx, hy, hz); } // online: el que dispara avisa el golpe
          else damage(hitS, dmg, p.owner, head, p.def.id);
        } else puff(hx, hy, hz);
        giveMesh(p.key, p.mesh); projectiles.splice(i, 1);
        continue;
      }
      p.pos.addInPlace(tmpD);
      if (p.life <= 0 || p.pos.y < -30) { giveMesh(p.key, p.mesh); projectiles.splice(i, 1); continue; }
      p.mesh.position.copyFrom(p.pos);
      if (p.def.proj !== 'pellet') p.mesh.lookAt(p.pos.add(p.vel));
    }
  }

  function throwNade(owner, vel, mega = false, pos0 = null, vis = false) {
    const key = mega ? 'mega' : 'nade';
    const m = takeMesh(key);
    const pos = pos0 ? pos0.clone() : eyeOf(owner);
    if (owner === P && !pos0) pos.addInPlace(forwardVec().scale(0.6));
    m.position.copyFrom(pos);
    // vis: canica que solo se ve (online, el daño lo calcula el host)
    grenades.push({ pos, vel, owner, team: owner.team, t: mega ? 2.4 : 2.2, mesh: m, r: mega ? 0.3 : 0.18, key, mega, vis: vis || isClient() });
    sfx('throw', owner === P ? 1 : volAt(pos));
    if (NM && !vis) netNade(owner, pos, vel, mega);
  }
  function nadeHits(g) {
    for (const c of queryBox(g.pos.x - g.r, g.pos.z - g.r, g.pos.x + g.r, g.pos.z + g.r, qD)) {
      if (g.pos.x + g.r > c.min.x && g.pos.x - g.r < c.max.x && g.pos.y + g.r > c.min.y && g.pos.y - g.r < c.max.y && g.pos.z + g.r > c.min.z && g.pos.z - g.r < c.max.z) return true;
    }
    return false;
  }
  function updateGrenades(dt) {
    for (let i = grenades.length - 1; i >= 0; i--) {
      const g = grenades[i];
      g.vel.y -= GRAV * dt;
      for (const ax of ['x', 'y', 'z']) {
        const d = g.vel[ax] * dt;
        g.pos[ax] += d;
        if (nadeHits(g)) {
          g.pos[ax] -= d;
          if (Math.abs(g.vel[ax]) > 2.5) sfx('clink', volAt(g.pos));
          g.vel[ax] *= -0.45;
          if (ax === 'y') { g.vel.x *= 0.75; g.vel.z *= 0.75; }
        }
      }
      g.mesh.position.copyFrom(g.pos);
      g.mesh.rotation.x += g.vel.z * dt * 3; g.mesh.rotation.z -= g.vel.x * dt * 3;
      g.t -= dt;
      if (g.t <= 0 || g.pos.y < -25) { explode(g); giveMesh(g.key, g.mesh); grenades.splice(i, 1); }
    }
  }
  function explode(g) {
    const R = g.mega ? MEGA_R : 6.5;
    confetti(g.pos, g.mega ? 5 : 2.5); flashSphere(g.pos, R * 0.9, g.mega ? '#ff4d6d' : '#ffd23f');
    burstQueue.push({ ps: smokePS, pos: g.pos.clone(), n: g.mega ? 40 : 18, power: 1 }, { ps: sparkPS, pos: g.pos.clone(), n: g.mega ? 60 : 30, power: 1 });
    if (g.mega) { flashSphere(g.pos.add(new V3(0, 1.5, 0)), R * 0.6, '#ffd23f'); sfx('boom', 1); }
    sfx('boom', clamp(1 - V3.Distance(g.pos, camera.position) / 90, 0.1, 1));
    for (const s of soldiers) {
      if (!s.alive) continue;
      const c = chestOf(s), d = V3.Distance(c, g.pos);
      if (s === P && d < R * 1.8) shake = Math.max(shake, (g.mega ? 0.7 : 0.35) * (1 - d / (R * 1.8)));
      if (d > R || s.team === g.team || g.vis) continue;
      const from = g.pos.add(new V3(0, g.mega ? 1.5 : 0.3, 0));
      if (!canSee(from, c) && !canSee(from, eyeOf(s))) continue;
      damage(s, g.mega ? 9999 : 115 * Math.pow(1 - d / R, 0.6), g.owner, false, g.mega ? 'mega' : 'nade');
    }
  }

  // ------------------------------------------------------------------
  // Cajas sorpresa: escudo, mega granada o 200 de vida (los bots también las agarran)
  // ------------------------------------------------------------------
  const BOX_MAX = 3, BOX_FIRST = 20, BOX_GAP = 30, BOX_WARN = 5, SHIELD_TIME = 7, MEGA_R = 14, HEAL_HP = 200;
  const POWERS = {
    shield: { name: 'Escudo', icon: '🛡', color: '#5ec8ff' },
    mega: { name: 'Mega granada', icon: '💣', color: '#ff4d6d' },
    heal: { name: '200 de vida', icon: '❤', color: '#9ef01a' }
  };
  const boxes = [];
  let boxMaster = null, shieldMat = null;
  function buildBoxes() {
    const giftMat = new BABYLON.StandardMaterial('gift', scene);
    giftMat.diffuseTexture = textTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#ffbe0b'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ff006e'; c.fillRect(w * 0.42, 0, w * 0.16, h); c.fillRect(0, h * 0.42, w, h * 0.16);
      c.fillStyle = '#ffffff'; c.font = '900 120px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.strokeStyle = '#2b2d42'; c.lineWidth = 10; c.strokeText('?', w / 2, h / 2 + 6); c.fillText('?', w / 2, h / 2 + 6);
    });
    giftMat.emissiveColor = new C3(0.45, 0.35, 0.1); giftMat.specularColor = new C3(0.4, 0.4, 0.4);
    boxMaster = BABYLON.MeshBuilder.CreateBox('giftBox', { size: 1.5 }, scene);
    boxMaster.material = giftMat; boxMaster.position.y = -999; addCaster(boxMaster);
    shieldMat = new BABYLON.StandardMaterial('shieldMat', scene);
    shieldMat.diffuseColor = C3.FromHexString('#5ec8ff'); shieldMat.emissiveColor = C3.FromHexString('#2a8fd6');
    shieldMat.alpha = 0.28; shieldMat.specularColor = new C3(1, 1, 1); shieldMat.backFaceCulling = false;
    boxes.push({ mesh: boxMaster, active: false, pos: new V3(), spin: 0 });
    boxMaster.setEnabled(false);
  }
  // Una caja por vez, siempre en la mesa del centro, con aviso 5 s antes. 3 por partida.
  let boxDrops = 0, dropT = BOX_FIRST;
  const boxWarnEl = $('boxwarn');
  const boxWarning = () => !boxes[0].active && boxDrops < BOX_MAX && dropT <= BOX_WARN;
  function placeBox(bx) {
    const free = BOX_SPOTS.filter((p) => !soldiers.some((s) => s.alive && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 3));
    const p = pick(free.length ? free : BOX_SPOTS);
    bx.pos.set(p.x, 0, p.z); bx.active = true; bx.mesh.setEnabled(true);
    boxDrops++;
    confetti(new V3(p.x, 1.5, p.z), 1.5); sfx('clink', 1);
    showBanner('📦 ¡CAJA SORPRESA EN EL CENTRO!');
    netBox();
  }
  function resetBoxes() {
    boxes.forEach((b) => { b.active = false; b.mesh.setEnabled(false); });
    boxDrops = 0; dropT = BOX_FIRST; showBoxWarn('');
  }
  function showBoxWarn(t) { if (boxWarnEl.textContent !== t) { boxWarnEl.textContent = t; boxWarnEl.classList.toggle('hidden', !t); } }
  function updateBoxes(dt) {
    const bx0 = boxes[0];
    if (!bx0.active && boxDrops < BOX_MAX) {
      dropT -= dt;
      if (dropT <= 0 && !isClient()) { showBoxWarn(''); placeBox(bx0); }
      else if (dropT <= BOX_WARN) showBoxWarn(`📦 Caja sorpresa ${boxDrops + 1} de ${BOX_MAX} en el centro en ${Math.max(1, Math.ceil(dropT))}…`);
      else showBoxWarn('');
    } else if (!bx0.active) showBoxWarn('');
    for (const bx of boxes) {
      if (!bx.active) continue;
      bx.spin += dt;
      bx.mesh.position.set(bx.pos.x, 1.1 + Math.sin(bx.spin * 2.5) * 0.2, bx.pos.z);
      bx.mesh.rotation.y = bx.spin * 1.4;
      if (isClient()) continue; // online la caja la reparte el host
      for (const s of soldiers) {
        if (!s.alive || Math.hypot(s.pos.x - bx.pos.x, s.pos.z - bx.pos.z) > 1.5 || Math.abs(s.pos.y - bx.pos.y) > 2) continue;
        givePower(s, pick(Object.keys(POWERS)));
        bx.active = false; dropT = BOX_GAP; bx.mesh.setEnabled(false);
        confetti(bx.mesh.position, 1.2);
        netBox();
        break;
      }
    }
  }
  function givePower(s, kind) {
    const pw = POWERS[kind];
    if (kind === 'heal') s.hp = Math.max(s.hp, HEAL_HP);
    else s.item = kind;
    if (s === P) {
      sfx('win');
      showBanner(pw.icon + ' ' + pw.name.toUpperCase() + (kind === 'heal' ? '!' : touchMode ? ' · toca ⭐' : ' · ' + keysOf('item')));
      updateHud(true);
    }
    addNote(s, (s === P ? 'agarraste ' : 'agarró ') + pw.icon + ' ' + pw.name);
    if (s.remote && isHostNet()) netTo(s, { t: 'pw', k: kind });
  }
  function setShield(s, on) {
    if (!s.shieldMesh && on) {
      const host = s === P ? P.mesh : s.mesh;
      if (host) {
        const sh = BABYLON.MeshBuilder.CreateSphere('shield', { diameter: 2.4, segments: 14 }, scene);
        sh.material = shieldMat; sh.parent = host; sh.position.y = 0.95; sh.isPickable = false;
        s.shieldMesh = sh;
      }
    }
    if (s.shieldMesh) s.shieldMesh.setEnabled(on);
  }
  // Usa la habilidad guardada (escudo o mega granada)
  function useItem(s, aimDir) {
    if (!s.alive || !s.item) return false;
    const kind = s.item; s.item = null;
    if (kind === 'shield') { s.shieldT = SHIELD_TIME; setShield(s, true); sfx('reload'); if (s === P && isClient()) netSendHost({ t: 'use' }); }
    else if (kind === 'mega') throwNade(s, aimDir, true);
    if (s === P) updateHud(true);
    return true;
  }
  function playerItem() {
    if (!P.alive || !P.item) return;
    const f = forwardVec();
    useItem(P, f.scale(19).add(new V3(0, 5.5, 0)).add(P.vel.scale(0.5)));
  }
  function updateShields(dt) {
    for (const s of soldiers) {
      if (s.shieldT > 0 && !(s.remote && isClient())) { s.shieldT -= dt; if (s.shieldT <= 0 || !s.alive) { s.shieldT = 0; setShield(s, false); } }
    }
  }

  // ------------------------------------------------------------------
  // Batalla campal: armas tiradas en el piso (se agarran solas al pasar por encima)
  // ------------------------------------------------------------------
  const PICKUP_KINDS = ['rifle', 'shotgun', 'dart', 'rifle', 'shotgun', 'nades'];
  const PICKUP_GAP = 22, PICKUP_COUNT = { plaza: 60, casa: 55, barrio: 70 };
  const pickups = [], pickupMasters = {};
  let pickupSeq = 0;
  function clearPickups() { pickups.forEach((p) => { p.mesh.dispose(); p.ring.dispose(); }); pickups.length = 0; }
  function pickupSpot() {
    for (let i = 0; i < 40; i++) {
      const q = curMap.nav.randomPoint();
      if (pickups.some((o) => o.active && Math.hypot(o.pos.x - q.x, o.pos.z - q.z) < 7)) continue;
      if (i < 30 && soldiers.some((o) => o.alive && Math.hypot(o.pos.x - q.x, o.pos.z - q.z) < 6)) continue;
      return q;
    }
    return curMap.nav.randomPoint();
  }
  function placePickup(p, kind, pos) {
    if (p.mesh) p.mesh.dispose();
    p.kind = kind; p.pos.set(pos.x, pos.y, pos.z); p.active = true;
    p.mesh = pickupMasters[kind].createInstance('pk'); p.mesh.scaling.setAll(kind === 'nades' ? 3 : 2.4); p.ring.setEnabled(true);
    p.ring.position.set(pos.x, pos.y + 0.06, pos.z);
  }
  function spawnPickup(kind, pos, temp = false) {
    const p = { id: ++pickupSeq, pos: new V3(), mesh: null, ring: pickupMasters.ring.createInstance('pkr'), spin: rand(0, 6), active: false, respawnT: 0, temp };
    placePickup(p, kind, pos);
    pickups.push(p);
    return p;
  }
  function setupPickups() {
    clearPickups();
    if (mode !== 'ffa') return;
    const n = PICKUP_COUNT[curMap.id] || 16;
    for (let i = 0; i < n; i++) spawnPickup(i < 3 ? WEAPONS[i].id : pick(PICKUP_KINDS), pickupSpot());
  }
  const gunDef = (id) => ALL_GUNS.find((w) => w.id === id);
  function wantsPickup(s, p) {
    if (s === P || s.remote) return true;
    if (p.kind === 'nades') return (s.nades || 0) < 3;
    return s.wdef === PISTOL;
  }
  function takePickup(s, p) {
    if (p.kind === 'nades') {
      s.nades = (s.nades || 0) + 2;
      if (s === P) { showBanner('● +2 CANICAS'); updateHud(true); }
    } else {
      const def = gunDef(p.kind);
      if (s === P) {
        let i = P.weapons.findIndex((w) => w.def === def);
        if (i < 0) { P.weapons.push({ def, ammo: def.mag }); i = P.weapons.length - 1; buildSlots(); showBanner('¡AGARRASTE ' + def.name.toUpperCase() + '!'); }
        else { P.weapons[i].ammo = def.mag; showBanner('+ BALAS · ' + def.name); }
        if (i !== P.wi) switchWeapon(i); else updateHud(true);
      } else { s.wdef = def; s.ammo = def.mag; s.reloadT = 0; s.route = null; }
    }
    if (s.remote && isHostNet()) netTo(s, { t: 'g', k: p.kind });
    sfx(s === P ? 'reload' : 'clink', s === P ? 1 : volAt(p.pos));
  }
  function updatePickups(dt) {
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      if (!p.active) {
        if (isClient()) continue; // online las armas del piso las maneja el host
        if (p.temp) { p.mesh.dispose(); p.ring.dispose(); pickups.splice(i, 1); continue; }
        p.respawnT -= dt;
        if (p.respawnT <= 0) { placePickup(p, pick(PICKUP_KINDS), pickupSpot()); netPk(p); }
        continue;
      }
      p.spin += dt;
      p.mesh.position.set(p.pos.x, p.pos.y + 0.9 + Math.sin(p.spin * 2.5) * 0.15, p.pos.z);
      p.mesh.rotation.y = p.spin * 1.6;
      if (isClient()) continue;
      for (const s of soldiers) {
        if (!s.alive || Math.hypot(s.pos.x - p.pos.x, s.pos.z - p.pos.z) > 1.3 || Math.abs(s.pos.y - p.pos.y) > 1.6 || !wantsPickup(s, p)) continue;
        takePickup(s, p);
        p.active = false; p.respawnT = PICKUP_GAP; p.mesh.setEnabled(false); p.ring.setEnabled(false);
        netPk(p);
        break;
      }
    }
  }
  // La pickup de arma más cercana (para los bots que todavía tienen la pistolita)
  function nearPickup(b, maxD, gunsOnly) {
    let best = null, bd = maxD;
    for (const p of pickups) {
      if (!p.active || (gunsOnly && p.kind === 'nades') || !inZone(p.pos.x, p.pos.z, 2)) continue;
      const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z) + Math.abs(p.pos.y - b.pos.y) * 3;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  const aliveCount = () => soldiers.reduce((n, s) => n + (s.alive ? 1 : 0), 0);
  const teamAlive = (t) => soldiers.some((s) => s.alive && s.team === t);
  const teamsAlive = () => new Set(soldiers.filter((s) => s.alive).map((s) => s.team)).size;
  const teamCount = () => new Set(soldiers.map((s) => s.team)).size;

  // ------------------------------------------------------------------
  // Dúos, Tríos y Escuadrón: si te eliminan queda tu chapita; si un compañero pasa por arriba, volvés cayendo del cielo con 50 de vida (una vez)
  // ------------------------------------------------------------------
  const tags = [];
  let tagMaster = null;
  function clearTags() { tags.forEach((t) => { t.mesh.dispose(); t.ring.dispose(); }); tags.length = 0; }
  function dropTag(s, at = s.pos) {
    if (!tagMaster) {
      tagMaster = BABYLON.MeshBuilder.CreateCylinder('tag', { diameter: 0.9, height: 0.14, tessellation: 20 }, scene);
      tagMaster.rotation.x = Math.PI / 2; tagMaster.bakeCurrentTransformIntoVertices();
      tagMaster.material = mat('#e9ecef', { spec: 1, power: 64, emissive: '#5c6770' }); tagMaster.position.y = -999;
    }
    const mesh = tagMaster.createInstance('tagI'), ring = pickupMasters.ring.createInstance('tagR');
    ring.position.set(at.x, at.y + 0.06, at.z);
    tags.push({ owner: s, pos: at.clone(), mesh, ring, spin: 0, active: true });
    if (isHostNet()) hostBroadcast({ t: 'tg', o: s.nid, p: v3a(s.pos) });
  }
  function removeTag(owner) {
    for (let i = tags.length - 1; i >= 0; i--) if (tags[i].owner === owner) { tags[i].active = false; tags[i].mesh.dispose(); tags[i].ring.dispose(); tags.splice(i, 1); }
    if (isHostNet()) hostBroadcast({ t: 'ut', o: owner.nid });
  }
  const tagOf = (s) => tags.find((t) => t.owner === s) || null;
  function updateTags(dt) {
    for (const t of tags.slice()) {
      t.spin += dt;
      t.mesh.position.set(t.pos.x, t.pos.y + 1.0 + Math.sin(t.spin * 3) * 0.15, t.pos.z); t.mesh.rotation.y = t.spin * 2.4;
      if (isClient()) continue;
      const m = aliveMates(t.owner).find((o) => Math.hypot(o.pos.x - t.pos.x, o.pos.z - t.pos.z) < 1.5 && Math.abs(o.pos.y - t.pos.y) < 1.8);
      if (m) { removeTag(t.owner); revive(t.owner, m); }
    }
  }
  function revive(s, mate) {
    const nav = curMap.nav;
    let spot = null;
    for (let i = 0; i < 25 && !spot; i++) {
      const a = rand(0, Math.PI * 2), d = rand(4, 12), q = nav.pointNear(mate.pos.x + Math.cos(a) * d, mate.pos.y, mate.pos.z + Math.sin(a) * d);
      if (q && Math.abs(q.y - mate.pos.y) < 1 && inZone(q.x, q.z, 0)) spot = q;
    }
    if (!spot) spot = { x: mate.pos.x, y: mate.pos.y, z: mate.pos.z };
    if (s === P) { P.weapons = [{ def: PISTOL, ammo: PISTOL.mag }]; P.wi = 0; buildSlots(); }
    respawn(s);
    s.revives = 0; s.hp = 50; s.spawnProt = 2;
    let y = spot.y + 0.05;
    const hi = { pos: new V3(spot.x, spot.y + 18, spot.z), r: 0.5, h: H };
    if (!collidesAny(hi) && segWorld(new V3(spot.x, spot.y + 2, spot.z), new V3(0, 18, 0)) >= 1) y = spot.y + 18;
    s.pos.set(spot.x, y, spot.z); s.vel.setAll(0);
    if (s.isBot) s.mesh.position.copyFrom(s.pos);
    confetti(new V3(spot.x, spot.y + 2, spot.z), 1.2); sfx('win');
    addNote(s, 'volvió cayendo del cielo 🪂');
    if (s === P) { showBanner('🪂 ¡TU COMPAÑERO TE REVIVIÓ! 50 de vida'); showMsg(''); updateHud(true); }
    else if (mate === P) showBanner('🪂 ¡REVIVISTE A ' + s.name.toUpperCase() + '!');
    if (isHostNet()) hostBroadcast({ t: 'rv', o: s.nid, m: mate.nid, p: v3a(s.pos) });
  }

  // ------------------------------------------------------------------
  // Tormenta: el lugar seguro es un círculo que se achica. Afuera se pierde 1 de vida en cada golpe.
  // ------------------------------------------------------------------
  // [espera, segundos achicándose, radio final (parte del inicial), segundos entre golpes]
  const STORM_PHASES = [[50, 40, 0.6, 0.6], [35, 35, 0.34, 0.45], [30, 30, 0.17, 0.35], [25, 25, 0.07, 0.25], [20, 20, 0, 0.15]];
  const storm = { on: false, cx: 0, cz: 0, r: 1e9, toX: 0, toZ: 0, toR: 1e9, fx: 0, fz: 0, fr: 0, phase: 0, t: 0, shrinking: false, hitT: 0, R0: 100 };
  let stormWall = null, stormNext = null;
  function inZone(x, z, m = 0) { return !storm.on || Math.hypot(x - storm.toX, z - storm.toZ) < storm.toR - m; }
  const inStorm = (s) => storm.on && Math.hypot(s.pos.x - storm.cx, s.pos.z - storm.cz) > storm.r;
  function stormPlan() {
    const ph = STORM_PHASES[storm.phase], toR = ph[2] * storm.R0, slack = Math.max(0, storm.r - toR);
    let c = null;
    for (let i = 0; i < 80 && !c; i++) { const q = curMap.nav.randomPoint(); if (Math.hypot(q.x - storm.cx, q.z - storm.cz) <= slack * 0.9) c = q; }
    storm.toX = c ? c.x : storm.cx; storm.toZ = c ? c.z : storm.cz; storm.toR = toR;
  }
  function stormInit() {
    storm.on = mode === 'ffa';
    if (!stormWall) {
      stormWall = BABYLON.MeshBuilder.CreateCylinder('storm', { diameter: 2, height: 160, tessellation: 72, cap: BABYLON.Mesh.NO_CAP }, scene);
      const m = new BABYLON.StandardMaterial('stormM', scene);
      m.diffuseColor = C3.FromHexString('#9d4edd'); m.emissiveColor = C3.FromHexString('#7b2cbf'); m.alpha = 0.3; m.backFaceCulling = false; m.fogEnabled = false;
      stormWall.material = m; stormWall.isPickable = false;
      stormNext = BABYLON.MeshBuilder.CreateCylinder('stormNext', { diameter: 2, height: 0.5, tessellation: 72, cap: BABYLON.Mesh.NO_CAP }, scene);
      const n = new BABYLON.StandardMaterial('stormN', scene); n.emissiveColor = C3.White(); n.disableLighting = true; n.alpha = 0.7; n.backFaceCulling = false;
      stormNext.material = n;
    }
    stormWall.setEnabled(storm.on); stormNext.setEnabled(storm.on);
    if (!storm.on) { storm.r = storm.toR = 1e9; return; }
    const b = curMap.bounds;
    storm.R0 = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 4;
    storm.cx = (b[0] + b[2]) / 2; storm.cz = (b[1] + b[3]) / 2; storm.r = storm.R0;
    storm.phase = 0; storm.shrinking = false; storm.t = STORM_PHASES[0][0]; storm.hitT = 0;
    stormPlan();
  }
  function updateStorm(dt) {
    if (!storm.on) return;
    storm.t -= dt;
    const ph = STORM_PHASES[storm.phase];
    if (ph && !storm.shrinking && storm.t <= 0) {
      storm.shrinking = true; storm.t = ph[1]; storm.fx = storm.cx; storm.fz = storm.cz; storm.fr = storm.r;
      showBanner('🌪 ¡LA TORMENTA SE ESTÁ CERRANDO!');
    } else if (ph && storm.shrinking) {
      const k = clamp(1 - storm.t / ph[1], 0, 1);
      storm.cx = storm.fx + (storm.toX - storm.fx) * k; storm.cz = storm.fz + (storm.toZ - storm.fz) * k; storm.r = storm.fr + (storm.toR - storm.fr) * k;
      if (storm.t <= 0) {
        storm.shrinking = false; storm.phase++;
        if (STORM_PHASES[storm.phase]) { storm.t = STORM_PHASES[storm.phase][0]; if (!isClient()) stormPlan(); } else storm.t = Infinity;
      }
    }
    // golpes de la tormenta
    storm.hitT -= dt;
    if (storm.hitT <= 0 && !isClient()) {
      storm.hitT = (STORM_PHASES[storm.phase] || STORM_PHASES[STORM_PHASES.length - 1])[3];
      for (const s of soldiers) {
        if (!s.alive || !inStorm(s)) continue;
        s.hp -= 1; s.lastHurtT = gameTime;
        if (s === P) { dmgFlash = Math.min(1, dmgFlash + 0.12); updateHud(); }
        if (s.hp <= 0) kill(s, null, 'storm');
      }
    }
    stormWall.position.set(storm.cx, 40, storm.cz); stormWall.scaling.set(Math.max(0.1, storm.r), 1, Math.max(0.1, storm.r));
    const showNext = storm.toR < storm.r - 0.5;
    stormNext.setEnabled(showNext);
    if (showNext) { stormNext.position.set(storm.toX, 0.3, storm.toZ); stormNext.scaling.set(Math.max(0.1, storm.toR), 1, Math.max(0.1, storm.toR)); }
    hud.stormfx.classList.toggle('on', P.alive && inStorm(P));
    const txt = !STORM_PHASES[storm.phase] ? '🌪 Zona final' : storm.shrinking ? '🌪 La tormenta se cierra… ' + Math.ceil(storm.t) + ' s' : '🌪 La tormenta se mueve en ' + Math.ceil(storm.t) + ' s';
    if (hud.storm.textContent !== txt) hud.storm.textContent = txt;
  }

  // ------------------------------------------------------------------
  // Mapa chico (abajo a la izquierda)
  // ------------------------------------------------------------------
  const mini = $('minimap'), miniCtx = mini.getContext('2d');
  let miniT = 0;
  function miniBg(m) {
    if (m.miniBg) return m.miniBg;
    const c = document.createElement('canvas'); c.width = c.height = 200;
    const g = c.getContext('2d'), [x0, z0, x1, z1] = m.bounds, sx = 200 / (x1 - x0), sz = 200 / (z1 - z0);
    g.fillStyle = '#6cc04a'; g.fillRect(0, 0, 200, 200);
    for (const k of m.nav.main) { const n = m.nav.nodes[k]; if (n.y < 0.2) continue; g.fillStyle = n.y > 4 ? '#ffe8c2' : '#d9c7a7'; g.fillRect((n.x - x0) * sx - 1, (z1 - n.z) * sz - 1, 2.4, 2.4); }
    g.fillStyle = '#3d405b';
    for (const cl of m.colliders) {
      const h = cl.max.y - cl.min.y;
      if (h < 1.8 || cl.max.y > 30 || cl.max.x - cl.min.x > 150) continue;
      g.fillRect((cl.min.x - x0) * sx, (z1 - cl.max.z) * sz, Math.max(1, (cl.max.x - cl.min.x) * sx), Math.max(1, (cl.max.z - cl.min.z) * sz));
    }
    m.miniBg = c;
    return c;
  }
  function drawMinimap(dt) {
    const show = mode === 'ffa' && state !== 'menu';
    mini.classList.toggle('hidden', !show);
    if (!show || (miniT -= dt) > 0) return;
    miniT = 0.1;
    const m = curMap, [x0, z0, x1, z1] = m.bounds, sx = 200 / (x1 - x0), sz = 200 / (z1 - z0);
    const X = (x) => (x - x0) * sx, Y = (z) => (z1 - z) * sz;
    const g = miniCtx;
    g.drawImage(miniBg(m), 0, 0);
    if (storm.on) {
      g.save(); g.beginPath(); g.rect(0, 0, 200, 200); g.arc(X(storm.cx), Y(storm.cz), storm.r * sx, 0, Math.PI * 2, true);
      g.fillStyle = 'rgba(123,44,191,0.5)'; g.fill(); g.restore();
      g.lineWidth = 2; g.strokeStyle = '#c77dff'; g.beginPath(); g.arc(X(storm.cx), Y(storm.cz), storm.r * sx, 0, Math.PI * 2); g.stroke();
      if (storm.toR < storm.r - 0.5) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.arc(X(storm.toX), Y(storm.toZ), Math.max(1, storm.toR * sx), 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    }
    for (const t of tags) if (t.owner === P || isMate(P, t.owner)) { g.fillStyle = '#e9ecef'; g.fillRect(X(t.pos.x) - 3, Y(t.pos.z) - 3, 6, 6); }
    for (const mate of aliveMates(P)) { g.fillStyle = '#8ec5ff'; g.strokeStyle = '#1d3557'; g.lineWidth = 1.5; g.beginPath(); g.arc(X(mate.pos.x), Y(mate.pos.z), 4.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
    if (P.alive || P.waiting) {
      g.save(); g.translate(X(P.pos.x), Y(P.pos.z)); g.rotate(P.yaw);
      g.fillStyle = P.alive ? '#ffd23f' : '#adb5bd'; g.strokeStyle = '#2b2d42'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
    }
  }

  // ------------------------------------------------------------------
  // Daño, eliminaciones y marcador
  // ------------------------------------------------------------------
  const score = new Array(TEAMS).fill(0);
  let state = 'menu', gameTime = 0, shake = 0;

  function damage(t, amount, attacker, head, how) {
    if (isClient() || !t.alive || t.spawnProt > 0 || !simLive()) return;
    if (t.shieldT > 0) { // el escudo frena todo
      if (attacker === P) { hitmarker(false, true); sfx('clink', 1); }
      if (t === P) sfx('clink', 1);
      return;
    }
    t.hp -= amount; t.lastHurtT = gameTime;
    if (t === P) { dmgFlash = Math.min(1, dmgFlash + amount / 45); sfx('hurt'); if (attacker && attacker !== P) dmgDir(attacker.pos.x, attacker.pos.z, amount); }
    else if (attacker === P) { hitmarker(head); sfx(head ? 'head' : 'hit'); }
    if (t.remote && isHostNet() && attacker && attacker !== t) netTo(t, { t: 'hd', x: r2(attacker.pos.x), z: r2(attacker.pos.z), a: Math.round(amount) });
    if (t.isBot && attacker && attacker.alive) { t.alertFrom = attacker; t.alertT = 2.5; }
    if (t.hp <= 0) kill(t, attacker, how, head);
  }
  function kill(t, attacker, how, head) {
    if (isClient() || !t.alive) return; // online las eliminaciones las decide el host
    t.alive = false; t.hp = 0; t.deaths++;
    confetti(chestOf(t), 1);
    if (attacker && attacker.team !== t.team) { if (mode === 'teams') score[attacker.team]++; attacker.kills++; }
    addFeed(attacker, t, how, head);
    const ffa = mode === 'ffa';
    if (t === P) {
      P.deathT = 3; P.killer = attacker && attacker !== P ? attacker : null;
      killerName = attacker && attacker !== P ? attacker.name : how === 'storm' ? 'la tormenta' : null;
    } else {
      t.deathT = 0; t.respawnT = ffa || mode === 'pvp' ? Infinity : 4.5; // en la Batalla campal y en las rondas no se vuelve
      if (t.remote) t.deadT = 1.2;
      if (t.marker) t.marker.setEnabled(false);
      if (ffa && t.wdef && t.wdef !== PISTOL) netPk(spawnPickup(t.wdef.id, t.pos, true)); // suelta su arma
    }
    if (ffa) {
      const ms = matesOf(t);
      if (ms.length && ms.some((m) => m.alive)) { if (t.revives > 0) dropTag(t); } // sus compañeros pueden revivirlo
      else for (const m of ms) removeTag(m); // cayó todo el equipo: los que esperaban ya no pueden volver
      P.waiting = !P.alive && !!tagOf(P);
      if (!P.alive && !teamAlive(P.team) && P.outT == null) { P.place = teamsAlive() + 1; P.outT = 2.6; }
    }
    if (attacker === P && t !== P) { sfx('kill'); showBanner(head ? '¡TIRO A LA CABEZA! +1' : '¡ELIMINADO! +1'); }
    if (isHostNet()) netKill(t, attacker, how, head);
    updateHud(true);
    if (!simLive()) return;
    if (mode === 'teams' && score.some((v) => v >= WIN_SCORE)) endMatch();
    if (ffa && teamsAlive() <= 1 && (NM || teamAlive(P.team))) endMatch();
  }
  // ¿La partida sigue corriendo? (online sigue aunque estés en pausa)
  const simLive = () => state === 'playing' || (!!NM && !NM.ended && state === 'paused');
  let killerName = null;

  // ------------------------------------------------------------------
  // HUD
  // ------------------------------------------------------------------
  const hud = { score: $('score'), hpfill: $('hpfill'), hptext: $('hptext'), wname: $('wname'), ammo: $('ammo'), nades: $('nades'), slots: $('slots'), msg: $('msg'), dmg: $('dmg'), cross: $('crosshair'), hit: $('hitmarker'), banner: $('banner'), feed: $('killfeed'), item: $('item'), shield: $('shieldfx'), storm: $('stormInfo'), stormfx: $('stormfx') };
  let dmgFlash = 0, hitT = 0, bannerT = 0, lastHudKey = '';
  // Sensor de daño: una marca roja alrededor de la mira que apunta hacia donde te dispararon (y gira si te das vuelta)
  const dmgDirs = [];
  function dmgDir(x, z, amount) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !P.alive) return;
    let d = dmgDirs.find((o) => Math.hypot(o.x - x, o.z - z) < 3);
    if (!d) {
      if (dmgDirs.length >= 5) { const old = dmgDirs.shift(); old.el.remove(); }
      const el = document.createElement('div'); el.className = 'dd'; el.innerHTML = '<i></i>';
      $('dmgDirs').appendChild(el); d = { el, x, z, t: 0 }; dmgDirs.push(d);
    }
    d.x = x; d.z = z; d.t = 0; d.k = Math.min(1, 0.45 + (amount || 10) / 40);
  }
  function updateDmgDirs(dt) {
    for (let i = dmgDirs.length - 1; i >= 0; i--) {
      const d = dmgDirs[i]; d.t += dt;
      if (d.t > 1.6 || state !== 'playing' || !P.alive) { d.el.remove(); dmgDirs.splice(i, 1); continue; }
      const dx = d.x - P.pos.x, dz = d.z - P.pos.z;
      const f = dx * Math.sin(P.yaw) + dz * Math.cos(P.yaw), r = dx * Math.cos(P.yaw) - dz * Math.sin(P.yaw);
      d.el.style.transform = 'rotate(' + Math.atan2(r, f).toFixed(3) + 'rad)';
      d.el.style.opacity = (d.k * Math.min(1, (1.6 - d.t) / 0.6)).toFixed(2);
    }
  }
  // marcador: los 4 equipos, o en la Batalla campal cuántos quedan y tus eliminaciones
  let scoreEls = [];
  function setupScoreHud() {
    $('stormInfo').classList.toggle('hidden', mode !== 'ffa' && mode !== 'pvp');
    document.body.classList.toggle('pvp', mode === 'pvp');
    if (mode === 'pvp') {
      const n = pvpKind === '2v2' ? 2 : 3;
      hud.score.innerHTML = [...Array(n).keys()].map((t) => `<span class="team" style="color:${PVP_LIGHT[t]}">${t === P.team ? '▶ ' : ''}${escName(pvpTeamName(t)).toUpperCase()} <b data-rw="${t}">★0</b></span>`).join('') + `<span class="goal">Gana el primero a ${PVP_WINS} rondas</span>`;
      scoreEls = [];
    } else if (mode === 'ffa') {
      hud.score.innerHTML = `<span class="team">QUEDAN <b id="ffaLeft">0</b></span><span class="team" style="color:#ffd23f">ELIMINACIONES <b id="ffaKills">0</b></span><span class="goal ffa">${curMap.name} · ${SQ_NAME[sqN]}</span>`;
      scoreEls = [];
    } else {
      hud.score.innerHTML = TEAM_NAME.map((n, t) => `<span class="team" style="color:${TEAM_LIGHT[t]}">${t === P.team ? '▶ ' : ''}${n.toUpperCase()} <b id="sc${t}">0</b></span>`).join('') + `<span class="goal">Meta: ${WIN_SCORE}</span>`;
      scoreEls = TEAM_NAME.map((n, t) => $('sc' + t));
    }
  }
  setupScoreHud();
  buildSlots();
  function buildSlots() {
    hud.slots.innerHTML = '';
    P.weapons.forEach((w, i) => { const s = document.createElement('span'); s.textContent = (i + 1) + ' ' + w.def.name.split(' ')[0]; hud.slots.appendChild(s); });
  }
  function updateHud(force) {
    const w = P.weapons[P.wi];
    const left = mode === 'ffa' ? aliveCount() : 0;
    const pk = mode === 'pvp' ? RD.wins.join(',') + ':' + RD.n : '';
    const key = [score.join(','), pk, left, P.kills, Math.ceil(P.hp), P.wi, w.ammo, P.nades, P.reloadT > 0, P.item, Math.ceil(P.shieldT || 0), P.weapons.length].join('|');
    if (!force && key === lastHudKey) return;
    lastHudKey = key;
    if (mode === 'ffa') { $('ffaLeft').textContent = left; $('ffaKills').textContent = P.kills; }
    if (mode === 'pvp') {
      const lead = Math.max(...RD.wins);
      hud.score.querySelectorAll('[data-rw]').forEach((el) => { const t = +el.dataset.rw; el.textContent = '★' + (RD.wins[t] || 0); el.parentNode.classList.toggle('lead', lead > 0 && RD.wins[t] === lead); });
    }
    scoreEls.forEach((el, t) => { el.textContent = score[t]; });
    const lead = Math.max(...score);
    scoreEls.forEach((el, t) => el.parentNode.classList.toggle('lead', lead > 0 && score[t] === lead));
    const hp = Math.max(0, Math.ceil(P.hp));
    hud.hpfill.style.width = Math.min(100, 100 * hp / P.maxHp) + '%'; hud.hpfill.classList.toggle('low', hp < P.maxHp * 0.35);
    hud.hpfill.classList.toggle('over', hp > P.maxHp);
    hud.hptext.textContent = hp;
    hud.wname.textContent = w.def.name;
    hud.ammo.textContent = P.reloadT > 0 ? 'Recargando…' : w.ammo + ' / ' + w.def.mag;
    hud.nades.textContent = '● ×' + P.nades;
    const pw = P.item && POWERS[P.item];
    hud.item.textContent = P.shieldT > 0 ? `🛡 Escudo ${Math.ceil(P.shieldT)}s` : pw ? `${pw.icon} ${pw.name} · ${touchMode ? '⭐' : 'F'}` : '';
    hud.item.classList.toggle('hidden', !hud.item.textContent);
    hud.shield.classList.toggle('on', P.shieldT > 0);
    bItem.classList.toggle('empty', !P.item);
    bItem.textContent = pw ? pw.icon : '⭐';
    [...hud.slots.children].forEach((s, i) => s.classList.toggle('cur', i === P.wi));
  }
  function hitmarker(head, blocked) { hitT = 0.15; hud.hit.classList.add('show'); hud.hit.classList.toggle('head', !!head); hud.hit.classList.toggle('blocked', !!blocked); }
  function showBanner(t) { hud.banner.textContent = t; hud.banner.classList.add('show'); bannerT = 1.4; }
  function showMsg(t) { if (hud.msg.textContent !== t) hud.msg.textContent = t; }
  function addFeed(att, vic, how, head) {
    const icon = { rifle: '•', shotgun: '▮', dart: '➶', pistol: '·', nade: '●', mega: '💣', fall: '↓' }[how] || '•';
    const div = document.createElement('div');
    if (how === 'storm') div.innerHTML = `${nameTag(vic)} 🌪 no aguantó la tormenta`;
    else if (how === 'left') div.innerHTML = `${nameTag(vic)} se fue de la partida`;
    else if (!att || att === vic) div.innerHTML = `${nameTag(vic)} se cayó al pasto`;
    else div.innerHTML = `${nameTag(att)} ${icon}${head ? '✪' : ''} ${nameTag(vic)}`;
    if (mode === 'ffa' && state === 'playing') div.innerHTML += ` <small>· quedan ${aliveCount()}</small>`;
    pushFeed(div);
  }
  function nameTag(s) {
    if (s === P) return `<span class="me">Tú</span>`;
    if (mode === 'ffa') return `<span style="color:${s.hex};font-weight:700">${escName(s.name)}${isMate(P, s) ? ' (compañero)' : ''}</span>`;
    if (mode === 'pvp') return `<span style="color:${s.hex};font-weight:700">${escName(s.name)}</span>`;
    return `<span class="t${s.team}">${escName(s.name)}</span>`;
  }
  function pushFeed(div) {
    hud.feed.prepend(div);
    while (hud.feed.children.length > 5) hud.feed.lastChild.remove();
    setTimeout(() => div.remove(), 5000);
  }
  function addNote(s, text) {
    const div = document.createElement('div');
    div.innerHTML = `${nameTag(s)} ${text}`;
    pushFeed(div);
  }

  // ------------------------------------------------------------------
  // Arma en primera persona (viewmodel)
  // ------------------------------------------------------------------
  const vmRoot = new BABYLON.TransformNode('vmRoot', scene);
  vmRoot.parent = camera;
  vmRoot.scaling.setAll(0.6);
  const vms = [];
  // Piezas de cada arma (se usan para el arma en la mano y para las armas tiradas en el piso)
  function gunMesh(id) {
    const part = (shape, o, hex, x, y, z, rx = 0) => {
      const m = shape === 'box' ? BABYLON.MeshBuilder.CreateBox('v', o, scene) : shape === 'cyl' ? BABYLON.MeshBuilder.CreateCylinder('v', Object.assign({ tessellation: 14 }, o), scene) : BABYLON.MeshBuilder.CreateSphere('v', Object.assign({ segments: 10 }, o), scene);
      m.position.set(x, y, z); m.rotation.x = rx; m.material = plastic(hex); return m;
    };
    const R = Math.PI / 2;
    const parts = {
      rifle: () => [ // rifle de bolitas: naranja con tolva amarilla, cargador azul y culata a rayas
        part('box', { width: 0.11, height: 0.13, depth: 0.5 }, '#ff9f1c', 0, 0, 0.02),
        part('box', { width: 0.115, height: 0.03, depth: 0.5 }, '#ffffff', 0, -0.035, 0.02),
        part('cyl', { diameter: 0.05, height: 0.36 }, '#3d405b', 0, 0.02, 0.44, R),
        part('cyl', { diameter: 0.075, height: 0.06 }, '#ff9f1c', 0, 0.02, 0.6, R),
        part('cyl', { diameter: 0.075, height: 0.04 }, '#3d405b', 0, 0.02, 0.27, R),
        part('sph', { diameter: 0.17 }, '#ffd23f', 0, 0.13, -0.04),
        part('cyl', { diameter: 0.07, height: 0.05 }, '#e85d04', 0, 0.07, -0.04),
        part('box', { width: 0.07, height: 0.17, depth: 0.09 }, '#3a86ff', 0, -0.13, 0.12),
        part('box', { width: 0.075, height: 0.15, depth: 0.075 }, '#e85d04', 0, -0.12, -0.1),
        part('box', { width: 0.02, height: 0.05, depth: 0.1 }, '#3d405b', 0, -0.08, -0.02),
        part('box', { width: 0.09, height: 0.11, depth: 0.22 }, '#e85d04', 0, -0.03, -0.34),
        part('box', { width: 0.095, height: 0.03, depth: 0.22 }, '#ffffff', 0, -0.03, -0.34),
        part('box', { width: 0.03, height: 0.03, depth: 0.25 }, '#3d405b', 0, 0.08, 0.17)
      ],
      shotgun: () => [ // escopeta de corchos: madera, dos caños de metal, mango rojo y corchos
        part('box', { width: 0.14, height: 0.1, depth: 0.3 }, '#8d5524', 0, -0.02, -0.05),
        part('box', { width: 0.12, height: 0.13, depth: 0.26 }, '#6f4518', 0, -0.05, -0.3),
        part('box', { width: 0.125, height: 0.02, depth: 0.26 }, '#3d2510', 0, 0.0, -0.3),
        part('cyl', { diameter: 0.07, height: 0.55 }, '#adb5bd', -0.038, 0.035, 0.32, R),
        part('cyl', { diameter: 0.07, height: 0.55 }, '#adb5bd', 0.038, 0.035, 0.32, R),
        part('box', { width: 0.12, height: 0.07, depth: 0.2 }, '#d62828', 0, -0.025, 0.3),
        part('box', { width: 0.125, height: 0.015, depth: 0.2 }, '#9d0208', 0, -0.025, 0.24),
        part('cyl', { diameter: 0.058, height: 0.07 }, '#f3d5b5', -0.038, 0.035, 0.61, R),
        part('cyl', { diameter: 0.058, height: 0.07 }, '#f3d5b5', 0.038, 0.035, 0.61, R),
        part('box', { width: 0.07, height: 0.14, depth: 0.07 }, '#6f4518', 0, -0.12, -0.12),
        part('sph', { diameter: 0.04 }, '#ffd23f', 0, 0.08, 0.55)
      ],
      dart: () => [ // lanzadardos: largo y violeta, mira negra con lente celeste y caño naranja
        part('box', { width: 0.12, height: 0.15, depth: 0.46 }, '#8338ec', 0, 0, 0),
        part('box', { width: 0.125, height: 0.03, depth: 0.46 }, '#ffbe0b', 0, -0.05, 0),
        part('cyl', { diameter: 0.07, height: 0.44 }, '#fb5607', 0, 0.03, 0.44, R),
        part('cyl', { diameter: 0.09, height: 0.05 }, '#3d405b', 0, 0.03, 0.66, R),
        part('cyl', { diameter: 0.035, height: 0.1 }, '#9ef01a', 0, 0.03, 0.72, R),
        part('cyl', { diameter: 0.075, height: 0.24 }, '#212529', 0, 0.15, 0.03, R),
        part('cyl', { diameter: 0.09, height: 0.03 }, '#212529', 0, 0.15, 0.16, R),
        part('cyl', { diameter: 0.07, height: 0.01 }, '#5ec8ff', 0, 0.15, 0.175, R),
        part('box', { width: 0.03, height: 0.05, depth: 0.03 }, '#212529', 0, 0.095, -0.02),
        part('box', { width: 0.03, height: 0.05, depth: 0.03 }, '#212529', 0, 0.095, 0.09),
        part('box', { width: 0.075, height: 0.16, depth: 0.075 }, '#5a189a', 0, -0.13, -0.06),
        part('box', { width: 0.1, height: 0.14, depth: 0.26 }, '#5a189a', 0, -0.03, -0.34),
        part('box', { width: 0.11, height: 0.06, depth: 0.06 }, '#ffbe0b', 0, -0.06, -0.48)
      ],
      pistol: () => [ // pistolita: verde agua con mango rosa y tolva amarilla
        part('box', { width: 0.09, height: 0.11, depth: 0.28 }, '#06d6a0', 0, 0, 0.06),
        part('box', { width: 0.095, height: 0.02, depth: 0.28 }, '#ffffff', 0, -0.04, 0.06),
        part('cyl', { diameter: 0.045, height: 0.14 }, '#3d405b', 0, 0.02, 0.26, R),
        part('cyl', { diameter: 0.06, height: 0.03 }, '#06d6a0', 0, 0.02, 0.32, R),
        part('sph', { diameter: 0.085 }, '#ffd23f', 0, 0.085, 0),
        part('box', { width: 0.07, height: 0.17, depth: 0.08 }, '#ff70a6', 0, -0.12, -0.04),
        part('box', { width: 0.02, height: 0.05, depth: 0.08 }, '#3d405b', 0, -0.075, 0.05)
      ],
      nades: () => [ // bolsita de canicas
        part('sph', { diameter: 0.2 }, '#5ec8ff', -0.1, 0, 0), part('sph', { diameter: 0.2 }, '#ff70a6', 0.1, 0, 0), part('sph', { diameter: 0.2 }, '#9ef01a', 0, 0.15, 0)
      ]
    }[id]();
    return BABYLON.Mesh.MergeMeshes(parts, true, true, undefined, false, true);
  }
  function buildViewmodels() {
    for (const w of ALL_GUNS) {
      const m = gunMesh(w.id);
      m.parent = vmRoot; m.renderingGroupId = 1; m.setEnabled(false); m.wid = w.id;
      vms.push(m);
    }
    // armas para tirar en el piso (más grandes) y el aro brillante que las marca
    for (const id of ['rifle', 'shotgun', 'dart', 'nades']) {
      const m = gunMesh(id); m.scaling.setAll(id === 'nades' ? 3 : 2.4); m.position.y = -999; addCaster(m);
      pickupMasters[id] = m;
    }
    const ring = BABYLON.MeshBuilder.CreateTorus('pkRing', { diameter: 1.7, thickness: 0.14, tessellation: 28 }, scene);
    ring.material = mat('#fff3b0', { emissive: '#ffd23f' }); ring.position.y = -999;
    pickupMasters.ring = ring;
  }
  let vmKick = 0, vmSwap = 0;

  // ------------------------------------------------------------------
  // Entrada: teclado, ratón y pantalla táctil
  // ------------------------------------------------------------------
  const keys = {};
  let mouseDown = false, aimDown = false, locked = false, wantsLock = false;
  let keyLookT = 0;
  let jumpPressed = false, touchFire = false, editingLayout = false;
  const SENS = 0.0022;

  // ------------------------------------------------------------------
  // Configuración del jugador (se guarda en este aparato)
  // ------------------------------------------------------------------
  const CFG_KEY = 'plasticArmy.settings.v1';
  const CFG_DEFAULT = { sens: 1, keySens: 1, music: 0.6, cam: 'first', fire: 'auto', layout: {} };
  const cfg = (() => {
    try { return Object.assign({}, CFG_DEFAULT, JSON.parse(localStorage.getItem(CFG_KEY) || '{}')); } catch (e) { return Object.assign({}, CFG_DEFAULT); }
  })();
  if (!cfg.layout || typeof cfg.layout !== 'object') cfg.layout = {};
  function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { /* sin guardado */ } }

  // ------------------------------------------------------------------
  // Teclas de la compu: cada acción tiene 2 lugares (principal y otra).
  // Se guardan en este aparato (cfg.keys) y se pueden volver a las de fábrica.
  // Los botones del ratón se guardan como Mouse0 (izq.), Mouse1 (rueda),
  // Mouse2 (der.), Mouse3 (atrás) y Mouse4 (adelante).
  // ------------------------------------------------------------------
  const ACTIONS = [
    ['up', 'Adelante', ['KeyW', 'ArrowUp']],
    ['down', 'Atrás', ['KeyS', 'ArrowDown']],
    ['left', 'Izquierda', ['KeyA', 'ArrowLeft']],
    ['right', 'Derecha', ['KeyD', 'ArrowRight']],
    ['lookL', 'Mirar a la izquierda', ['KeyJ', '']],
    ['lookR', 'Mirar a la derecha', ['KeyL', '']],
    ['lookU', 'Mirar arriba', ['KeyI', '']],
    ['lookD', 'Mirar abajo', ['KeyK', '']],
    ['jump', 'Saltar', ['Space', '']],
    ['sprint', 'Correr', ['ShiftLeft', 'ShiftRight']],
    ['crouch', 'Agacharse (corriendo: deslizarte)', ['KeyC', '']],
    ['leanL', 'Asomarte a la izquierda', ['KeyQ', '']],
    ['leanR', 'Asomarte a la derecha', ['KeyE', '']],
    ['fire', 'Disparar', ['Mouse0', 'KeyV']],
    ['aim', 'Mirilla', ['Mouse2', '']],
    ['reload', 'Recargar', ['KeyR', '']],
    ['nade', 'Tirar canica', ['KeyG', '']],
    ['item', 'Usar caja', ['KeyF', '']],
    ['next', 'Siguiente arma', ['KeyX', '']],
    ['w1', 'Arma 1', ['Digit1', '']],
    ['w2', 'Arma 2', ['Digit2', '']],
    ['w3', 'Arma 3', ['Digit3', '']],
    ['w4', 'Arma 4', ['Digit4', '']],
    ['pause', 'Pausa', ['KeyP', '']]
  ];
  const KEY_DEFAULT = Object.fromEntries(ACTIONS.map(([id, , d]) => [id, d]));
  if (!cfg.keys || typeof cfg.keys !== 'object') cfg.keys = {};
  // Asomarse es nuevo: si ya habías puesto Q o E en otra acción, esa tecla se queda donde la pusiste
  for (const id of ['leanL', 'leanR']) {
    if (cfg.keys[id]) continue;
    const c = KEY_DEFAULT[id][0];
    if (Object.entries(cfg.keys).some(([o, b]) => o !== id && Array.isArray(b) && b.includes(c))) cfg.keys[id] = ['', ''];
  }
  const bindOf = (id) => { const b = cfg.keys[id]; return Array.isArray(b) && b.length === 2 ? b : KEY_DEFAULT[id]; };
  const MOUSE_BIT = { Mouse0: 1, Mouse2: 2, Mouse1: 4, Mouse3: 8, Mouse4: 16 };
  let mouseMask = 0;
  // Joystick (control de consola): palanca izq. mueve, palanca der. apunta, y cada acción tiene un botón.
  // Los botones se guardan como Pad0…Pad16 (orden estándar: A B X Y LB RB LT RT Select Start L3 R3 cruceta Home).
  const PAD_DEFAULT = { jump: 'Pad0', crouch: 'Pad1', reload: 'Pad2', next: 'Pad3', nade: 'Pad4', item: 'Pad5', aim: 'Pad6', fire: 'Pad7',
    sprint: 'Pad10', pause: 'Pad9', w1: 'Pad12', w2: 'Pad15', w3: 'Pad13', w4: 'Pad14' };
  const PAD_ACTIONS = ACTIONS.filter(([id]) => !['up', 'down', 'left', 'right', 'lookL', 'lookR', 'lookU', 'lookD'].includes(id));
  if (!cfg.pad || typeof cfg.pad !== 'object') cfg.pad = {};
  const padOf = (id) => (typeof cfg.pad[id] === 'string' ? cfg.pad[id] : PAD_DEFAULT[id] || '');
  const pad = { btn: [], ax: [0, 0, 0, 0], name: '', on: false };
  const codeHeld = (c) => !!c && (c in MOUSE_BIT ? (mouseMask & MOUSE_BIT[c]) !== 0 : c.startsWith('Pad') ? !!pad.btn[+c.slice(3)] : !!keys[c]);
  const held = (id) => bindOf(id).some(codeHeld) || codeHeld(padOf(id));
  const actionOf = (code) => {
    for (const [id] of ACTIONS) if (code.startsWith('Pad') ? padOf(id) === code : bindOf(id).includes(code)) return id;
    return null;
  };
  const KEY_NAMES = {
    Mouse0: 'Clic izq.', Mouse1: 'Clic rueda', Mouse2: 'Clic der.', Mouse3: 'Ratón atrás', Mouse4: 'Ratón adelante',
    Space: 'Espacio', ShiftLeft: 'Shift', ShiftRight: 'Shift der.', ControlLeft: 'Ctrl', ControlRight: 'Ctrl der.',
    AltLeft: 'Alt', AltRight: 'Alt der.', Tab: 'Tab', Enter: 'Enter', Backspace: 'Borrar', CapsLock: 'Mayús',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: 'º', Minus: '\'', Equal: '¡',
    BracketLeft: '`', BracketRight: '+', Semicolon: 'Ñ', Quote: '´', Backslash: 'ç', Comma: ',', Period: '.', Slash: '-',
    Pad0: 'A', Pad1: 'B', Pad2: 'X', Pad3: 'Y', Pad4: 'LB', Pad5: 'RB', Pad6: 'LT', Pad7: 'RT', Pad8: 'Select', Pad9: 'Start',
    Pad10: 'L3', Pad11: 'R3', Pad12: 'Cruz ↑', Pad13: 'Cruz ↓', Pad14: 'Cruz ←', Pad15: 'Cruz →', Pad16: 'Home',
    IntlBackslash: '<', Insert: 'Insert', Delete: 'Supr', Home: 'Inicio', End: 'Fin', PageUp: 'RePág', PageDown: 'AvPág'
  };
  function keyLabel(c) {
    if (!c) return '—';
    if (KEY_NAMES[c]) return KEY_NAMES[c];
    if (/^Key[A-Z]$/.test(c)) return c.slice(3);
    if (/^Digit\d$/.test(c)) return c.slice(5);
    if (/^Numpad/.test(c)) return 'Num ' + c.slice(6);
    return c;
  }
  const keysOf = (id) => bindOf(id).filter(Boolean).map(keyLabel).join(' o ') || 'sin tecla';

  // Acciones de un solo toque (apretar una vez): sirven para teclas y botones del ratón
  // Mirando a otro (ya te eliminaron): disparar, saltar o derecha = siguiente; mirilla o izquierda = anterior
  const SPEC_NEXT = ['fire', 'jump', 'right', 'next', 'item', 'w2'], SPEC_PREV = ['aim', 'left', 'w4', 'nade'];
  function pressAction(id) {
    if (id !== 'pause' && spectating()) {
      if (SPEC_NEXT.includes(id)) specCycle(1); else if (SPEC_PREV.includes(id)) specCycle(-1);
      return;
    }
    if (id === 'jump') jumpPressed = true;
    else if (id === 'reload') startReload();
    else if (id === 'nade') playerNade();
    else if (id === 'item') playerItem();
    else if (id === 'next') switchWeapon((P.wi + 1) % P.weapons.length);
    else if (id === 'w1' || id === 'w2' || id === 'w3' || id === 'w4') switchWeapon(+id[1] - 1);
    else if (id === 'pause') pauseGame();
  }
  // disparo y mirilla se leen siempre de las teclas/botones que tengan puestos
  const syncHeld = () => { mouseDown = held('fire'); aimDown = held('aim'); };
  addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Escape' && editingLayout) { endLayoutEdit(); return; }
    if (e.code === 'Escape' && !settingsUI.classList.contains('hidden')) { closeSettings(); return; }
    if (state !== 'playing') return;
    if (e.code === 'Escape') { if (!locked) pauseGame(); return; }
    syncHeld();
    const id = actionOf(e.code);
    if (id) { e.preventDefault(); if (!e.repeat) pressAction(id); }
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; syncHeld(); });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseMask = 0; mouseDown = false; aimDown = false; });
  // Joystick: el navegador no avisa cuando se aprieta un botón, así que lo leemos en cada cuadro
  const DEAD = 0.18;
  const dz = (v) => (Math.abs(v) < DEAD ? 0 : Math.sign(v) * (Math.abs(v) - DEAD) / (1 - DEAD));
  addEventListener('gamepadconnected', (e) => { showBanner('🎮 Control conectado'); pad.name = e.gamepad.id; if (typeof paintPad === 'function') paintPad(); });
  addEventListener('gamepaddisconnected', () => { pad.on = false; pad.btn = []; pad.ax = [0, 0, 0, 0]; syncHeld(); showBanner('🎮 Control desconectado'); if (typeof paintPad === 'function') paintPad(); });
  // ------------------------------------------------------------------
  // Joystick en los menús: cruceta o palanca izq. mueve el cuadrito amarillo,
  // A elige, B vuelve, LB/RB cambian de pestaña y Start toca INICIAR.
  // ------------------------------------------------------------------
  // botón "volver" de cada ventana (el de más arriba es el que se cierra)
  const PAD_BACK = { settings: 'settingsDone', armyModes: 'armyBack', mapPick: 'mapBack', pvpPick: 'pvpBack', search: 'sCancel',
    friends: 'frDone', account: 'accCancel', profile: 'profDone', pause: 'resume', over: 'toMenu' };
  let padFocus = null, navDir = '', navT = 0;
  const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  function padLayer() {
    // la ventana abierta que está más arriba; si no hay ninguna, el lobby
    let top = null, topZ = -1;
    for (const o of document.querySelectorAll('.overlay')) {
      if (o.classList.contains('hidden') || !shown(o)) continue;
      const z = +getComputedStyle(o).zIndex || 0;
      if (z >= topZ) { top = o; topZ = z; }
    }
    return top;
  }
  function padTargets() {
    const layer = padLayer();
    const roots = layer ? [layer] : [$('menu'), $('gear'), $('friendsBtn')];
    const list = [];
    for (const r of roots) {
      if (!shown(r)) continue;
      const els = r.matches('button, input, select') ? [r] : r.querySelectorAll('button, input, select, [data-pad]');
      for (const el of els) if (!el.disabled && shown(el) && !el.closest('.hidden')) list.push(el);
    }
    for (const el of document.querySelectorAll('#toasts button')) if (shown(el)) list.push(el); // avisos con botones
    return { layer, list };
  }
  function setPadFocus(el) {
    if (padFocus) padFocus.classList.remove('pad-focus');
    padFocus = el;
    if (!el) return;
    el.classList.add('pad-focus');
    try { el.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* viejo */ }
  }
  addEventListener('pointerdown', () => setPadFocus(null), true); // si usás el dedo o el ratón, se va el cuadrito
  function ensurePadFocus() {
    const { layer, list } = padTargets();
    if (padFocus && list.includes(padFocus)) return list;
    const pick = list.find((el) => el.id === 'play') || (layer && list.find((el) => el.classList.contains('cta'))) || list[0] || null;
    setPadFocus(pick);
    return null; // el primer toque solo muestra dónde estás
  }
  function padMove(dir) {
    const list = ensurePadFocus(); if (!list) return;
    const cur = padFocus;
    if (cur.type === 'range' && (dir === 'left' || dir === 'right')) {
      const st = +cur.step || 0.1;
      cur.value = clamp(+cur.value + (dir === 'right' ? st : -st), +cur.min, +cur.max);
      cur.dispatchEvent(new Event('input', { bubbles: true })); return;
    }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestS = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const dx = bx - ax, dy = by - ay;
      const main = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy;
      const side = dir === 'right' || dir === 'left' ? Math.abs(dy) : Math.abs(dx);
      if (main <= 4) continue;
      const sc = main + side * 2.5;
      if (sc < bestS) { bestS = sc; best = el; }
    }
    if (best) { setPadFocus(best); sfx('swap'); }
  }
  function padMenuPress(i) {
    initAudio();
    if (i === 0) { // A: elegir
      if (!ensurePadFocus()) return;
      if (padFocus.tagName === 'INPUT' && padFocus.type !== 'range') padFocus.focus(); else padFocus.click();
    } else if (i === 1) { // B: volver
      const layer = padLayer();
      if (layer) { const b = $(PAD_BACK[layer.id]); if (b && shown(b)) { b.click(); setPadFocus(null); } }
      else if ($('menu').dataset.tab !== 'inicio') { const t = document.querySelector('#tabs [data-tab="inicio"]'); if (t) t.click(); setPadFocus(null); }
    } else if (i === 4 || i === 5) { // LB / RB: pestaña anterior / siguiente del lobby
      if (padLayer() || !shown($('menu'))) return;
      const tabs = [...document.querySelectorAll('#tabs button')].filter(shown);
      const k = tabs.findIndex((t) => t.dataset.tab === $('menu').dataset.tab);
      const nx = tabs[(k + (i === 5 ? 1 : tabs.length - 1)) % tabs.length];
      if (nx) { nx.click(); setPadFocus(null); }
    } else if (i === 9) { // Start: INICIAR (en el lobby)
      if (!padLayer() && shown($('play'))) $('play').click();
    } else if (i === 8) { // Select: abre la configuración
      if (settingsUI.classList.contains('hidden') && shown($('gear'))) $('gear').click();
    }
  }
  function padMenuNav() {
    // dirección de la cruceta o de la palanca izquierda, con repetición si la mantenés
    const b = pad.btn, ax = pad.ax[0], ay = pad.ax[1];
    const dir = b[12] || ay < -0.6 ? 'up' : b[13] || ay > 0.6 ? 'down' : b[14] || ax < -0.6 ? 'left' : b[15] || ax > 0.6 ? 'right' : '';
    const now = performance.now();
    if (!dir) { navDir = ''; return; }
    if (dir !== navDir) { navDir = dir; navT = now + 380; padMove(dir); } else if (now >= navT) { navT = now + 140; padMove(dir); }
  }
  let padSpecX = 0;
  function pollPad() {
    let gp = null;
    try { for (const g of (navigator.getGamepads ? navigator.getGamepads() : [])) if (g && g.connected) { gp = g; break; } } catch (e) { /* sin joystick */ }
    if (!gp) { if (pad.on) { pad.on = false; pad.btn = []; pad.ax = [0, 0, 0, 0]; syncHeld(); } return; }
    if (!pad.on) { pad.on = true; pad.name = gp.id; if (typeof paintPad === 'function') paintPad(); }
    const was = pad.btn;
    pad.btn = gp.buttons.map((b) => (typeof b === 'object' ? b.pressed || b.value > 0.5 : b > 0.5));
    pad.ax = [0, 1, 2, 3].map((i) => dz(gp.axes[i] || 0));
    for (let i = 0; i < pad.btn.length; i++) {
      if (!pad.btn[i] || was[i]) continue;
      const code = 'Pad' + i;
      if (keyWait) { if (keyWait.kind === 'pad') setKey(code); continue; }
      if (state === 'playing') { const id = actionOf(code); if (id) pressAction(id); }
      else if (state === 'paused' && padOf('pause') === code && settingsUI.classList.contains('hidden')) { initAudio(); resume(); }
      else if (i < 12 || i > 15) padMenuPress(i);
    }
    // palanca izquierda hacia un costado: cambia a quién mirás
    const sx = pad.ax[0] > 0.6 ? 1 : pad.ax[0] < -0.6 ? -1 : 0;
    if (sx && sx !== padSpecX && spectating()) specCycle(sx);
    padSpecX = sx;
    if (state !== 'playing' && !keyWait) padMenuNav(); else { navDir = ''; if (padFocus && state === 'playing') setPadFocus(null); }
    syncHeld();
  }
  // Ratón: escuchamos pointer y mouse a la vez y leemos qué botones están apretados,
  // así un clic perdido (o apretar los dos botones juntos) no deja el disparo trabado.
  const syncButtons = (e) => {
    const was = mouseMask;
    mouseMask = e.buttons & 31;
    if (state === 'playing') {
      const fresh = mouseMask & ~was; // botones recién apretados
      for (const c in MOUSE_BIT) if (fresh & MOUSE_BIT[c]) { const id = actionOf(c); if (id) pressAction(id); }
    }
    syncHeld();
  };
  const onDown = (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (performance.now() - lastTouchT < 1500 || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) return;
    if (touchMode) disableTouch();
    if (state !== 'playing') return;
    if (!locked && wantsLock) requestLock();
    syncButtons(e);
  };
  const onUp = (e) => {
    if (!e.pointerType || e.pointerType === 'mouse') syncButtons(e);
    if (state === 'playing' && (e.button === 3 || e.button === 4)) e.preventDefault(); // que los botones de costado no vayan "atrás" en el navegador
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('mousedown', onDown);
  addEventListener('pointerup', onUp);
  addEventListener('mouseup', onUp);
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || state !== 'playing' || touchMode) return;
    // si el navegador se 'come' el clic (pasa al apretar teclas a la vez), lo recuperamos acá
    if (performance.now() - lastTouchT > 1500) syncButtons(e);
    if ((locked || e.buttons) && Math.abs(e.movementX) < 250 && Math.abs(e.movementY) < 250) {
      const s = SENS * cfg.sens * (aimDown && curDef().zoom ? 0.4 : aimDown ? 0.75 : 1);
      P.yaw += e.movementX * s; P.pitch = clamp(P.pitch + e.movementY * s, -1.45, 1.45);
    }
  });
  addEventListener('wheel', (e) => { if (state === 'playing') switchWeapon((P.wi + (e.deltaY > 0 ? 1 : P.weapons.length - 1)) % P.weapons.length); }, { passive: true });

  function requestLock() {
    try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* sin bloqueo de puntero */ }
  }
  document.addEventListener('pointerlockchange', () => {
    const was = locked;
    locked = document.pointerLockElement === canvas;
    if (was && !locked && state === 'playing') pauseGame();
  });

  // Táctil: dos joysticks que aparecen donde pones el dedo
  const sticks = {
    L: { id: null, ox: 0, oy: 0, x: 0, y: 0, el: $('stickL') },
    R: { id: null, ox: 0, oy: 0, x: 0, y: 0, el: $('stickR') }
  };
  const STICK_R = 55;
  const touchLayer = $('touch');
  function enableTouch() {
    touchMode = true;
    document.body.classList.add('touch');
    if (state === 'playing') touchLayer.classList.remove('hidden');
  }
  function disableTouch() {
    touchMode = false;
    document.body.classList.remove('touch');
    touchLayer.classList.add('hidden');
    hud.cross.classList.remove('on');
  }
  if (touchMode) enableTouch();
  let lastTouchT = -1e9;
  addEventListener('touchstart', () => { lastTouchT = performance.now(); if (!touchMode) enableTouch(); }, { passive: true, capture: true });
  touchLayer.addEventListener('touchstart', (e) => {
    if (e.target.classList.contains('tbtn')) return;
    e.preventDefault();
    if (editingLayout) return;
    for (const t of e.changedTouches) {
      const side = t.clientX < innerWidth * 0.5 ? 'L' : 'R';
      const s = sticks[side];
      if (s.id !== null) continue;
      s.id = t.identifier; s.ox = t.clientX; s.oy = t.clientY; s.x = 0; s.y = 0;
      s.el.style.left = s.ox + 'px'; s.el.style.top = s.oy + 'px'; s.el.classList.add('on');
      s.el.firstElementChild.style.transform = 'translate(0px,0px)';
    }
  }, { passive: false });
  touchLayer.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      for (const k of ['L', 'R']) {
        const s = sticks[k];
        if (s.id !== t.identifier) continue;
        let dx = t.clientX - s.ox, dy = t.clientY - s.oy;
        const len = Math.hypot(dx, dy);
        if (len > STICK_R) { dx *= STICK_R / len; dy *= STICK_R / len; }
        s.x = dx / STICK_R; s.y = dy / STICK_R;
        s.el.firstElementChild.style.transform = `translate(${dx}px,${dy}px)`;
      }
    }
  }, { passive: false });
  const endTouch = (e) => {
    for (const t of e.changedTouches) for (const k of ['L', 'R']) {
      const s = sticks[k];
      if (s.id === t.identifier) { s.id = null; s.x = 0; s.y = 0; s.el.classList.remove('on'); }
    }
  };
  touchLayer.addEventListener('touchend', endTouch);
  touchLayer.addEventListener('touchcancel', endTouch);
  const tbtn = (id, fn) => $(id).addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); initAudio(); if (state === 'playing' && !editingLayout) fn(); }, { passive: false });
  tbtn('bJump', () => (jumpPressed = true));
  tbtn('bNade', () => playerNade());
  const bItem = $('bItem');
  tbtn('bItem', () => playerItem());
  tbtn('bSwap', () => switchWeapon((P.wi + 1) % P.weapons.length));
  tbtn('bReload', () => startReload());
  tbtn('bCrouch', () => { P.crouchToggle = !P.crouchToggle; $('bCrouch').classList.toggle('on', P.crouchToggle); });
  // Asomarse en el celular: tocás ◀ o ▶ para asomarte y otra vez para volver (tocar el otro te pasa de lado)
  function setLeanTouch(v) { P.leanTouch = v; $('bLeanL').classList.toggle('on', v < 0); $('bLeanR').classList.toggle('on', v > 0); }
  tbtn('bLeanL', () => setLeanTouch(P.leanTouch < 0 ? 0 : -1));
  tbtn('bLeanR', () => setLeanTouch(P.leanTouch > 0 ? 0 : 1));
  tbtn('bPause', () => pauseGame());
  // Botón de disparo (modo manual): dispara mientras lo mantienes apretado
  const bFire = $('bFire');
  bFire.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); initAudio(); if (state === 'playing' && !editingLayout) { touchFire = true; bFire.classList.add('on'); } }, { passive: false });
  const fireUp = (e) => { e.preventDefault(); touchFire = false; bFire.classList.remove('on'); };
  bFire.addEventListener('touchend', fireUp, { passive: false });
  bFire.addEventListener('touchcancel', fireUp, { passive: false });

  // ------------------------------------------------------------------
  // Jugador: movimiento y disparo
  // ------------------------------------------------------------------
  const curDef = () => P.weapons[P.wi].def;
  const forwardVec = () => new V3(Math.sin(P.yaw) * Math.cos(P.pitch), -Math.sin(P.pitch), Math.cos(P.yaw) * Math.cos(P.pitch));
  function switchWeapon(i) {
    if (i === P.wi || !P.alive || i >= P.weapons.length) return;
    P.wi = i; P.reloadT = 0; P.nextShot = Math.max(P.nextShot, gameTime + 0.25); vmSwap = 1; sfx('swap');
    updateHud(true);
  }
  function startReload() {
    const w = P.weapons[P.wi];
    if (P.reloadT > 0 || w.ammo === w.def.mag || !P.alive) return;
    P.reloadT = w.def.reload * P.cls.reloadMul; sfx('reload'); updateHud(true);
  }
  function playerNade() {
    if (!P.alive || P.nades <= 0) return;
    P.nades--;
    const f = forwardVec();
    throwNade(P, f.scale(17).add(new V3(0, 4.5, 0)).add(P.vel.scale(0.5)));
    updateHud(true);
  }
  // ¿La mira está sobre un enemigo visible? (para el disparo automático en celular)
  function enemyInSights(range) {
    const eye = camera.position, d = forwardVec().scale(range);
    const wall = segWorld(eye, d);
    for (const s of soldiers) {
      if (!s.alive || s.team === P.team) continue;
      const t = segSoldier(eye, d, s, 0.2);
      if (t >= 0 && t < wall) return true;
    }
    return false;
  }
  function firePlayer() {
    const w = P.weapons[P.wi], def = w.def;
    if (P.reloadT > 0 || gameTime < P.nextShot) return;
    if (w.ammo <= 0) { sfx('empty'); startReload(); return; }
    w.ammo--; P.nextShot = gameTime + 1 / def.rate;
    const f = forwardVec();
    const eye = camera.position.clone();
    const far = f.scale(def.range);
    // punto al que apunta el centro de la pantalla
    let t = segWorld(eye, far);
    if (thirdPerson()) t = Math.max(t, camBack / def.range); // no apuntar a lo que hay entre la cámara y tu soldadito
    for (const s of soldiers) { if (s.alive && s.team !== P.team) { const ts = segSoldier(eye, far, s); if (ts >= 0 && ts < t) t = ts; } }
    const aimPt = eye.add(far.scale(Math.max(t, 0.02)));
    const right = new V3(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
    const gunEye = thirdPerson() ? headPos() : eye;
    const origin = gunEye.add(f.scale(0.35)).add(right.scale(0.14)).add(new V3(0, -0.1, 0));
    const base = aimPt.subtract(origin).normalize();
    const moving = Math.hypot(P.vel.x, P.vel.z) > 1 ? 1.6 : 1;
    let spread = def.spread * moving * (P.onGround ? 1 : 2) * (P.crouch ? 0.7 : 1) * (aimDown ? 0.5 : 1);
    if (def.pellets > 1) spread = def.spread;
    const dirs = [];
    for (let i = 0; i < def.pellets; i++) { const d = jitter(base, spread); dirs.push(d); spawnProjectile(P, def, origin, d, 1); }
    if (NM) netShot(origin, dirs, def);
    sfx(def.sound);
    P.pitch -= def.kick * (P.crouch ? 0.6 : 1); vmKick = 1;
    if (w.ammo === 0) startReload();
    updateHud();
  }
  function jitter(dir, s) {
    const up = Math.abs(dir.y) > 0.95 ? new V3(1, 0, 0) : V3.Up();
    const r = V3.Cross(dir, up).normalize(), u = V3.Cross(r, dir).normalize();
    const a = (Math.random() + Math.random() - 1) * s, b = (Math.random() + Math.random() - 1) * s;
    return dir.add(r.scale(a)).add(u.scale(b)).normalize();
  }

  function updatePlayer(dt) {
    if (!P.alive && mode === 'ffa') {
      if (P.outT != null) {
        P.outT -= dt;
        showMsg((killerName ? '¡Te eliminó ' + killerName + '!' : '¡Quedaste fuera!') + '\nPuesto ' + P.place + 'º de ' + teamCount());
        if (P.outT <= 0) { P.outT = null; if (NM) P.spect = true; else endMatch(); } // online te quedas mirando hasta que termine
      } else if (P.spect) showMsg('Quedaste ' + P.place + 'º · Mirando cómo sigue la partida…');
      else showMsg(P.waiting ? 'Tu compañero puede revivirte:\ntiene que pasar por arriba de tu chapita' : 'Tu compañero sigue peleando…');
      return;
    }
    if (!P.alive && mode === 'pvp') { // por rondas: esperas mirando a los demás
      P.deathT -= dt;
      showMsg((killerName ? '¡Te eliminó ' + killerName + '!' : '¡Te eliminaron!') + '\nEspera a que termine la ronda…');
      return;
    }
    if (!P.alive) {
      P.deathT -= dt;
      showMsg((killerName ? '¡Te eliminó ' + killerName + '!' : '¡Te caíste al pasto!') + '\nVuelves en ' + Math.max(1, Math.ceil(P.deathT)) + '…');
      if (P.deathT <= 0) { respawn(P); if (isClient()) netSpawn(); }
      return;
    }
    P.spawnProt = Math.max(0, P.spawnProt - dt);
    const act = state === 'playing'; // online en pausa la partida sigue, pero tu soldadito se queda quieto
    let mx = 0, mz = 0;
    if (act) {
    if (held('up')) mz += 1;
    if (held('down')) mz -= 1;
    if (held('right')) mx += 1;
    if (held('left')) mx -= 1;
    // Girar la cámara con teclas (sirve cuando el panel táctil de la notebook se apaga al apretar teclas).
    // Arranca despacito para apuntar fino y en un instante llega a toda velocidad.
    const kx = (held('lookR') ? 1 : 0) - (held('lookL') ? 1 : 0), ky = (held('lookD') ? 1 : 0) - (held('lookU') ? 1 : 0);
    if (kx || ky) {
      keyLookT += dt;
      const ramp = Math.min(1, 0.35 + keyLookT * 2.5);
      const zoom = aimDown && curDef().zoom ? 0.4 : aimDown ? 0.75 : 1;
      P.yaw += kx * 2.6 * cfg.keySens * ramp * zoom * dt;
      P.pitch = clamp(P.pitch + ky * 1.7 * cfg.keySens * ramp * zoom * dt, -1.45, 1.45);
    } else keyLookT = 0;
    if (pad.on) {
      // palanca izquierda: moverse · palanca derecha: apuntar (igual que el joystick de la pantalla)
      mx += pad.ax[0]; mz -= pad.ax[1];
      const rx = pad.ax[2], ry = pad.ax[3];
      if (rx || ry) {
        const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.7);
        const zoom = aimDown && curDef().zoom ? 0.4 : 1;
        P.yaw += curve(rx) * 3.4 * cfg.sens * zoom * dt;
        P.pitch = clamp(P.pitch + curve(ry) * 2.2 * cfg.sens * zoom * dt, -1.45, 1.45);
      }
    }
    if (touchMode) {
      mx += sticks.L.x; mz -= sticks.L.y;
      // Joystick derecho: mientras lo mantienes inclinado la mira gira (más lejos del centro = más rápido)
      const rx = sticks.R.x, ry = sticks.R.y;
      if (rx || ry) {
        const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.7);
        const slow = hud.cross.classList.contains('on') ? 0.45 : 1; // ayuda: más lento sobre un enemigo
        const zoom = aimDown && curDef().zoom ? 0.4 : 1;
        P.yaw += curve(rx) * 3.4 * cfg.sens * slow * zoom * dt;
        P.pitch = clamp(P.pitch + curve(ry) * 2.2 * cfg.sens * slow * zoom * dt, -1.45, 1.45);
      }
    }
    }
    const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
    const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
    // Trepando una caja o un borde: unos instantes subís y pasás arriba (no se puede hacer otra cosa)
    if (P.climb) {
      const c = P.climb; c.t += dt;
      const u = Math.min(1, c.t / c.dur), up = Math.min(1, u / 0.65), fwd = Math.max(0, (u - 0.45) / 0.55);
      const e = (v) => v * v * (3 - 2 * v);
      P.pos.set(c.fx + (c.tx - c.fx) * e(fwd), c.fy + (c.ty - c.fy) * e(up), c.fz + (c.tz - c.fz) * e(fwd));
      P.vel.setAll(0); P.h = H_CROUCH; P.crouch = true; P.leanDir = 0; jumpPressed = false;
      if (u >= 1) { P.climb = null; P.onGround = true; P.wasGround = true; P.vel.x = fx * 2; P.vel.z = fz * 2; }
      updLean(P, dt);
      updateHud();
      return;
    }
    const crouchHeld = !!(held('crouch') || P.crouchToggle);
    const crouchTap = crouchHeld && !P.crouchWas; P.crouchWas = crouchHeld;
    // Deslizarse: si venís corriendo y te agachás, te tirás al piso y seguís de largo un ratito
    if (crouchTap && act && P.sprinting && P.onGround && !P.slideT && gameTime > (P.slideReady || 0)) {
      const sp = Math.hypot(P.vel.x, P.vel.z), dx = sp > 1 ? P.vel.x / sp : fx, dz = sp > 1 ? P.vel.z / sp : fz;
      P.slideT = SLIDE_T; P.slideDx = dx; P.slideDz = dz; P.slideSp = Math.max(sp, P.cls.speed * 1.4) * 1.45;
      P.slideByTouch = !!P.crouchToggle; P.slideReady = gameTime + SLIDE_T + 0.35; sfx('slide');
    }
    if (P.slideT > 0) {
      P.slideT -= dt;
      // se corta si chocás algo, si saltás o si te quedás sin piso (en el aire conservás el envión)
      if (P.slideT <= 0 || P.blocked || !act || (!P.onGround && !P.wasGround) || jumpPressed) {
        P.slideT = 0;
        if (P.slideByTouch) { P.crouchToggle = false; $('bCrouch').classList.remove('on'); } // en el celular al terminar te parás solo
      }
    }
    const sliding = P.slideT > 0;
    P.crouch = sliding || crouchHeld;
    const wantH = P.crouch ? H_CROUCH : H;
    if (wantH > P.h) { const oh = P.h; P.h = wantH; if (collidesAny(P)) { P.h = oh; P.crouch = true; } } else P.h = wantH;
    const sprint = act && (held('sprint') || (touchMode && Math.hypot(sticks.L.x, sticks.L.y) > 0.95 && mz > 0.7)) && !P.crouch && mz > 0;
    P.sprinting = sprint;
    // Asomarse (Q / E en la compu, ◀ ▶ en el celular): no se puede mientras corrés o te deslizás
    const leanKeys = (held('leanR') ? 1 : 0) - (held('leanL') ? 1 : 0);
    P.leanDir = act && !sprint && !sliding ? (leanKeys || P.leanTouch || 0) : 0;
    updLean(P, dt);
    const speed = P.cls.speed * (sprint ? 1.4 : 1) * (P.crouch ? 0.5 : 1) * (aimDown ? 0.6 : 1) * (Math.abs(P.lean) > 0.3 ? 0.7 : 1);
    const tx = (fz * mx + fx * mz) * speed, tz = (-fx * mx + fz * mz) * speed;
    if (sliding) {
      // va frenando de a poco; podés corregir un poquito hacia los costados
      const f = Math.sqrt(P.slideT / SLIDE_T), v = P.cls.speed * 0.5 + (P.slideSp - P.cls.speed * 0.5) * f;
      const steer = mx * 0.25, sx = P.slideDx + fz * steer, sz = P.slideDz - fx * steer, sl = Math.hypot(sx, sz) || 1;
      P.vel.x = sx / sl * v; P.vel.z = sz / sl * v;
    } else {
      const k = Math.min(1, (P.onGround ? 14 : 2.5) * dt);
      P.vel.x += (tx - P.vel.x) * k; P.vel.z += (tz - P.vel.z) * k;
    }
    // Trepar: empujando hacia adelante contra una caja o un borde bajo, saltá (o llegá en el aire) y subís
    if (act && mz > 0.3 && P.blocked && (jumpPressed || held('jump') || !P.onGround) && tryClimb(P, fx, fz)) { jumpPressed = false; updateHud(); return; }
    if (jumpPressed && P.onGround && act) { P.vel.y = P.cls.jump * (P.crouch && !sliding ? 0.8 : 1); sfx('jump'); }
    jumpPressed = false;
    moveBody(P, dt);
    if (P.onGround) P.groundY = P.pos.y;
    if (P.pos.y < -18) {
      if (isClient()) { if (!P.fallSent) { P.fallSent = true; netSendHost({ t: 'fall' }); } P.vel.setAll(0); P.pos.y = -18; } // online avisa al host
      else kill(P, null, 'fall');
      return;
    }

    // vida que se recupera sola si no recibes daño (online la maneja el creador de la sala)
    if (!isClient() && mode !== 'pvp' && gameTime - P.lastHurtT > 4 && P.hp < P.maxHp) P.hp = Math.min(P.maxHp, P.hp + 14 * dt);

    // recarga
    if (P.reloadT > 0) {
      P.reloadT -= dt;
      if (P.reloadT <= 0) { P.reloadT = 0; P.weapons[P.wi].ammo = P.weapons[P.wi].def.mag; updateHud(true); }
    }
    // disparo
    const def = curDef();
    // en la compu: las teclas/botones de "Disparar" (de fábrica clic izquierdo o V,
    // la V sirve si el touchpad de la notebook se apaga mientras apretás WASD)
    let firing = act && mouseDown;
    if (touchMode && act) {
      const onTarget = enemyInSights(def.range * 0.8);
      hud.cross.classList.toggle('on', onTarget);
      firing = firing || (cfg.fire === 'manual' ? touchFire : onTarget);
    }
    if (firing) firePlayer();
    updateHud();
  }

  // ¿Hay algo para trepar adelante? Busca el borde de arriba (entre un poco más que un escalón y 1,7 m sobre tus pies)
  // y que haya lugar para pararte (agachado) arriba. Si lo hay, arranca la subida.
  const SLIDE_T = 0.75, CLIMB_MAX = 1.7, CLIMB_TOP = 2.1; // CLIMB_TOP: lo más alto sobre el piso de donde saltaste
  function tryClimb(s, fx, fz) {
    const px = s.pos.x + fx * (s.r + 0.45), pz = s.pos.z + fz * (s.r + 0.45);
    let top = -Infinity;
    for (const c of queryBox(px - 0.05, pz - 0.05, px + 0.05, pz + 0.05, qD)) {
      if (px < c.min.x || px > c.max.x || pz < c.min.z || pz > c.max.z) continue;
      if (c.max.y <= s.pos.y + 0.3 || c.max.y > s.pos.y + CLIMB_MAX || c.max.y > (s.groundY ?? s.pos.y) + CLIMB_TOP) continue;
      if (c.min.y > s.pos.y + s.h) continue; // algo que está por arriba de tu cabeza no cuenta
      top = Math.max(top, c.max.y);
    }
    if (top === -Infinity) return false;
    const ty = top + 0.01;
    // subir en el lugar (que no haya techo) y después que entres arriba
    const t = { pos: new V3(s.pos.x, ty, s.pos.z), r: s.r, h: H_CROUCH };
    if (collidesAny(t)) return false;
    const ex = s.pos.x + fx * (s.r + 0.55), ez = s.pos.z + fz * (s.r + 0.55);
    t.pos.set(ex, ty, ez);
    if (collidesAny(t)) return false;
    const rise = ty - s.pos.y;
    s.climb = { t: 0, dur: 0.28 + rise * 0.18, fx: s.pos.x, fy: s.pos.y, fz: s.pos.z, tx: ex, ty, tz: ez };
    s.slideT = 0; s.vel.setAll(0); sfx('climb');
    return true;
  }

  // ------------------------------------------------------------------
  // Inteligencia de los bots
  // ------------------------------------------------------------------
  function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
  function findTarget(b) {
    const eye = eyeOf(b);
    // Batalla campal: al principio están ocupados juntando armas y solo pelean de cerca
    let best = null, bestD = mode === 'ffa' ? (gameTime < 30 ? 16 : 45) : 70;
    for (const s of soldiers) {
      if (!s.alive || s.team === b.team) continue;
      const dx = s.pos.x - b.pos.x, dz = s.pos.z - b.pos.z, d = Math.hypot(dx, dz);
      if (d > bestD && !(b.alertT > 0 && b.alertFrom === s && d < 70)) continue;
      const inFov = Math.abs(angDiff(b.yaw, Math.atan2(dx, dz))) < 1.3 || d < 7 || (b.alertT > 0 && b.alertFrom === s);
      if (!inFov) continue;
      if (!canSee(eye, chestOf(s)) && !canSee(eye, eyeOf(s))) continue;
      best = s; bestD = d;
    }
    return best;
  }
  // Adónde va un bot cuando no ve enemigos: al círculo, a una base enemiga, a un cruce o a cuidar la suya
  function goalCandidate(b) {
    if (mode !== 'teams') return curMap.nav.randomPoint();
    const r = Math.random();
    if (r < 0.25) { const a = rand(0, Math.PI * 2), d = rand(4, CIRCLE_R - 3); return { x: Math.cos(a) * d, z: Math.sin(a) * d }; }
    if (r < 0.5) { // una base enemiga (nunca la propia)
      const t = pick([0, 1, 2, 3].filter((k) => k !== b.team)), c = baseCenter(t);
      return { x: c.x + rand(-(TABLE_HALF - 3), TABLE_HALF - 3), z: c.z + rand(-(TABLE_HALF - 3), TABLE_HALF - 3) };
    }
    if (r < 0.7) { const [kx, kz] = pick(CORN); return { x: kx * BASE_D + rand(-3, 3), z: kz * BASE_D + rand(-3, 3) }; }
    // un punto de algún puente
    const rr = pick(BRIDGE_REGIONS).rect, alongX = rr[2] - rr[0] > rr[3] - rr[1];
    const cx = (rr[0] + rr[2]) / 2, cz = (rr[1] + rr[3]) / 2;
    return alongX ? { x: rand(rr[0] + 3, rr[2] - 3), z: cz + rand(-0.8, 0.8) } : { x: cx + rand(-0.8, 0.8), z: rand(rr[1] + 3, rr[3] - 3) };
  }
  // Adónde va un bot cuando no ve enemigos: prueba varios lugares y elige el que tenga menos compañeros cerca
  // (así el equipo se reparte por el mapa en vez de ir todos juntos o quedarse en la base)
  // Batalla campal: si solo tiene la pistolita busca un arma; si no, sale a cazar o recorre el mapa
  // un lugar al azar dentro de la zona segura (el más cerca de varios que prueba)
  function zonePoint(b) {
    let best = null, bd = Infinity;
    for (let i = 0, ok = 0; i < 60 && ok < 10; i++) {
      const q = curMap.nav.randomPoint();
      if (!inZone(q.x, q.z, 3)) continue;
      ok++;
      const d = Math.hypot(q.x - b.pos.x, q.z - b.pos.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best || curMap.nav.pointNear(storm.toX, 0, storm.toZ) || curMap.nav.randomPoint();
  }
  function ffaGoal(b) {
    const m = nearestOf(b, aliveMates(b));
    if (m && Math.hypot(m.pos.x - b.pos.x, m.pos.z - b.pos.z) > 22 && Math.random() < 0.6) {
      const q = curMap.nav.pointNear(m.pos.x + rand(-5, 5), m.pos.y, m.pos.z + rand(-5, 5)); if (q) return q;
    }
    if (b.wdef === PISTOL) { const pk = nearPickup(b, 90, true); if (pk) return { x: pk.pos.x, y: pk.pos.y, z: pk.pos.z }; }
    if ((b.nades || 0) === 0 && Math.random() < 0.25) { const pk = nearPickup(b, 30, false); if (pk && pk.kind === 'nades') return { x: pk.pos.x, y: pk.pos.y, z: pk.pos.z }; }
    if (Math.random() < (aliveCount() <= 5 ? 0.75 : 0.35)) { // cuando quedan pocos, salen a buscarse
      let best = null, bd = Infinity;
      for (const s of soldiers) { if (s === b || !s.alive || s.team === b.team) continue; const d = Math.hypot(s.pos.x - b.pos.x, s.pos.z - b.pos.z) + Math.abs(s.pos.y - b.pos.y) * 4; if (d < bd) { bd = d; best = s; } }
      if (best && inZone(best.pos.x, best.pos.z, 0)) return { x: best.pos.x, y: best.pos.y, z: best.pos.z };
    }
    return storm.on ? zonePoint(b) : curMap.nav.randomPoint();
  }
  const goalOk = (g) => mode !== 'teams' || (walkable(g.x, g.z, 0.6) && freeSpot(g.x, g.z));
  function pickGoal(b) {
    if (mode !== 'teams') { b.goal = ffaGoal(b); return b.goal; }
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 6; i++) {
      const g = goalCandidate(b);
      if (!freeSpot(g.x, g.z) || !walkable(g.x, g.z, 0.6)) continue;
      let crowd = 0;
      for (const o of bots) {
        if (o === b || o.team !== b.team || !o.alive) continue;
        if (Math.hypot(o.pos.x - g.x, o.pos.z - g.z) < 14) crowd++;
        if (o.goal && Math.hypot(o.goal.x - g.x, o.goal.z - g.z) < 14) crowd += 1.5;
      }
      const sc = crowd + Math.random() * 0.8;
      if (sc < bestScore) { bestScore = sc; best = g; }
    }
    b.goal = best || { x: 0, z: ENTRY_R };
    return b.goal;
  }
  function inBase(b) { if (mode !== 'teams') return false; const h = baseCenter(b.team); return Math.abs(b.pos.x - h.x) < TABLE_HALF && Math.abs(b.pos.z - h.z) < TABLE_HALF; }
  // Caja sorpresa cercana que convenga ir a buscar
  function nearBox(b, maxD) {
    let best = null, bd = maxD;
    for (const bx of boxes) {
      if (!bx.active) continue;
      const d = Math.hypot(bx.pos.x - b.pos.x, bx.pos.z - b.pos.z);
      if (d < bd) { bd = d; best = bx; }
    }
    return best;
  }

  // Dirección hacia el próximo punto del camino (o null si no hay camino)
  function routeDir(b) {
    while (b.route && b.route.length && Math.hypot(b.route[0].x - b.pos.x, b.route[0].z - b.pos.z) < 1.2) b.route.shift();
    if (!b.route || !b.route.length) return null;
    const dx = b.route[0].x - b.pos.x, dz = b.route[0].z - b.pos.z, d = Math.hypot(dx, dz) || 1;
    return [dx / d, dz / d];
  }
  function planRoute(b, goal) {
    if (mode !== 'teams') return curMap.nav.route(b.pos.x, b.pos.y, b.pos.z, goal.x, goal.y ?? b.pos.y, goal.z);
    return findRoute(b.pos.x, b.pos.z, goal.x, goal.z);
  }
  // Freno de seguridad: los bots no caminan hacia el borde de una mesa o un puente
  function safeMove(b, mx, mz) {
    if (!mx && !mz) return [0, 0];
    if (mode !== 'teams') return [mx, mz]; // en la Plaza y la Casa no hay vacío al que caerse
    const m = walkable(b.pos.x, b.pos.z, 0.45) ? 0.45 : 0, look = 0.9;
    const ok = (x, z) => walkable(b.pos.x + x * look, b.pos.z + z * look, m);
    if (ok(mx, mz)) return [mx, mz];
    if (mx && ok(mx, 0)) return [mx, 0];
    if (mz && ok(0, mz)) return [0, mz];
    return [0, 0];
  }
  function updateBot(b, dt) {
    if (!b.alive) {
      b.deathT += dt;
      const k = Math.min(1, b.deathT / 0.35);
      b.mesh.rotation.x = -k * Math.PI / 2;
      if (b.deathT > 1.6) b.mesh.setEnabled(false);
      b.respawnT -= dt;
      if (b.respawnT <= 0) respawn(b);
      return;
    }
    const sk = b.skill;
    b.spawnProt = Math.max(0, b.spawnProt - dt);
    b.retreatT = Math.max(0, (b.retreatT || 0) - dt);
    b.boxCd = (b.boxCd || 0) - dt;
    // se curan solos si nadie les pega un rato (igual que el jugador)
    if (mode !== 'pvp' && gameTime - b.lastHurtT > 5 && b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + 12 * dt);
    b.alertT = Math.max(0, (b.alertT || 0) - dt);
    b.nadeCd -= dt;
    b.think -= dt;
    if (b.think <= 0) {
      b.think = rand(0.18, 0.32);
      const t = findTarget(b);
      if (t !== b.target) { b.target = t; b.seenT = 0; }
      if (t) b.lastSeen = t.pos.clone();
      const hurt = b.hp < b.maxHp * 0.35;
      // con poca vida: usa el escudo si lo tiene, o se retira a otro lado mientras se cura
      if (t && hurt && b.item === 'shield') useItem(b);
      else if (t && hurt && b.retreatT <= 0 && b.shieldT <= 0 && Math.random() < 0.5) {
        let far = null, fd = -1;
        for (let i = 0; i < 4; i++) { const g = goalCandidate(b); const d = Math.hypot(g.x - t.pos.x, g.z - t.pos.z); if (d > fd && goalOk(g)) { fd = d; far = g; } }
        const r = far && planRoute(b, far);
        if (r) { b.route = r; b.retreatT = 3.5; }
      }
      // ¿hay una caja sorpresa cerca? a veces va a buscarla
      const bx = b.retreatT <= 0 && nearBox(b, t ? 14 : 60);
      if (bx && b.boxCd <= 0 && (!b.boxGoal || b.boxGoal !== bx)) {
        b.boxCd = 2.5;
        if (Math.random() < (t ? 0.35 : 0.7)) { const r = planRoute(b, bx.pos); if (r) { b.route = r; b.boxGoal = bx; } }
      }
      if (b.boxGoal && !b.boxGoal.active) b.boxGoal = null;
      // con compañeros: ir a buscar la chapita del compañero más cercano para revivirlo
      const tg = nearestOf(b, matesOf(b).filter((o) => !o.alive).map(tagOf).filter(Boolean));
      if (tg && b.boxGoal !== tg && b.boxCd <= 0) { b.boxCd = 1.5; const r = planRoute(b, tg.pos); if (r) { b.route = r; b.boxGoal = tg; } }
      // tormenta: si está afuera de la zona (o se viene), va hacia adentro
      b.zoneCd = (b.zoneCd || 0) - 0.25;
      if (storm.on && b.zoneCd <= 0 && !inZone(b.pos.x, b.pos.z, 2) && (storm.shrinking || storm.t < 22 || inStorm(b)) && !(b.boxGoal && b.boxGoal.zone)) {
        b.zoneCd = 3; const r = planRoute(b, zonePoint(b)); if (r) { b.route = r; b.boxGoal = { active: true, zone: true }; }
      }
      if (b.boxGoal && b.boxGoal.zone && inZone(b.pos.x, b.pos.z, 4)) b.boxGoal = null;
      if (mode === 'ffa' && b.wdef === PISTOL && b.retreatT <= 0 && b.boxCd <= 0 && !(b.boxGoal && (b.boxGoal.zone || b.boxGoal.owner))) {
        const pk = nearPickup(b, t ? 12 : 40, true);
        b.boxCd = 2;
        if (pk && pk !== b.boxGoal) { const r = planRoute(b, pk.pos); if (r) { b.route = r; b.boxGoal = pk; } }
      }
      // cuando avisan que viene la caja, algunos van hacia el centro
      if (!t && boxWarning() && !b.boxGoal && b.boxCd <= 0 && b.retreatT <= 0) {
        b.boxCd = 3;
        if (Math.random() < 0.4) { const sp = pick(BOX_SPOTS), r = planRoute(b, { x: sp.x * 0.7, z: sp.z * 0.7 }); if (r) b.route = r; }
      }
      // los "atacantes" siguen su camino mientras disparan; los demás buscan cómo llegar al enemigo
      if (b.retreatT > 0 || b.boxGoal) { /* sigue con su camino */ }
      else if (t && !b.pusher && !inBase(b)) b.route = planRoute(b, t.pos) || [];
      if (!b.route || !b.route.length || b.stuckT > 1.2) {
        let route = null;
        if (!t && b.lastSeen && Math.random() < 0.5) route = planRoute(b, b.lastSeen);
        if (!route) route = planRoute(b, pickGoal(b));
        if (!route) route = planRoute(b, baseCenter(b.team));
        b.route = route || []; b.lastSeen = null; b.stuckT = 0; b.boxGoal = null;
      }
      if (Math.random() < 0.12) b.strafeDir *= -1;
      // mega granada: la tira a grupos de enemigos a media distancia
      if (t && b.item === 'mega') {
        const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, d = Math.hypot(dx, dz);
        if (d > 10 && d < 26) {
          const T = 0.9 + d / 30, dy = t.pos.y - (b.pos.y + b.h - 0.25);
          useItem(b, new V3(dx / T, (dy + 0.5 * GRAV * T * T) / T, dz / T));
        }
      }
      // a veces lanza una canica
      if (t && b.nadeCd <= 0 && (mode === 'teams' || b.nades > 0) && Math.random() < 0.25) {
        const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, d = Math.hypot(dx, dz);
        if (d > 7 && d < 24) {
          const T = 0.9 + d / 30, dy = t.pos.y - (b.pos.y + b.h - 0.25);
          throwNade(b, new V3(dx / T + rand(-1, 1), (dy + 0.5 * GRAV * T * T) / T, dz / T + rand(-1, 1)));
          b.nadeCd = rand(10, 18); if (mode === 'ffa') b.nades--;
        }
      }
    }
    let mx = 0, mz = 0, desiredYaw = b.yaw, desiredPitch = 0;
    const t = b.target;
    if (t && t.alive) {
      b.seenT += dt;
      const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, d = Math.hypot(dx, dz) || 1;
      desiredYaw = Math.atan2(dx, dz);
      const eye = eyeOf(b), ch = chestOf(t);
      desiredPitch = -Math.atan2(ch.y - eye.y, d);
      const ideal = b.wdef.ideal;
      const fwd = d > ideal + 3 ? 1 : d < ideal - 3 ? -0.6 : 0;
      const nx = dx / d, nz = dz / d, stx = nz * b.strafeDir * 0.75, stz = -nx * b.strafeDir * 0.75;
      const rd = routeDir(b);
      if (rd && (b.pusher || inBase(b) || fwd > 0 || b.retreatT > 0 || b.boxGoal)) { mx = rd[0] + stx * 0.35; mz = rd[1] + stz * 0.35; }
      else { mx = nx * fwd + stx; mz = nz * fwd + stz; }
      // disparar
      if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) b.ammo = b.wdef.mag; }
      else if (b.seenT > sk.reaction + (mode === 'ffa' ? 0.3 : 0) && Math.abs(angDiff(b.yaw, desiredYaw)) < 0.25 && gameTime >= b.nextShot && b.spawnProt <= 0) botFire(b, t);
    } else {
      b.target = null;
      const rd = routeDir(b);
      if (rd) { mx = rd[0]; mz = rd[1]; desiredYaw = Math.atan2(mx, mz); }
      if (b.alertT > 0 && b.alertFrom) desiredYaw = Math.atan2(b.alertFrom.pos.x - b.pos.x, b.alertFrom.pos.z - b.pos.z);
      if (b.ammo < b.wdef.mag && b.reloadT <= 0) b.reloadT = b.wdef.reload;
      if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) b.ammo = b.wdef.mag; }
    }
    let len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
    [mx, mz] = safeMove(b, mx, mz);
    len = Math.hypot(mx, mz);
    const speed = t && t.alive && b.retreatT <= 0 ? 5.2 : 6.2; // corren cuando viajan o se escapan
    const k = Math.min(1, 10 * dt);
    b.vel.x += (mx * speed - b.vel.x) * k; b.vel.z += (mz * speed - b.vel.z) * k;
    if (b.blocked && b.onGround) b.vel.y = 8.3;
    const before = b.pos.clone();
    moveBody(b, dt);
    if (len > 0.3 && Math.hypot(b.pos.x - before.x, b.pos.z - before.z) < speed * dt * 0.3) b.stuckT = (b.stuckT || 0) + dt; else b.stuckT = 0;
    if (b.pos.y < -8) { kill(b, null, 'fall'); return; }
    b.yaw += clamp(angDiff(b.yaw, desiredYaw), -sk.turn * dt, sk.turn * dt);
    b.pitch += (desiredPitch - b.pitch) * Math.min(1, 8 * dt);
    b.mesh.position.copyFrom(b.pos);
    b.mesh.rotation.y = b.yaw;
    setSoldierGun(b, b.wdef.id);
  }
  function botFire(b, t) {
    const def = b.wdef;
    if (b.ammo <= 0) { b.reloadT = def.reload; return; }
    b.ammo--;
    const eye = eyeOf(b);
    const fwd = new V3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
    const origin = eye.add(fwd.scale(0.6));
    const aim = chestOf(t).add(new V3(0, rand(-0.25, 0.35), 0));
    const base = aim.subtract(origin).normalize();
    const moving = Math.hypot(t.vel.x, t.vel.z) > 2 ? 1.4 : 1;
    const err = jitter(base, b.skill.spread * moving);
    const dirs = [];
    for (let i = 0; i < def.pellets; i++) { const d = jitter(err, def.spread); dirs.push(d); spawnProjectile(b, def, origin, d, b.skill.dmg * (mode === 'ffa' ? 0.45 : mode === 'pvp' ? 0.6 : 1)); }
    if (isHostNet()) queueShot(b, def, origin, dirs);
    sfx(def.sound, volAt(origin));
    // ráfagas cortas
    b.burst = (b.burst || 0) + 1;
    let wait = (1 / def.rate) * b.skill.rateMul * rand(1, 1.4);
    if (def.id === 'rifle' && b.burst >= 4 + ((Math.random() * 4) | 0)) { b.burst = 0; wait += rand(0.4, 0.9); }
    b.nextShot = gameTime + wait;
  }

  // ------------------------------------------------------------------
  // Cámara y arma en pantalla
  // ------------------------------------------------------------------
  let camBack = 0;
  const LOBBY_STAGE = { x: 0, y: 0.05, z: 15 }, LOBBY_YAW = Math.PI + 0.35; // quieto, mirando a la cámara
  const thirdPerson = () => cfg.cam === 'third' && state !== 'menu';
  const headPos = () => new V3(P.pos.x + (P.lox || 0), P.pos.y + P.eyeH, P.pos.z + (P.loz || 0));
  let camRoll = 0;
  let photoCam = null; // solo para sacar fotos de los mapas
  // A quién mira la cámara cuando te eliminaron: tu compañero, el que te eliminó o cualquiera que siga en pie.
  // Con ◀ ▶ (o las teclas / el joystick) elegís a quién mirar; si se muere, pasa solo al siguiente.
  function specList() {
    if (mode === 'ffa') { const ms = aliveMates(P); if (ms.length && !P.spect) return ms; if (!P.spect) return []; } // solo a tus compañeros
    else if (mode !== 'pvp' || P.deathT > 1.6) return [];
    const mine = [], rest = [];
    for (const s of soldiers) if (s !== P && s.alive) (s.team === P.team ? mine : rest).push(s);
    return mine.concat(rest); // primero los de tu equipo
  }
  function specTarget() {
    const list = specList();
    if (!list.length) return null;
    if (specPick && list.includes(specPick)) return specPick;
    specPick = null;
    if (mode === 'pvp' || P.spect) {
      const mate = list.find((s) => s.team === P.team);
      if (mate) return mate;
      if (P.killer && list.includes(P.killer)) return P.killer;
    }
    return list[0];
  }
  function spectating() { return state === 'playing' && !P.alive && !!specTarget(); }
  function specCycle(d) {
    const list = specList();
    if (list.length < 2) return;
    const i = list.indexOf(specTarget());
    specPick = list[(i + d + list.length) % list.length];
    sfx('swap');
  }
  const specUI = { box: $('spect'), name: $('spectName'), arrows: $('spect').querySelectorAll('.sarrow'), key: '' };
  function updateSpectUI(t) {
    const on = !!t && state === 'playing';
    document.body.classList.toggle('spect', on);
    if (!on) { if (specUI.key) { specUI.box.classList.add('hidden'); specUI.key = ''; } return; }
    const many = specList().length > 1;
    const key = t.name + '|' + t.hex + '|' + many;
    if (key === specUI.key) return;
    specUI.key = key;
    specUI.box.classList.remove('hidden');
    specUI.name.textContent = t.name + (mode === 'ffa' && isMate(P, t) ? ' (compañero)' : '');
    specUI.name.style.color = t.hex || '#fff';
    specUI.arrows.forEach((a) => a.classList.toggle('hidden', !many));
  }
  for (const a of specUI.arrows) {
    const go = (e) => { e.preventDefault(); e.stopPropagation(); initAudio(); if (state === 'playing') specCycle(+a.dataset.d); };
    a.addEventListener('touchstart', go, { passive: false });
    a.addEventListener('click', go);
  }
  // Amigos del grupo en el lobby: cada uno es un soldadito de su color, parado al lado del tuyo con su nombre arriba
  const lobbyMates = new Map(); // casillero del grupo -> { mesh, label, key }
  const MATE_SPOTS = [[1.75, 0.35, -0.25], [-1.75, 0.35, 0.25], [3.4, 0.9, -0.45]]; // [x, atrás, giro]: el primero que se une va a tu derecha
  let lobbyCamD = 4.6, myLobbyLabel = null, myLobbyKey = '', lobbySide = 0, lobbyUp = 0, lobbyYaw = LOBBY_YAW;
  function dropMate(slot) {
    const m = lobbyMates.get(slot); if (!m) return;
    m.label.material.emissiveTexture.dispose(); m.label.material.dispose();
    removeCaster(m.mesh); m.mesh.dispose(); lobbyMates.delete(slot);
  }
  function updateLobbyMates() {
    const show = state === 'menu' && !photoCam;
    const party = show && net.on && !net.stranger ? net.players.filter((p) => p.party && p.s !== net.slot).slice(0, MATE_SPOTS.length) : [];
    for (const slot of [...lobbyMates.keys()]) if (!party.some((p) => p.s === slot)) dropMate(slot);
    const st = LOBBY_STAGE;
    party.forEach((p, i) => {
      const key = p.n + '|' + p.c + '|' + (p.s === 0 ? 1 : 0) + '|' + (p.sk || '');
      let m = lobbyMates.get(p.s);
      if (m && m.key !== key) { dropMate(p.s); m = null; }
      const [dx, dz, ry] = MATE_SPOTS[i];
      if (!m) {
        const mesh = makeSoldierMesh('amigo', ACC_COLORS[colIdx(p.c)], p.sk);
        const label = nameLabel((p.s === 0 ? '👑 ' : '') + p.n); label.parent = mesh; label.position.y = 2.15;
        m = { mesh, label, key }; lobbyMates.set(p.s, m);
        confetti(new V3(st.x + dx, st.y + 1.2, st.z + dz), 1); sfx('win');
      }
      m.mesh.setEnabled(true);
      m.mesh.position.set(st.x + dx, st.y, st.z + dz);
      m.mesh.rotation.set(0, LOBBY_YAW - 0.35 + ry + Math.sin(performance.now() / 900 + i) * 0.04, 0);
      if (!m.gun) { m.gun = gunMesh(WEAPONS[i % 2].id); m.gun.parent = m.mesh; m.gun.position.set(0.09, 1.34, 0.42); m.gun.scaling.setAll(1.05); }
    });
    // tu nombre arriba de tu soldadito, cuando estás con amigos
    const meKey = party.length && account ? (net.host ? '👑 ' : '') + account.name : '';
    if (meKey !== myLobbyKey) {
      if (myLobbyLabel) { myLobbyLabel.material.emissiveTexture.dispose(); myLobbyLabel.material.dispose(); myLobbyLabel.dispose(); myLobbyLabel = null; }
      if (meKey && P.mesh) { myLobbyLabel = nameLabel(meKey); myLobbyLabel.parent = P.mesh; myLobbyLabel.position.y = 2.15; }
      myLobbyKey = meKey;
    }
    if (myLobbyLabel) myLobbyLabel.setEnabled(show);
  }
  function updateCamera(dt) {
    updateLobbyMates();
    const mateCam = !P.alive && state !== 'menu' && specTarget();
    updateSpectUI(mateCam);
    if (mateCam) { // mirás a tu compañero (o a otro jugador) mientras esperás
      const m = mateCam, head = new V3(m.pos.x, m.pos.y + 1.6, m.pos.z);
      const off = new V3(-Math.sin(m.yaw) * 4.5, 1.6, -Math.cos(m.yaw) * 4.5);
      const t = Math.max(0.15, segWorld(head, off) - 0.08);
      camera.rotationQuaternion = null; camera.fov = 1.0;
      camera.position.set(head.x + off.x * t, head.y + off.y * t, head.z + off.z * t); camera.setTarget(head);
      vms.forEach((v) => v.setEnabled(false)); if (P.mesh) P.mesh.setEnabled(false);
      return;
    }
    if (photoCam) {
      camera.rotationQuaternion = null; camera.fov = photoCam.fov || 0.9;
      camera.position.copyFrom(photoCam.p); camera.setTarget(photoCam.t);
      vms.forEach((v) => v.setEnabled(false)); if (P.mesh) P.mesh.setEnabled(false);
      return;
    }
    if (state === 'menu') {
      // Lobby: tu soldadito quieto en el centro (y tus amigos del grupo parados a los costados)
      const st = LOBBY_STAGE, nm = lobbyMates.size;
      const want = nm === 0 ? 4.6 : nm === 1 ? 6.2 : 8;
      lobbyCamD += (want - lobbyCamD) * Math.min(1, 4 * dt);
      camera.rotationQuaternion = null; camera.fov = 0.8;
      // en el Vestuario la cámara se corre para que tu soldadito quede a la izquierda (los trajes están a la derecha)
      // (con el celular parado, los trajes van abajo y el soldadito sube)
      const vest = ui.menu.dataset.tab === 'vestuario', wide = innerWidth > innerHeight;
      lobbySide += ((vest && wide ? 1.05 : 0) - lobbySide) * Math.min(1, 6 * dt);
      lobbyUp += ((vest && !wide ? 1.1 : 0) - lobbyUp) * Math.min(1, 6 * dt);
      camera.position.set(st.x + lobbySide, st.y + 1.15 + (lobbyCamD - 4.6) * 0.08 - lobbyUp, st.z - lobbyCamD - lobbyUp * 1.5);
      camera.setTarget(new V3(st.x + lobbySide, st.y + 0.95 - lobbyUp, st.z));
      vms.forEach((v) => v.setEnabled(false));
      ensureMyMesh();
      if (P.mesh) {
        P.mesh.setEnabled(true);
        P.mesh.position.set(st.x, st.y, st.z);
        lobbyYaw += (LOBBY_YAW + (vest ? vestYaw - 0.35 : 0) - lobbyYaw) * Math.min(1, 8 * dt);
        P.mesh.rotationQuaternion = null; P.mesh.rotation.set(0, lobbyYaw, 0); P.mesh.scaling.y = 1;
        setSoldierGun(P, WEAPONS[0].id);
      }
      return;
    }
    camera.rotationQuaternion = null;
    // deslizándote la vista baja un poco más; asomado, la cabeza baja apenas
    const targetEye = (P.slideT > 0 ? P.h - 0.45 : P.crouch ? P.h - 0.25 : EYE) - Math.abs(P.lean || 0) * 0.08;
    P.eyeH += (targetEye - P.eyeH) * Math.min(1, 14 * dt);
    const sp = Math.hypot(P.vel.x, P.vel.z);
    if (P.onGround && sp > 1 && !(P.slideT > 0)) P.bobT += dt * sp * 1.5;
    let ex = P.pos.x + (P.lox || 0), ey = P.pos.y + P.eyeH + Math.sin(P.bobT * 2) * 0.035 * Math.min(1, sp / 6), ez = P.pos.z + (P.loz || 0);
    if (!P.alive && !thirdPerson()) ey = P.pos.y + 0.5;
    if (shake > 0) { ex += rand(-shake, shake) * 0.3; ey += rand(-shake, shake) * 0.3; shake = Math.max(0, shake - dt); }
    camBack = 0;
    if (thirdPerson()) {
      // Cámara más lejos: detrás y un poco a la derecha del soldadito, sin atravesar paredes
      const f = forwardVec(), right = new V3(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
      const head = new V3(ex, ey, ez);
      const off = f.scale(-3.3).add(right.scale(0.75)).add(new V3(0, 0.45, 0));
      const t = Math.max(0.12, segWorld(head, off) - 0.08);
      ex += off.x * t; ey += off.y * t; ez += off.z * t;
      camBack = off.length() * t;
    }
    camera.position.set(ex, ey, ez);
    // la cámara se inclina hacia el lado al que te asomás (y un poquito al deslizarte)
    camRoll += ((thirdPerson() ? 0 : -(P.lean || 0) * 0.2) + (P.slideT > 0 && !thirdPerson() ? 0.06 : 0) - camRoll) * Math.min(1, 12 * dt);
    camera.rotation.set(P.pitch, P.yaw, P.alive || thirdPerson() ? camRoll : 0.5);
    const def0 = curDef();
    if (thirdPerson()) ensureMyMesh();
    if (P.mesh) {
      P.mesh.setEnabled(thirdPerson() && (P.alive || P.deathT > 1.4));
      setSoldierGun(P, def0.id);
      P.mesh.position.copyFrom(P.pos);
      P.mesh.rotation.set(P.alive ? 0 : -Math.min(1, (3 - P.deathT) / 0.35) * Math.PI / 2, P.yaw, P.alive ? -(P.lean || 0) * 0.22 : 0);
      P.mesh.scaling.y = P.h / H;
    }
    const def = curDef();
    const fovT = aimDown ? (def.zoom ? 0.5 : 0.95) : 1.15;
    camera.fov += (fovT - camera.fov) * Math.min(1, 12 * dt);
    // arma
    vms.forEach((v) => v.setEnabled(!thirdPerson() && v.wid === def.id && P.alive && !(aimDown && def.zoom && camera.fov < 0.7)));
    vmKick = Math.max(0, vmKick - dt * 8); vmSwap = Math.max(0, vmSwap - dt * 5);
    const reloadDip = P.reloadT > 0 ? Math.sin(Math.min(1, 1 - P.reloadT / (def.reload * P.cls.reloadMul)) * Math.PI) : 0;
    vmRoot.position.set(
      (aimDown ? 0.0 : 0.2) + Math.sin(P.bobT) * 0.012 * Math.min(1, sp / 6),
      (aimDown ? -0.12 : -0.2) - Math.abs(Math.cos(P.bobT)) * 0.012 * Math.min(1, sp / 6) - vmSwap * 0.3 - reloadDip * 0.18,
      0.42 - vmKick * 0.06
    );
    vmRoot.rotation.set(-vmKick * 0.12 + reloadDip * 0.6, 0, 0);
    // cruz de la mira
    const spreadPx = 6 + (Math.hypot(P.vel.x, P.vel.z) > 1 ? 6 : 0) + (P.onGround ? 0 : 8) + vmKick * 6 - (aimDown ? 3 : 0);
    hud.cross.style.setProperty('--s', spreadPx + 'px');
  }

  // ------------------------------------------------------------------
  // Estados: menú, jugando, pausa, fin
  // ------------------------------------------------------------------
  const ui = { menu: $('menu'), pause: $('pause'), over: $('over'), hud: $('hud'), touch: touchLayer, rotate: $('rotate') };
  let chosenClass = CLASSES[cfg.cls] ? cfg.cls : 'fusilero', chosenDiff = DIFFS[cfg.diff] ? cfg.diff : 'normal';
  const choose = (wrap, attr, cb) => wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('button'); if (!btn) return;
    [...wrap.children].forEach((b) => b.classList.toggle('sel', b === btn)); cb(btn.dataset[attr]);
  });
  const markSel = (wrap, attr, v) => [...wrap.children].forEach((b) => b.classList.toggle('sel', b.dataset[attr] === v));
  markSel($('classChoices'), 'class', chosenClass); markSel($('diffChoices'), 'diff', chosenDiff);
  choose($('classChoices'), 'class', (v) => { chosenClass = cfg.cls = v; saveCfg(); });
  choose($('diffChoices'), 'diff', (v) => { chosenDiff = cfg.diff = v; saveCfg(); });
  // Pestañas del lobby: Inicio, Pase, Vestuario, Tienda, Misiones
  const TAB_IDS = { inicio: 'tabInicio', pase: 'tabPase', vestuario: 'tabVest', tienda: 'tabTienda', misiones: 'tabMisiones' };
  function showTab(name) {
    ui.menu.dataset.tab = name;
    [...$('tabs').children].forEach((b) => b.classList.toggle('sel', b.dataset.tab === name));
    for (const k in TAB_IDS) $(TAB_IDS[k]).classList.toggle('hidden', k !== name);
    if (name === 'pase') renderPass();
    if (name === 'vestuario') renderVest(); else { vestPreview = null; vestYaw = 0; }
  }
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { initAudio(); sfx('swap'); showTab(b.dataset.tab); } });

  // Arranca una partida. Sin nadie más es contra bots; si eres el host de una partida online,
  // los lugares de los otros jugadores se les quitan a bots y después se les avisa a todos.
  const myHex = () => (mode === 'teams' && state !== 'menu' ? TEAM_HEX[P.team] : mode === 'pvp' ? PVP_COLORS[P.team] : '#5aa2ff');
  function paintMyColor() { ensureMyMesh(); }
  function startWeapons() {
    if (mode === 'ffa') return [{ def: PISTOL, ammo: PISTOL.mag }];
    if (mode === 'pvp') return LOADOUTS[RD.lo].guns.map((id) => { const def = gunDef(id); return { def, ammo: def.mag }; });
    return WEAPONS.map((def) => ({ def, ammo: def.mag }));
  }
  function startMatch() {
    initAudio();
    diff = DIFFS[chosenDiff];
    mode = cfg.mode === 'ffa' ? 'ffa' : cfg.mode === 'pvp' ? 'pvp' : 'teams';
    sqN = mode === 'ffa' ? SQUADS[cfg.squad] || 1 : 1; duo = sqN > 1;
    pvpKind = cfg.pvp === '2v2' ? '2v2' : '3';
    setMap(mode === 'ffa' ? (['plaza', 'casa', 'barrio'].includes(cfg.map) ? cfg.map : 'plaza') : mode === 'pvp' ? 'cubos' : 'jardin');
    P.cls = mode === 'pvp' ? CLASSES.fusilero : CLASSES[chosenClass]; P.maxHp = P.cls.hp;
    Object.assign(RD, { n: 0, lo: 0, wins: [0, 0, 0], phase: 'fight', t: ROUND_TIME });
    P.weapons = startWeapons(); P.wi = 0; buildSlots(); clearPickups();
    createBots();
    if (NM) adoptHumans(); // online: los otros jugadores ocupan el lugar de algunos bots
    soldiers.forEach((s, i) => { s.nid = i; });
    setupScoreHud();
    score.fill(0);
    projectiles.forEach((p) => giveMesh(p.key, p.mesh)); projectiles.length = 0;
    grenades.forEach((g) => giveMesh(g.key, g.mesh)); grenades.length = 0;
    soldiers.forEach((s) => { s.kills = 0; s.deaths = 0; s.alive = false; s.revives = duo ? 1 : 0; s.outSent = false; s.gone = false; });
    P.place = null; P.outT = null; P.waiting = false; P.spect = false; clearTags(); stormInit();
    soldiers.forEach((s) => respawn(s));
    if (mode === 'pvp') roundStart(true);
    P.wi = 0; P.crouchToggle = false; $('bCrouch').classList.remove('on'); setLeanTouch(0);
    hud.feed.innerHTML = '';
    resetBoxes();
    setupPickups();
    gameTime = 0; P.nextShot = 0; P.reloadT = 0; lastHudKey = ''; killerName = null; netLastHp = P.hp;
    $('pauseNote').classList.toggle('hidden', !NM);
    $('pauseNote').textContent = isHostNet() ? 'Online la partida sigue mientras estás en pausa. Si sales, se termina para todos.' : 'Online la partida sigue mientras estás en pausa.';
    resume();
    paintMyColor();
    if (NM) hostSendStart();
    startBanner();
  }
  function startBanner() {
    if (mode === 'ffa') showBanner('🪂 ¡A ' + (curMap.id === 'casa' ? 'LA CASA' : curMap.id === 'barrio' ? 'EL BARRIO' : 'LA PLAZA') + '! Agarra armas del piso');
    else if (mode === 'pvp') showBanner('🧊 RONDA 1 · ' + LOADOUTS[RD.lo].name.toUpperCase());
    else if (NM) showBanner('¡TU EQUIPO ES EL ' + TEAM_NAME[P.team].toUpperCase() + '!');
  }
  function resume() {
    state = 'playing';
    ui.menu.classList.add('hidden'); ui.pause.classList.add('hidden'); ui.over.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    document.body.classList.add('playing');
    if (touchMode) {
      ui.touch.classList.remove('hidden');
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
    } else { wantsLock = true; requestLock(); }
    checkRotate();
    updateHud(true);
  }
  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused'; mouseDown = false; aimDown = false; mouseMask = 0;
    for (const k in keys) keys[k] = false;
    ui.pause.classList.remove('hidden'); ui.touch.classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function toMenu() {
    if (NM) leaveNetMatch(); // online: avisa que te fuiste (si eres el host, se termina para todos)
    NM = null;
    state = 'menu';
    ui.pause.classList.add('hidden'); ui.over.classList.add('hidden'); ui.hud.classList.add('hidden'); ui.touch.classList.add('hidden');
    ui.menu.classList.remove('hidden'); document.body.classList.remove('playing');
    setMap('jardin'); clearPickups(); clearTags(); mode = 'teams'; storm.on = false; if (stormWall) { stormWall.setEnabled(false); stormNext.setEnabled(false); } hud.stormfx.classList.remove('on');
    projectiles.forEach((p) => giveMesh(p.key, p.mesh)); projectiles.length = 0;
    grenades.forEach((g) => giveMesh(g.key, g.mesh)); grenades.length = 0;
    disposeOthers();
    P.team = 0; P.mates = []; P.alive = true; P.spect = false; paintMyColor();
    document.body.classList.remove('pvp'); $('pauseNote').classList.add('hidden');
    showTab('inicio');
    checkRotate();
    refreshLobby();
  }
  // Fin de la partida: el que manda (tú solo, o el host online) arma el resultado y se lo pasa a todos
  function endMatch() {
    if (isClient()) return;
    const res = { mode };
    if (mode === 'ffa') { const a = soldiers.find((s) => s.alive); res.w = a && teamsAlive() <= 1 ? a.team : -1; }
    else if (mode === 'pvp') { res.rw = RD.wins.slice(); res.w = res.rw.indexOf(Math.max(...res.rw)); }
    else { res.sc = score.slice(); res.w = res.sc.indexOf(Math.max(...res.sc)); }
    if (isHostNet()) hostBroadcast({ t: 'end', ...res });
    showResult(res);
  }
  function pvpTeamName(t) {
    if (pvpKind === '2v2') return ['Azul', 'Rojo'][t] || '';
    if (t === P.team) return 'Tú';
    const s = soldiers.find((o) => o.team === t);
    return s ? s.name : '';
  }
  function showResult(res) {
    if (state === 'over') return;
    state = 'over'; if (NM) NM.ended = true;
    const won = res.w === P.team;
    let title, color, stats;
    if (mode === 'ffa') {
      title = won ? (duo ? ({ 2: '¡GANÓ TU DÚO!', 3: '¡GANÓ TU TRÍO!', 4: '¡GANÓ TU ESCUADRÓN!' })[sqN] : '¡GANASTE LA BATALLA CAMPAL!') : `Quedaste ${P.place || 2}º de ${teamCount()}${duo ? ({ 2: ' dúos', 3: ' tríos', 4: ' escuadrones' })[sqN] : ''}`;
      color = won ? '#e0a800' : '#3a86ff';
      stats = `Mapa: <b>${curMap.name}</b> · ${SQ_NAME[sqN]} · Tus eliminaciones: <b>${P.kills}</b>` + (won ? (duo ? '<br>¡Tu equipo fue el último en pie!' : '<br>¡Fuiste el último soldadito en pie!') : killerName ? `<br>Te eliminó <b>${escName(killerName)}</b>` : '');
    } else if (mode === 'pvp') {
      const wins = res.rw || RD.wins, n = pvpKind === '2v2' ? 2 : 3;
      title = won ? (pvpKind === '2v2' ? '¡GANÓ TU EQUIPO!' : '¡GANASTE!') : '¡Ganó ' + escName(pvpTeamName(res.w)) + '!';
      color = won ? '#e0a800' : PVP_COLORS[res.w] || '#3a86ff';
      stats = 'Rondas ganadas: ' + [...Array(n).keys()].map((t) => `<b style="color:${PVP_COLORS[t]}">${escName(pvpTeamName(t))}</b> ${wins[t] || 0}`).join(' · ') + `<br>Tus eliminaciones: <b>${P.kills}</b> · Veces que caíste: <b>${P.deaths}</b>`;
    } else {
      const sc = res.sc || score, w = res.w >= 0 ? res.w : 0;
      title = won ? '¡VICTORIA ' + TEAM_NAME[P.team].toUpperCase() + '!' : 'Ganó el equipo ' + TEAM_NAME[w];
      color = TEAM_HEX[w];
      const order = TEAM_NAME.map((n, t) => t).sort((a, b) => sc[b] - sc[a]);
      stats = order.map((t, i) => `${i + 1}º <b style="color:${TEAM_HEX[t]}">${TEAM_NAME[t]}${t === P.team ? ' (tú)' : ''}</b> ${sc[t]}`).join(' · ') +
        `<br>Tus eliminaciones: <b>${P.kills}</b> · Veces que caíste: <b>${P.deaths}</b>`;
    }
    if (res.alone) stats = 'El que armó la partida se fue.<br>' + stats;
    $('overTitle').textContent = title; $('overTitle').style.color = color;
    $('overStats').innerHTML = stats;
    accAddGame(won, P.kills);
    const xp = matchXp(won, P.kills), pr = passAddXp(xp);
    stats += `<br><span class="xpLine">⭐ +${xp} XP del pase · Nivel <b>${pr.after}</b>${pr.after > pr.before ? ' · ¡Subiste de nivel!' : ''}</span>`;
    $('overStats').innerHTML = stats;
    if (pr.got.length) setTimeout(() => rewardsToast(pr.got), 600);
    overButtons();
    ui.over.classList.remove('hidden'); ui.touch.classList.add('hidden'); ui.pause.classList.add('hidden');
    sfx(won ? 'win' : 'lose');
    if (won) for (let i = 0; i < 4; i++) confetti(new V3(P.pos.x + rand(-3, 3), P.pos.y + 3, P.pos.z + rand(-3, 3)), 2);
    if (document.pointerLockElement) document.exitPointerLock();
    wantsLock = false; mouseDown = false;
  }
  function checkRotate() {
    ui.rotate.classList.toggle('hidden', !(touchMode && state === 'playing' && innerHeight > innerWidth));
  }
  // Elegir modo (arriba de INICIAR) y, para la Batalla campal, la ventana de mapas
  if (cfg.mode !== 'ffa' && cfg.mode !== 'pvp') cfg.mode = 'teams';
  if (!['plaza', 'casa', 'barrio'].includes(cfg.map)) cfg.map = 'plaza';
  if (!SQUADS[cfg.squad]) cfg.squad = 'solo';
  if (cfg.pvp !== '2v2') cfg.pvp = '3';
  function showModePick() {
    document.querySelectorAll('.modeCard').forEach((b) => b.classList.toggle('sel', b.dataset.mode === cfg.mode));
    $('armyImg').src = cfg.mode === 'ffa' ? 'img/mapa-' + cfg.map + '.jpg' : cfg.mode === 'pvp' ? 'img/modo-pvp.jpg' : 'img/modo-equipos.jpg';
    $('armySub').textContent = cfg.mode === 'ffa' ? 'Batalla campal · ' + MAPS[cfg.map].name : cfg.mode === 'pvp' ? 'PvP · ' + (cfg.pvp === '2v2' ? '2 vs 2' : '1 vs 1 vs 1') : 'Por equipos · Jardín';
    document.querySelectorAll('.mapCard').forEach((b) => b.classList.toggle('sel', b.dataset.map === cfg.map));
    $('ffaImg').src = 'img/mapa-' + cfg.map + '.jpg';
    $('ffaSub').textContent = cfg.mode === 'ffa' ? MAPS[cfg.map].name + ' · ' + SQ_NAME[SQUADS[cfg.squad]] : '50 jugadores · tormenta';
    $('pvpSub').textContent = (cfg.pvp === '2v2' ? '2 vs 2' : '1 vs 1 vs 1') + ' · por rondas';
    document.querySelectorAll('#squadPick button').forEach((b) => b.classList.toggle('sel', b.dataset.squad === cfg.squad));
    document.querySelectorAll('#pvpKinds button').forEach((b) => b.classList.toggle('sel', b.dataset.pvp === cfg.pvp));
  }
  // En el grupo de un amigo, el modo lo elige el líder
  const modeLocked = () => net.on && !net.host;
  // Un solo botón "Modos Army": al apretarlo se abre la ventana con todos los modos y mapas
  $('modePick').addEventListener('click', () => {
    initAudio(); sfx('swap');
    if (modeLocked()) { toast('👑 El modo lo elige el líder del grupo'); return; }
    showModePick(); $('armyModes').classList.remove('hidden');
  });
  $('armyModes').addEventListener('click', (e) => {
    if (e.target.id === 'armyBack' || e.target === $('armyModes')) { $('armyModes').classList.add('hidden'); return; }
    const b = e.target.closest('.modeCard'); if (!b) return;
    sfx('swap');
    if (modeLocked()) { toast('👑 El modo lo elige el líder del grupo'); $('armyModes').classList.add('hidden'); return; }
    $('armyModes').classList.add('hidden');
    if (b.dataset.mode === 'ffa') { showModePick(); $('mapPick').classList.remove('hidden'); return; }
    if (b.dataset.mode === 'pvp') { showModePick(); $('pvpPick').classList.remove('hidden'); return; }
    cfg.mode = 'teams'; saveCfg(); showModePick(); modeChanged();
  });
  $('mapPick').addEventListener('click', (e) => {
    const sq = e.target.closest('#squadPick button');
    if (sq) { sfx('swap'); cfg.squad = sq.dataset.squad; saveCfg(); showModePick(); return; }
    const b = e.target.closest('.mapCard');
    if (b) { sfx('swap'); cfg.mode = 'ffa'; cfg.map = b.dataset.map; saveCfg(); showModePick(); $('mapPick').classList.add('hidden'); modeChanged(); return; }
    if (e.target.id === 'mapBack' || e.target === $('mapPick')) { $('mapPick').classList.add('hidden'); $('armyModes').classList.remove('hidden'); }
  });
  $('pvpPick').addEventListener('click', (e) => {
    const b = e.target.closest('#pvpKinds button');
    if (b) { sfx('swap'); cfg.mode = 'pvp'; cfg.pvp = b.dataset.pvp; saveCfg(); showModePick(); $('pvpPick').classList.add('hidden'); modeChanged(); return; }
    if (e.target.id === 'pvpBack' || e.target === $('pvpPick')) { $('pvpPick').classList.add('hidden'); $('armyModes').classList.remove('hidden'); }
  });
  showModePick();
  // ------------------------------------------------------------------
  // Cuenta del jugador (por ahora solo de invitado, guardada en este aparato).
  // Tiene un ID de 10 números para compartir: más adelante sirve para agregar amigos y jugar online.
  // ------------------------------------------------------------------
  const ACC_KEY = 'plasticArmy.account.v1';
  const AVATARS = ['🧸', '🦖', '🚀', '🤖', '🐸', '🦊', '🐼', '⭐'];
  const BASE_AV = AVATARS.length; // estos 8 son de todos; los que siguen se ganan en el Pase de Navidad
  AVATARS.push('🍪', '🎄', '🔔', '🧝', '❄️', '⛄', '🎁', '🥁', '🦌', '🎅');
  const ACC_COLORS = ['#3a86ff', '#ef233c', '#2fb344', '#ffbe0b', '#9b5de5', '#ff6fb5', '#00bbf9', '#fb8500'];
  // Filtro de nombres (para todas las edades). Se compara sin tildes, sin letras repetidas y pasando 4→a, 3→e, 0→o, etc.
  const BAD_PARTS = ['pelotud', 'bolud', 'forro', 'conchetu', 'concha', 'verga', 'mierda', 'trolo', 'garch', 'chupala', 'chupame', 'pajer', 'pendej', 'gilipol', 'cabron', 'marica',
    'hijodeput', 'putit', 'putaso', 'putazo', 'puton', 'cagon', 'ortiv', 'sorete', 'mogol', 'retrasad', 'imbecil', 'estupid', 'idiota', 'tarad', 'fuck', 'shit', 'bitch', 'pussy', 'nigg', 'nazi',
    'hitler', 'porno', 'cocain', 'droga', 'matate', 'suicid', 'violad', 'admin', 'moderador', 'dybau'];
  const BAD_WORDS = ['puta', 'puto', 'putas', 'putos', 'pt', 'ctm', 'hdp', 'lpm', 'lpmqlp', 'culo', 'culos', 'pija', 'pene', 'teta', 'tetas', 'coger', 'cogi', 'sex', 'sexo', 'gil', 'gila', 'tonto', 'tonta',
    'boba', 'bobo', 'dick', 'cock', 'ass', 'kys', 'staff', 'tu', 'yo'];
  const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i' };
  function nameProblem(raw) {
    const n = String(raw || '').replace(/\s+/g, ' ').trim();
    if (n.length < 3) return 'Tu nombre tiene que tener por lo menos 3 letras.';
    if (n.length > 14) return 'Tu nombre puede tener hasta 14 letras.';
    if (!/^[\p{L}\p{N} _.\-]+$/u.test(n)) return 'Usa solo letras, números, espacios, _ o -.';
    if (!/\p{L}/u.test(n)) return 'Tu nombre tiene que tener alguna letra.';
    if (/\d{6,}/.test(n)) return 'No pongas números largos (como un teléfono). ¡Cuida tus datos!';
    const base = n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[0-9@$!]/g, (c) => LEET[c] || c).replace(/(.)\1+/g, '$1');
    const joined = base.replace(/[^a-zñ]/g, ''), words = base.split(/[^a-zñ]+/).filter(Boolean);
    if (BAD_PARTS.some((w) => joined.includes(w)) || words.some((w) => BAD_WORDS.includes(w)) || BAD_WORDS.includes(joined)) return 'Ese nombre no se puede usar. ¡Elige otro más copado!';
    return '';
  }
  const tidyName = (n) => String(n || '').replace(/\s+/g, ' ').trim();
  function newPlayerId() {
    const d = new Uint32Array(3);
    try { crypto.getRandomValues(d); } catch (e) { for (let i = 0; i < 3; i++) d[i] = (Math.random() * 4294967296) >>> 0; }
    return String(1 + (d[0] % 9)) + String(d[1] % 100000).padStart(5, '0') + String(d[2] % 10000).padStart(4, '0');
  }
  let account = (() => {
    try {
      const a = JSON.parse(localStorage.getItem(ACC_KEY) || 'null');
      if (a && /^\d{10}$/.test(a.id) && !nameProblem(a.name)) {
        a.av = clamp(+a.av | 0, 0, AVATARS.length - 1); a.col = clamp(+a.col | 0, 0, ACC_COLORS.length - 1);
        a.stats = Object.assign({ games: 0, wins: 0, kills: 0 }, a.stats); if (!Array.isArray(a.friends)) a.friends = [];
        return a;
      }
    } catch (e) { /* sin cuenta */ }
    return null;
  })();
  function saveAccount() { try { localStorage.setItem(ACC_KEY, JSON.stringify(account)); } catch (e) { /* sin guardado */ } }
  const accUI = { box: $('account'), name: $('accName'), msg: $('accMsg'), avs: $('accAvs'), cols: $('accCols'), big: $('accBig') };
  let accDraft = { av: 0, col: 0 }, accEditing = false, afterAccount = null;
  function renderAvPick() { // solo los avatares que tienes (los de Navidad aparecen cuando los ganas en el pase)
    accUI.avs.innerHTML = AVATARS.map((a, i) => (avOwned(i) ? `<button data-i="${i}" aria-label="Avatar ${i + 1}">${a}</button>` : '')).join('');
  }
  accUI.cols.innerHTML = ACC_COLORS.map((c, i) => `<button data-i="${i}" style="background:${c}" aria-label="Color ${i + 1}"></button>`).join('');
  function paintAccDraft() {
    accUI.big.textContent = AVATARS[accDraft.av]; accUI.big.style.background = ACC_COLORS[accDraft.col];
    [...accUI.avs.children].forEach((b) => { const on = +b.dataset.i === accDraft.av; b.classList.toggle('sel', on); b.style.borderColor = on ? ACC_COLORS[accDraft.col] : ''; });
    [...accUI.cols.children].forEach((b, i) => b.classList.toggle('sel', i === accDraft.col));
  }
  function randomName() {
    for (let k = 0; k < 30; k++) { const n = pick(BOT_RANKS) + ' ' + pick(BOT_NOUNS); if (n.length <= 14 && !nameProblem(n)) return n; }
    return 'Soldadito ' + ((Math.random() * 900 + 100) | 0);
  }
  function openAccount(edit) {
    accEditing = !!edit && !!account;
    accDraft = accEditing ? { av: account.av, col: account.col } : { av: (Math.random() * BASE_AV) | 0, col: (Math.random() * ACC_COLORS.length) | 0 };
    renderAvPick();
    accUI.name.value = accEditing ? account.name : (cfg.name && !nameProblem(cfg.name) && cfg.name !== 'Soldadito' ? cfg.name : '');
    accUI.msg.textContent = '';
    $('accGo').textContent = accEditing ? 'GUARDAR' : 'JUGAR COMO INVITADO';
    $('accCancel').classList.toggle('hidden', !accEditing);
    $('accNote').classList.toggle('hidden', accEditing);
    accUI.box.querySelector('h2').textContent = accEditing ? 'Editar perfil' : '¡Crea tu soldadito!';
    paintAccDraft();
    accUI.box.classList.remove('hidden'); document.body.classList.add('account-open');
  }
  function closeAccount() { accUI.box.classList.add('hidden'); document.body.classList.remove('account-open'); }
  function submitAccount() {
    initAudio();
    const name = tidyName(accUI.name.value), bad = nameProblem(name);
    if (bad) { accUI.msg.textContent = bad; sfx('swap'); accUI.name.focus(); return; }
    if (!account) account = { v: 1, id: newPlayerId(), guest: true, created: Date.now(), friends: [], stats: { games: 0, wins: 0, kills: 0 } };
    Object.assign(account, { name, av: accDraft.av, col: accDraft.col });
    cfg.name = name; saveCfg(); saveAccount(); startPresence();
    net.name = name;
    closeAccount(); paintMe(); sfx('kill');
    if (accEditing) openProfile();
    else showBanner('¡BIENVENIDO, ' + name.toUpperCase() + '!');
    accEditing = false;
    const go = afterAccount; afterAccount = null; if (go) go();
  }
  accUI.avs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { initAudio(); sfx('swap'); accDraft.av = +b.dataset.i; paintAccDraft(); } });
  accUI.cols.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { initAudio(); sfx('swap'); accDraft.col = +b.dataset.i; paintAccDraft(); } });
  $('accDice').addEventListener('click', () => { initAudio(); sfx('swap'); accUI.name.value = randomName(); accUI.msg.textContent = ''; });
  accUI.name.addEventListener('input', () => { accUI.msg.textContent = ''; });
  accUI.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAccount(); });
  $('accGo').addEventListener('click', submitAccount);
  $('accCancel').addEventListener('click', () => { closeAccount(); accEditing = false; openProfile(); });
  // Chip con tu avatar arriba a la izquierda del lobby, y la ventana de perfil
  function paintMe() {
    if (!account) return;
    $('meAv').textContent = AVATARS[account.av]; $('meAv').style.background = ACC_COLORS[account.col];
    $('meName').textContent = account.name; $('meId').textContent = 'ID ' + account.id;
  }
  function openProfile() {
    if (!account) return;
    $('profAv').textContent = AVATARS[account.av]; $('profAv').style.background = ACC_COLORS[account.col];
    $('profCard').style.borderColor = ACC_COLORS[account.col];
    $('profName').textContent = account.name; $('profId').textContent = account.id; $('profCopy').textContent = '📋 Copiar';
    const st = account.stats;
    $('profStats').innerHTML = `<div><b>${st.games}</b>Partidas</div><div><b>${st.wins}</b>Victorias</div><div><b>${st.kills}</b>Eliminaciones</div>`;
    $('profile').classList.remove('hidden'); document.body.classList.add('account-open');
  }
  function closeProfile() { $('profile').classList.add('hidden'); document.body.classList.remove('account-open'); }
  $('meChip').addEventListener('click', () => { initAudio(); sfx('swap'); openProfile(); });
  $('profDone').addEventListener('click', closeProfile);
  $('profile').addEventListener('click', (e) => { if (e.target === $('profile')) closeProfile(); });
  $('profEdit').addEventListener('click', () => { closeProfile(); openAccount(true); });
  $('profCopy').addEventListener('click', async () => {
    const t = account.id;
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { /* sin portapapeles */ }
    $('profCopy').textContent = ok ? '✔ Copiado' : t;
  });
  function accAddGame(won, kills) {
    if (!account) return;
    account.stats.games++; if (won) account.stats.wins++; account.stats.kills += Math.max(0, +kills | 0);
    saveAccount();
  }
  // ------------------------------------------------------------------
  // Chapitas, Vestuario y Pase de temporada. Una sola moneda: las chapitas. Todo se guarda en este aparato,
  // igual que la cuenta de invitado.
  // El pase tiene 50 niveles en 5 partes de 10, y cada parte termina con un traje. Es uno solo, mezclado:
  // algunos premios son gratis para todos y otros son del pase comprado (si lo compras, te llevas también
  // los que ya pasaste). Gratis se juntan 300 chapitas; con el pase, 1100 en total (y el pase cuesta 1000).
  // ------------------------------------------------------------------
  const INV_KEY = 'plasticArmy.inv.v1';
  const SEASON = { id: 'navidad1', name: 'Temporada 1: Navidad', price: 1000, xpLevel: 400, levels: 50 };
  const PASS = (() => {
    const skins = ['jengibre', 'duende', 'nieve', 'cascanueces', 'papanoel'], L = [null];
    for (let part = 0; part < 5; part++) {
      for (let pos = 1; pos <= 10; pos++) {
        if (pos === 10) L.push({ k: 'skin', id: skins[part], paid: part > 0 }); // el primero (Jengibre) es gratis
        else if (pos === 5) L.push({ k: 'av', i: BASE_AV + part * 2, paid: false });
        else if (pos === 8) L.push({ k: 'av', i: BASE_AV + part * 2 + 1, paid: true });
        else if (pos === 2 || pos === 6 || pos === 9) L.push({ k: 'ch', n: 20, paid: false }); // 3 x 20 x 5 = 300 gratis
        else L.push({ k: 'ch', n: 40, paid: true }); // 4 x 40 x 5 = 800 más con el pase
      }
    }
    return L; // PASS[nivel]
  })();
  const SKIN_LEVEL = {}; PASS.forEach((r, l) => { if (r && r.k === 'skin') SKIN_LEVEL[r.id] = l; });
  let inv = (() => {
    const d = { ch: 0, skins: [], avs: [], skin: '', pass: { s: SEASON.id, xp: 0, prem: false, got: 0, gotP: 0 } };
    try {
      const v = JSON.parse(localStorage.getItem(INV_KEY) || 'null');
      if (v && typeof v === 'object') {
        d.ch = Math.max(0, +v.ch | 0);
        d.skins = Array.isArray(v.skins) ? v.skins.filter((k) => SKINS[k]) : [];
        d.avs = Array.isArray(v.avs) ? v.avs.map((i) => +i | 0).filter((i) => i >= BASE_AV && i < AVATARS.length) : [];
        d.skin = SKINS[v.skin] && d.skins.includes(v.skin) ? v.skin : '';
        const ps = v.pass;
        if (ps && ps.s === SEASON.id) d.pass = { s: SEASON.id, xp: Math.max(0, +ps.xp | 0), prem: !!ps.prem, got: clamp(+ps.got | 0, 0, 50), gotP: clamp(+ps.gotP | 0, 0, 50) };
      }
    } catch (e) { /* sin guardado */ }
    return d;
  })();
  function saveInv() { try { localStorage.setItem(INV_KEY, JSON.stringify(inv)); } catch (e) { /* sin guardado */ } }
  function avOwned(i) { return i < BASE_AV || inv.avs.includes(i); }
  const skinOwned = (id) => !id || inv.skins.includes(id);
  const passLevel = () => Math.min(SEASON.levels, 1 + Math.floor(inv.pass.xp / SEASON.xpLevel));
  const capSvg = '<svg class="cap" viewBox="0 0 24 24" aria-hidden="true"><path fill="#c9a227" d="M12 1l1.6 1.9 2.4-.8.6 2.4 2.5.4-.4 2.5 2.2 1.2-1.2 2.2 1.2 2.2-2.2 1.2.4 2.5-2.5.4-.6 2.4-2.4-.8L12 23l-1.6-1.9-2.4.8-.6-2.4-2.5-.4.4-2.5-2.2-1.2 1.2-2.2-1.2-2.2 2.2-1.2-.4-2.5 2.5-.4.6-2.4 2.4.8z"/><circle cx="12" cy="12" r="6.6" fill="#ffd23f"/><circle cx="12" cy="12" r="4.4" fill="none" stroke="#e0a800" stroke-width="1.2"/></svg>';
  function rewardInfo(r) {
    if (r.k === 'ch') return { icon: capSvg, big: r.n, name: r.n + ' chapitas' };
    if (r.k === 'av') return { icon: AVATARS[r.i], big: '', name: 'Avatar ' + AVATARS[r.i] };
    const sk = SKINS[r.id]; return { icon: sk.icon, big: '', name: 'Traje: ' + sk.name };
  }
  function giveReward(r) {
    if (r.k === 'ch') inv.ch += r.n;
    else if (r.k === 'av') { if (!inv.avs.includes(r.i)) inv.avs.push(r.i); }
    else if (!inv.skins.includes(r.id)) inv.skins.push(r.id);
  }
  // Entrega los premios de los niveles a los que llegaste (los del pase comprado, solo si lo tienes)
  function grantPass() {
    const lvl = passLevel(), out = [];
    for (let l = inv.pass.got + 1; l <= lvl; l++) if (!PASS[l].paid) { giveReward(PASS[l]); out.push(PASS[l]); }
    inv.pass.got = Math.max(inv.pass.got, lvl);
    if (inv.pass.prem) {
      for (let l = inv.pass.gotP + 1; l <= lvl; l++) if (PASS[l].paid) { giveReward(PASS[l]); out.push(PASS[l]); }
      inv.pass.gotP = Math.max(inv.pass.gotP, lvl);
    }
    return out;
  }
  function rewardsToast(list) {
    if (!list.length) return;
    const ch = list.filter((r) => r.k === 'ch').reduce((a, r) => a + r.n, 0), other = list.filter((r) => r.k !== 'ch').map((r) => rewardInfo(r).name);
    toast('🎁 Ganaste: ' + [ch ? '<b>' + ch + '</b> chapitas' : '', ...other.map((n) => '<b>' + n + '</b>')].filter(Boolean).join(', '));
  }
  // Experiencia por partida: 100 por jugar, 20 por cada eliminación y 150 más si ganas
  const matchXp = (won, kills) => 100 + 20 * Math.min(30, Math.max(0, kills | 0)) + (won ? 150 : 0);
  function passAddXp(n) {
    const before = passLevel();
    inv.pass.xp += n;
    const got = grantPass(); saveInv(); paintChapitas();
    return { before, after: passLevel(), got };
  }
  function buyPass() {
    if (inv.pass.prem) return;
    if (inv.ch < SEASON.price) { sfx('swap'); toast('Te faltan <b>' + (SEASON.price - inv.ch) + '</b> chapitas para comprar el pase'); return; }
    inv.ch -= SEASON.price; inv.pass.prem = true;
    const got = grantPass(); saveInv();
    sfx('win'); toast('🎄 ¡Compraste el <b>Pase de Navidad</b>! Ya puedes ganar todos los premios.');
    rewardsToast(got); paintChapitas(); renderPass(); renderVest();
  }
  function paintChapitas() { $('chapN').textContent = inv.ch.toLocaleString('es'); }

  // --- Pestaña Pase ---
  let passFocus = true; // la primera vez que abres el pase, se mueve hasta tu nivel
  function renderPass() {
    const lvl = passLevel(), max = lvl >= SEASON.levels, prem = inv.pass.prem;
    $('passLvl').textContent = lvl;
    const into = inv.pass.xp - (lvl - 1) * SEASON.xpLevel;
    $('passXpFill').style.width = (max ? 100 : Math.min(100, into / SEASON.xpLevel * 100)) + '%';
    $('passXpTxt').textContent = max ? '¡Nivel máximo!' : into + ' / ' + SEASON.xpLevel + ' XP';
    const buy = $('passBuy');
    buy.classList.toggle('owned', prem);
    buy.innerHTML = prem ? '✔ Pase comprado' : 'COMPRAR PASE<span>' + capSvg + ' ' + SEASON.price.toLocaleString('es') + '</span>';
    let html = '';
    for (let part = 0; part < 5; part++) {
      const top = PASS[part * 10 + 10], sk = SKINS[top.id];
      html += `<div class="passPart"><div class="ppHead">Parte ${part + 1} <small>Niveles ${part * 10 + 1}-${part * 10 + 10}</small></div>`;
      html += `<button class="ppSkin${top.paid ? ' paid' : ''}" data-skin="${sk.id}"><span class="ppIcon">${sk.icon}</span><span class="ppName">${sk.name}<small>Nivel ${part * 10 + 10} · ${top.paid ? 'Pase' : 'Gratis'} · 👁 Ver</small></span></button><div class="ppGrid">`;
      for (let l = part * 10 + 1; l <= part * 10 + 10; l++) {
        const r = PASS[l], info = rewardInfo(r), reached = l <= lvl, have = reached && (!r.paid || prem);
        const cls = ['cell', r.paid ? 'paid' : 'free', have ? 'have' : reached ? 'locked' : 'later', l === lvl ? 'cur' : ''].join(' ');
        html += `<div class="${cls}" title="${info.name}"${r.k === 'skin' ? ` data-skin="${r.id}"` : ''}><span class="lv">${l}</span><span class="ic">${info.icon}</span>${info.big ? `<span class="amt">${info.big}</span>` : ''}<span class="tag">${have ? '✔' : r.paid ? (prem ? 'Pase' : '🔒 Pase') : 'Gratis'}</span></div>`;
      }
      html += '</div></div>';
    }
    $('passTrack').innerHTML = html;
    if (passFocus) { passFocus = false; const cur = $('passTrack').querySelector('.cur'); if (cur) $('passTrack').scrollLeft = Math.max(0, cur.closest('.passPart').offsetLeft - 12); }
  }
  $('passBuy').addEventListener('click', () => { initAudio(); buyPass(); });
  $('passTrack').addEventListener('click', (e) => {
    const b = e.target.closest('[data-skin]'); if (!b) return;
    initAudio(); sfx('swap'); vestPreview = b.dataset.skin; showTab('vestuario');
  });
  // Botones solo para probar (sacarlos cuando se puedan conseguir chapitas de verdad)
  $('tstCh').addEventListener('click', () => { initAudio(); sfx('clink'); inv.ch += 1000; saveInv(); paintChapitas(); renderPass(); });
  $('tstLvl').addEventListener('click', () => {
    initAudio(); if (passLevel() >= SEASON.levels) return;
    const r = passAddXp(SEASON.xpLevel * passLevel() - inv.pass.xp);
    sfx('win'); toast('⭐ ¡Subiste al nivel <b>' + r.after + '</b> del pase!'); rewardsToast(r.got); renderPass();
  });

  // --- Pestaña Vestuario: tu soldadito a la izquierda y los trajes a la derecha ---
  let vestPreview = null, vestYaw = 0;
  const VEST_ORDER = ['', 'jengibre', 'duende', 'nieve', 'cascanueces', 'papanoel'];
  function renderVest() {
    const sel = vestPreview != null ? vestPreview : inv.skin;
    $('vestList').innerHTML = VEST_ORDER.map((id) => {
      const sk = SKINS[id], own = skinOwned(id), on = inv.skin === id;
      const sub = on ? '✔ Puesto' : own ? 'Toca para ponértelo' : '🔒 Nivel ' + SKIN_LEVEL[id] + ' del pase' + (PASS[SKIN_LEVEL[id]].paid ? ' (comprado)' : '');
      return `<button class="vestCard${id === sel ? ' sel' : ''}${own ? '' : ' lock'}${on ? ' on' : ''}" data-id="${id}"><span class="vIcon">${sk ? sk.icon : '🪖'}</span><span class="vName">${sk ? sk.name : 'Soldadito clásico'}<small>${sub}</small></span></button>`;
    }).join('');
    const sk = SKINS[sel], own = skinOwned(sel);
    $('vestDesc').textContent = sk ? sk.desc : 'El de siempre: todo del color de tu equipo.';
    const btn = $('vestWear');
    btn.disabled = !own || inv.skin === sel;
    btn.textContent = inv.skin === sel ? '✔ Lo tienes puesto' : own ? 'PONÉRMELO' : '🔒 Se gana en el pase';
  }
  $('vestList').addEventListener('click', (e) => {
    const b = e.target.closest('.vestCard'); if (!b) return;
    initAudio(); sfx('swap');
    const id = b.dataset.id;
    vestPreview = id;
    if (skinOwned(id) && inv.skin !== id) { inv.skin = id; saveInv(); } // si lo tienes, te lo pone de una
    renderVest();
  });
  $('vestWear').addEventListener('click', () => { const id = vestPreview != null ? vestPreview : inv.skin; if (skinOwned(id)) { inv.skin = id; saveInv(); sfx('kill'); renderVest(); } });
  $('vestL').addEventListener('click', () => { vestYaw -= Math.PI / 4; sfx('swap'); });
  $('vestR').addEventListener('click', () => { vestYaw += Math.PI / 4; sfx('swap'); });
  // Tu soldadito: arma su modelo de nuevo solo si cambió el traje o el color
  function ensureMyMesh() {
    let sk = state === 'menu' && ui.menu.dataset.tab === 'vestuario' && vestPreview != null ? vestPreview : inv.skin;
    if (!SKINS[sk]) sk = '';
    const hex = myHex(), key = sk + '|' + hex;
    if (P.meshKey !== key) reskin(P, hex, sk);
  }
  paintChapitas();
  if (grantPass().length) saveInv();

  // Sin cuenta, lo primero después de la pantalla de carga es crearla (obligatorio)
  if (account) { paintMe(); if (!cfg.name || cfg.name !== account.name) { cfg.name = account.name; saveCfg(); } }
  else openAccount(false);


  // ------------------------------------------------------------------
  // Menú de configuración (tuerca) y botones que se pueden mover
  // ------------------------------------------------------------------
  const MOVABLE = ['bPause', 'bSwap', 'bReload', 'bNade', 'bItem', 'bCrouch', 'bLeanL', 'bLeanR', 'bJump', 'bFire'];
  const settingsUI = $('settings');
  let settingsFromPlay = false;
  function applyLayout() {
    for (const id of MOVABLE) {
      const el = $(id), p = cfg.layout[id];
      if (p) Object.assign(el.style, { left: (p.x * 100) + '%', top: (p.y * 100) + '%', right: 'auto', bottom: 'auto', transform: 'translate(-50%,-50%)' });
      else Object.assign(el.style, { left: '', top: '', right: '', bottom: '', transform: '' });
    }
  }
  function applySettings() {
    cfg.sens = Math.round(clamp(+cfg.sens || 1, 0.2, 3) * 10) / 10;
    $('sensVal').textContent = cfg.sens.toFixed(1);
    $('sensRange').value = cfg.sens;
    cfg.keySens = Math.round(clamp(+cfg.keySens || 1, 0.2, 3) * 10) / 10;
    $('keySensVal').textContent = cfg.keySens.toFixed(1);
    $('keySensRange').value = cfg.keySens;
    $('keySensHelp').textContent = 'Con ' + keysOf('lookL') + ' / ' + keysOf('lookR') + ' girás y con ' + keysOf('lookU') + ' / ' + keysOf('lookD') +
      ' mirás arriba y abajo. Sirve si en la notebook el panel táctil no mueve la cámara mientras caminás.';
    cfg.music = Math.round(clamp(isFinite(+cfg.music) ? +cfg.music : 0.6, 0, 1) * 20) / 20;
    $('musicVal').textContent = cfg.music > 0 ? Math.round(cfg.music * 100) + '%' : '🔇';
    $('musicRange').value = cfg.music;
    [...$('camChoices').children].forEach((b) => b.classList.toggle('sel', b.dataset.cam === cfg.cam));
    [...$('gfxChoices').children].forEach((b) => b.classList.toggle('sel', b.dataset.gfx === gfxLevel));
    [...$('fireChoices').children].forEach((b) => b.classList.toggle('sel', b.dataset.fire === cfg.fire));
    document.body.classList.toggle('fire-manual', cfg.fire === 'manual');
    if (cfg.fire !== 'manual') { touchFire = false; $('bFire').classList.remove('on'); }
    applyLayout();
  }
  const setSens = (v) => { cfg.sens = v; applySettings(); saveCfg(); };
  $('sensMinus').addEventListener('click', () => setSens(cfg.sens - 0.1));
  $('sensPlus').addEventListener('click', () => setSens(cfg.sens + 0.1));
  $('sensRange').addEventListener('input', (e) => setSens(+e.target.value));
  const setKeySens = (v) => { cfg.keySens = v; applySettings(); saveCfg(); };
  $('keySensMinus').addEventListener('click', () => setKeySens(cfg.keySens - 0.1));
  $('keySensPlus').addEventListener('click', () => setKeySens(cfg.keySens + 0.1));
  $('keySensRange').addEventListener('input', (e) => setKeySens(+e.target.value));
  const setMusic = (v) => { cfg.music = v; initAudio(); applySettings(); saveCfg(); };
  $('musicMinus').addEventListener('click', () => setMusic(cfg.music - 0.05));
  $('musicPlus').addEventListener('click', () => setMusic(cfg.music + 0.05));
  $('musicRange').addEventListener('input', (e) => setMusic(+e.target.value));
  choose($('camChoices'), 'cam', (v) => { cfg.cam = v; applySettings(); saveCfg(); });
  choose($('gfxChoices'), 'gfx', (v) => { cfg.gfx = v; applyGraphics(v); applySettings(); saveCfg(); });
  choose($('fireChoices'), 'fire', (v) => { cfg.fire = v; applySettings(); saveCfg(); });
  function openSettings() {
    settingsFromPlay = state === 'playing';
    if (settingsFromPlay) pauseGame();
    if (document.pointerLockElement) document.exitPointerLock();
    applySettings();
    $('classNote').textContent = settingsFromPlay ? 'Si cambias la clase o la dificultad, se usa en la próxima partida.' : '';
    settingsUI.classList.remove('hidden'); document.body.classList.add('settings-open');
  }
  function closeSettings() {
    if (keyWait) { keyWait = null; paintKeys(); paintPad(); }
    settingsUI.classList.add('hidden'); document.body.classList.remove('settings-open');
    if (settingsFromPlay && state === 'paused') { initAudio(); resume(); }
    settingsFromPlay = false;
  }
  $('gear').addEventListener('click', (e) => { e.stopPropagation(); openSettings(); });
  $('pauseSettings').addEventListener('click', openSettings);
  $('settingsDone').addEventListener('click', closeSettings);
  // Reacomodar botones: se arrastran con el dedo (o el ratón) y se guardan como porcentaje de la pantalla
  function startLayoutEdit() {
    editingLayout = true; touchFire = false;
    for (const k of ['L', 'R']) { const st = sticks[k]; st.id = null; st.x = st.y = 0; st.el.classList.remove('on'); }
    document.body.classList.add('editing-layout'); $('layoutBar').classList.remove('hidden');
  }
  function endLayoutEdit() {
    editingLayout = false; saveCfg();
    document.body.classList.remove('editing-layout'); $('layoutBar').classList.add('hidden');
  }
  const resetLayout = () => { cfg.layout = {}; applyLayout(); saveCfg(); };
  $('editLayout').addEventListener('click', startLayoutEdit);
  $('resetLayout').addEventListener('click', () => { resetLayout(); showBanner('Botones restablecidos'); });
  $('layoutReset').addEventListener('click', resetLayout);
  $('layoutDone').addEventListener('click', endLayoutEdit);

  // Cambiar teclas (compu): tocas un casillero y apretás la tecla o el botón del ratón que quieras
  let keyWait = null, eatClick = false;
  const isWait = (kind, id, slot) => !!keyWait && keyWait.kind === kind && keyWait.id === id && keyWait.slot === slot;
  function paintPad() {
    $('padList').innerHTML = PAD_ACTIONS.map(([id, name]) => {
      const c = padOf(id), w = isWait('pad', id, 0);
      return `<div class="keyRow"><span>${name}</span><button data-act="${id}" class="${w ? 'wait' : ''}${c ? '' : ' empty'}">${w ? 'Apretá…' : keyLabel(c)}</button></div>`;
    }).join('');
    $('padState').textContent = pad.on ? '🎮 Conectado: ' + pad.name.replace(/\s*\(.*\)\s*$/, '').slice(0, 40) : 'Conectá un control (por cable o Bluetooth) y apretá cualquier botón.';
  }
  function paintKeys() {
    $('keyList').innerHTML = ACTIONS.map(([id, name]) => {
      const b = bindOf(id);
      return `<div class="keyRow"><span>${name}</span>` + [0, 1].map((i) =>
        `<button data-act="${id}" data-slot="${i}" class="${isWait('key', id, i) ? 'wait' : ''}${b[i] ? '' : ' empty'}">${isWait('key', id, i) ? 'Apretá…' : keyLabel(b[i])}</button>`).join('') + '</div>';
    }).join('');
    $('pcHelp').textContent = keysOf('up') + ' / ' + keysOf('left') + ' / ' + keysOf('down') + ' / ' + keysOf('right') + ' moverse · Ratón o ' + keysOf('lookL') + '/' + keysOf('lookR') + '/' + keysOf('lookU') + '/' + keysOf('lookD') + ' apuntar · ' +
      keysOf('fire') + ' disparar · ' + keysOf('aim') + ' mirilla · ' + keysOf('w1') + '/' + keysOf('w2') + '/' + keysOf('w3') + ', ' + keysOf('next') + ' o rueda cambiar arma · ' +
      keysOf('reload') + ' recargar · ' + keysOf('nade') + ' canica · ' + keysOf('item') + ' usar caja (escudo o mega granada) · ' + keysOf('jump') + ' saltar · ' +
      keysOf('sprint') + ' correr · ' + keysOf('crouch') + ' agacharse (corriendo te deslizás) · ' + keysOf('leanL') + ' / ' + keysOf('leanR') + ' asomarte · saltá contra una caja para trepar · Esc o ' + keysOf('pause') + ' pausa';
    $('fireHelp').textContent = 'En la compu disparas con ' + keysOf('fire') + ' (también mientras te movés). Podés cambiarlo en "Teclas de la compu".';
  }
  function setKey(code) {
    const { kind, id, slot } = keyWait; keyWait = null;
    if (kind === 'pad') {
      let note = '';
      for (const [o, name] of PAD_ACTIONS) if (o !== id && padOf(o) === code) { cfg.pad[o] = ''; note = keyLabel(code) + ' estaba en "' + name + '": ahí quedó vacío.'; }
      cfg.pad[id] = code; saveCfg(); paintPad(); paintKeys();
      $('padNote').textContent = note || 'Listo: ' + keyLabel(code) + ' guardado.';
      return;
    }
    let note = '';
    if (code) {
      // si esa tecla ya la usaba otra acción, se la sacamos para que no choquen
      for (const [o, name] of ACTIONS) {
        const b = bindOf(o).slice(), j = b.indexOf(code);
        if (j >= 0 && !(o === id && j === slot)) { b[j] = ''; cfg.keys[o] = b; note = keyLabel(code) + ' estaba en "' + name + '": ahí quedó vacío.'; }
      }
    }
    const b = bindOf(id).slice(); b[slot] = code; cfg.keys[id] = b;
    saveCfg(); paintKeys(); applySettings();
    $('keyNote').textContent = note || (code ? 'Listo: ' + keyLabel(code) + ' guardada.' : 'Casillero vacío.');
  }
  $('keyList').addEventListener('click', (e) => {
    const btn = e.target.closest('button'); if (!btn) return;
    if (eatClick) { eatClick = false; return; }
    initAudio(); sfx('swap');
    keyWait = { kind: 'key', id: btn.dataset.act, slot: +btn.dataset.slot };
    paintPad();
    $('keyNote').textContent = 'Apretá una tecla o un botón del ratón. Esc cancela · Supr deja vacío.';
    paintKeys();
  });
  addEventListener('keydown', (e) => {
    if (!keyWait) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { keyWait = null; paintKeys(); paintPad(); $('keyNote').textContent = $('padNote').textContent = 'Cancelado.'; return; }
    if (keyWait.kind === 'pad') return;
    setKey(e.code === 'Delete' || e.code === 'Backspace' ? '' : e.code);
  }, true);
  addEventListener('mousedown', (e) => {
    if (!keyWait || keyWait.kind !== 'key') return;
    e.preventDefault(); e.stopImmediatePropagation();
    eatClick = e.button === 0; // que este clic no vuelva a abrir el casillero
    setKey('Mouse' + e.button);
  }, true);
  addEventListener('mouseup', (e) => { if (!settingsUI.classList.contains('hidden') && (e.button === 3 || e.button === 4)) e.preventDefault(); }, true);
  $('keyToggle').addEventListener('click', () => {
    initAudio(); sfx('swap');
    const open = $('keyBox').classList.toggle('hidden') === false;
    $('keyToggle').firstChild.textContent = open ? '⌨ Ocultar teclas' : '⌨ Cambiar teclas';
    keyWait = null; $('keyNote').textContent = ''; paintKeys();
  });
  $('keyReset').addEventListener('click', () => {
    initAudio(); sfx('swap');
    cfg.keys = {}; keyWait = null; saveCfg(); paintKeys(); applySettings();
    $('keyNote').textContent = 'Volvieron las teclas de fábrica.';
  });
  $('padList').addEventListener('click', (e) => {
    const btn = e.target.closest('button'); if (!btn) return;
    initAudio(); sfx('swap');
    if (isWait('pad', btn.dataset.act, 0)) { keyWait = null; $('padNote').textContent = 'Cancelado.'; paintPad(); return; } // tocarlo de nuevo cancela
    keyWait = { kind: 'pad', id: btn.dataset.act, slot: 0 };
    $('padNote').textContent = 'Apretá un botón del control. Tocá el casillero otra vez para cancelar.';
    paintPad(); paintKeys();
  });
  $('padToggle').addEventListener('click', () => {
    initAudio(); sfx('swap');
    const open = $('padBox').classList.toggle('hidden') === false;
    $('padToggle').firstChild.textContent = open ? '🎮 Ocultar botones' : '🎮 Cambiar botones';
    keyWait = null; $('padNote').textContent = ''; paintPad(); paintKeys();
  });
  $('padReset').addEventListener('click', () => {
    initAudio(); sfx('swap');
    cfg.pad = {}; keyWait = null; saveCfg(); paintPad(); paintKeys();
    $('padNote').textContent = 'Volvieron los botones de fábrica.';
  });
  paintKeys(); paintPad();
  let drag = null;
  for (const id of MOVABLE) {
    const el = $(id);
    el.addEventListener('pointerdown', (e) => {
      if (!editingLayout) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      drag = { el, id, pid: e.pointerId, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), w: r.width, h: r.height };
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
      el.classList.add('dragging');
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || drag.el !== el || e.pointerId !== drag.pid) return;
      const cx = clamp(e.clientX - drag.dx, drag.w / 2, innerWidth - drag.w / 2);
      const cy = clamp(e.clientY - drag.dy, drag.h / 2, innerHeight - drag.h / 2);
      cfg.layout[id] = { x: cx / innerWidth, y: cy / innerHeight };
      applyLayout();
    });
    const drop = (e) => { if (drag && drag.el === el && e.pointerId === drag.pid) { el.classList.remove('dragging'); drag = null; saveCfg(); } };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
  }
  applySettings();

  // Instalar como app (PWA)
  let installEvt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('install').classList.remove('hidden'); });
  $('install').addEventListener('click', () => { if (installEvt) { installEvt.prompt(); installEvt = null; $('install').classList.add('hidden'); } });

  addEventListener('resize', () => { engine.resize(); checkRotate(); });

  // ------------------------------------------------------------------
  // Online: amigos, grupo, buscar partida y partidas con otros jugadores en los 3 modos.
  // Va todo por conexión directa entre los jugadores (WebRTC con PeerJS; su servidor gratis solo sirve
  // para encontrarse). El que arma la partida (host) hace de árbitro: mueve a los bots y decide la vida,
  // las eliminaciones, las cajas, las armas del piso y la tormenta. Los demás le mandan dónde están y
  // a quién le pegaron, y él les va mandando cómo está todo.
  // ------------------------------------------------------------------
  const NET_PREFIX = 'plasticarmy-v2-';
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const OFFLINE_TXT = '📡 No tienes internet: juegas contra bots.';
  const PARTY_MAX = 4, SEARCH_WAIT = 15, MM_SLOTS = 6, FRIENDS_MAX = 50;
  const PVP_COLORS = ['#3a86ff', '#ef233c', '#2fb344'], PVP_LIGHT = ['#8ec5ff', '#ff8a95', '#8fe39b'];
  // PvP por rondas (idea parecida al "lobo solitario", pero a nuestra manera): si te eliminan esperas a que
  // termine la ronda; gana la ronda el último equipo en pie (o el que tenga más vida si se acaba el tiempo);
  // en cada ronda cambian las armas de todos.
  const PVP_WINS = 4, ROUND_TIME = 60, ROUND_BREAK = 4;
  const LOADOUTS = [
    { name: 'Rifle y escopeta', guns: ['rifle', 'shotgun'] },
    { name: 'Solo escopetas', guns: ['shotgun'] },
    { name: 'Dardos y pistolita', guns: ['dart', 'pistol'] },
    { name: 'Pistolitas', guns: ['pistol'] }
  ];
  const RD = { n: 0, lo: 0, wins: [0, 0, 0], phase: 'fight', t: ROUND_TIME };
  const PK_KINDS = ['rifle', 'shotgun', 'dart', 'nades'];
  const escName = (n) => String(n == null ? '' : n).replace(/[<>&"'`]/g, '');
  const cleanName = (n) => { const t = tidyName(escName(n)).slice(0, 14); return t && !nameProblem(t) ? t : 'Soldadito'; };
  const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
  const avIdx = (a) => clamp(num(a) | 0, 0, AVATARS.length - 1);
  const colIdx = (c) => clamp(num(c) | 0, 0, ACC_COLORS.length - 1);
  const pidOk = (id) => (/^\d{10}$/.test(String(id)) ? String(id) : '');
  const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
  const v3a = (v) => [r2(v.x), r2(v.y), r2(v.z)];
  const aV3 = (a) => new V3(clamp(num(a && a[0]), -400, 400), clamp(num(a && a[1]), -60, 200), clamp(num(a && a[2]), -400, 400));
  const gunIdx = (def) => Math.max(0, ALL_GUNS.indexOf(def));
  const gunAt = (i) => ALL_GUNS[clamp(num(i) | 0, 0, ALL_GUNS.length - 1)];
  const netNow = () => performance.now() / 1000;
  const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const avHtml = (a, c) => `<span class="av" style="background:${ACC_COLORS[colIdx(c)]}">${AVATARS[avIdx(a)]}</span>`;
  const net = { on: false, host: false, peer: null, code: '', slot: 0, conns: new Map(), conn: null, players: [], stranger: false, nextSlot: 1, sendT: 0, pingT: 0, worldT: 0, lastRx: 0, oldMM: [] };
  let SR = null; // búsqueda de partida en marcha
  let netLastHp = 100, searchIv = 0;

  // --- Avisitos arriba de la pantalla (con botones opcionales) ---
  function toast(html, buttons, ms = 6000) {
    const box = $('toasts'), d = document.createElement('div');
    d.className = 'toast'; d.innerHTML = '<span>' + html + '</span>';
    for (const [label, fn, cls] of buttons || []) {
      const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls;
      b.addEventListener('click', () => { d.remove(); initAudio(); sfx('swap'); if (fn) fn(); });
      d.appendChild(b);
    }
    box.appendChild(d);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => d.remove(), ms);
    return d;
  }

  // --- La librería de conexión se baja recién cuando hace falta ---
  let peerLib = null;
  function loadPeerLib() {
    if (window.Peer) return Promise.resolve();
    return peerLib || (peerLib = new Promise((ok, fail) => {
      const sc = document.createElement('script'); sc.src = 'lib/peerjs.min.js';
      sc.onload = ok; sc.onerror = () => { peerLib = null; fail(new Error('lib')); };
      document.head.appendChild(sc);
    }));
  }
  function loadPeer() { return Promise.all([loadPeerLib(), loadIce()]); }

  // --- Servidores para conectar jugadores de casas/redes distintas (no solo el mismo WiFi) ---
  // STUN: ayuda a cada jugador a saber su dirección de internet (gratis, sin cuenta).
  // TURN: hace de "puente" cuando los routers o los datos móviles no dejan la conexión directa.
  // Para un TURN confiable y gratis: crear cuenta en metered.ca (TURN Server) y pegar acá
  // el nombre de la app (lo que va antes de .metered.live) y la API key.
  const TURN_APP = '';
  const TURN_KEY = '';
  const ICE_BASE = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
    // el puente gratis de PeerJS (de respaldo, a veces está lleno)
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }
  ];
  let iceList = ICE_BASE, icePromise = null;
  function loadIce() {
    const app = new URLSearchParams(location.search).get('turnapp') || TURN_APP;
    const key = new URLSearchParams(location.search).get('turnkey') || TURN_KEY;
    if (!app || !key) return Promise.resolve();
    if (icePromise) return icePromise;
    const ck = 'pa-ice-' + app;
    try { // guardado de la última vez (vale 12 horas) para conectar más rápido
      const c = JSON.parse(localStorage.getItem(ck) || 'null');
      if (c && Date.now() - c.t < 12 * 3600e3 && Array.isArray(c.l) && c.l.length) { iceList = c.l.concat(ICE_BASE); return (icePromise = Promise.resolve()); }
    } catch (e) { /* sin guardado */ }
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = setTimeout(() => ctl && ctl.abort(), 5000);
    icePromise = fetch('https://' + app + '.metered.live/api/v1/turn/credentials?apiKey=' + encodeURIComponent(key), ctl ? { signal: ctl.signal } : {})
      .then((r) => r.ok ? r.json() : Promise.reject(new Error('turn ' + r.status)))
      .then((l) => {
        if (Array.isArray(l) && l.length) {
          iceList = l.concat(ICE_BASE);
          try { localStorage.setItem(ck, JSON.stringify({ t: Date.now(), l })); } catch (e) { /* lleno */ }
        }
      })
      .catch(() => { icePromise = null; }) // si falla, seguimos con los gratis de base
      .finally(() => clearTimeout(to));
    return icePromise;
  }
  function peerOpts() {
    const o = { debug: 0, config: { iceServers: iceList, sdpSemantics: 'unified-plan' } };
    const q = new URLSearchParams(location.search).get('peerserver'); // solo para pruebas con un servidor propio
    if (q) { const [host, port] = q.split(':'); Object.assign(o, { host, port: +port || 9000, path: '/', secure: false }); }
    return o;
  }
  const hasNet = () => navigator.onLine !== false;
  const myInfo = () => ({ n: account ? account.name : 'Soldadito', a: account ? account.av : 0, c: account ? account.col : 0, id: account ? account.id : '', cls: chosenClass, sk: inv.skin });
  function hostBroadcast(msg, except) {
    for (const [slot, c] of net.conns) if (slot !== except && c.open) { try { c.send(msg); } catch (e) { /* se fue */ } }
  }
  function netSendHost(msg) { if (net.conn && net.conn.open) { try { net.conn.send(msg); } catch (e) { /* se cortó */ } } }
  function netTo(s, msg) { const c = s && s.remote && net.conns.get(s.hs); if (c && c.open) { try { c.send(msg); } catch (e) { /* se fue */ } } }

  // ------------------------------------------------------------------
  // Presencia: mientras el juego está abierto quedas "conectado" con tu ID, así tus amigos te encuentran
  // ------------------------------------------------------------------
  const FR = { peer: null, ready: false, reqs: [], status: new Map(), retry: 0, pollIv: 0, polling: false };
  function startPresence() {
    if (!account || FR.peer || !hasNet()) return;
    if (!Array.isArray(account.sent)) account.sent = [];
    loadPeer().then(() => {
      if (FR.peer) return;
      const p = new Peer(NET_PREFIX + 'u' + account.id, peerOpts());
      FR.peer = p;
      p.on('open', () => { if (FR.peer !== p) return; FR.ready = true; FR.retry = 0; pollFriends(); });
      p.on('connection', (c) => presenceAccept(c));
      p.on('error', (err) => {
        if (FR.peer !== p) return;
        const t = err && err.type;
        if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed', 'invalid-id', 'ssl-unavailable', 'browser-incompatible'].includes(t)) {
          FR.ready = false; FR.peer = null; try { p.destroy(); } catch (e) { /* nada */ }
          if (t !== 'browser-incompatible') setTimeout(startPresence, Math.min(60000, 5000 * ++FR.retry));
        }
      });
      p.on('disconnected', () => { if (FR.peer === p && !p.destroyed) setTimeout(() => { try { if (FR.peer === p && !p.destroyed) p.reconnect(); } catch (e) { /* nada */ } }, 3000); });
    }).catch(() => setTimeout(startPresence, 15000));
  }
  const myStatus = () => (state !== 'menu' ? 'play' : SR ? 'search' : 'menu');
  const joinCode = () => (net.on && !net.stranger && state === 'menu' ? net.code : '');
  const isFriend = (id) => !!account && account.friends.some((f) => f.id === id);
  const friendOf = (id) => (account ? account.friends.find((f) => f.id === id) : null);
  function presenceAccept(c) {
    setTimeout(() => { try { c.close(); } catch (e) { /* nada */ } }, 15000);
    c.on('data', (d) => {
      if (!d || typeof d !== 'object' || !account) return;
      const id = pidOk(d.id);
      const reply = (m) => { try { c.send(m); } catch (e) { /* nada */ } };
      if (d.t === 'who') reply({ t: 'me', id: account.id, n: account.name, a: account.av, c: account.col, st: myStatus(), code: joinCode(), fr: id && isFriend(id) ? 1 : 0 });
      else if (d.t === 'freq') { if (id && id !== account.id) gotFriendRequest(id, d); reply({ t: 'ok' }); }
      else if (d.t === 'facc') { if (id && account.sent.includes(id)) { addFriend(id, d); toast('🎉 <b>' + escName(cleanName(d.n)) + '</b> aceptó: ¡ahora son amigos!'); sfx('win'); } reply({ t: 'ok' }); }
      else if (d.t === 'inv') { if (id && isFriend(id)) gotInvite(id, d); reply({ t: 'ok', busy: state !== 'menu' ? 1 : 0 }); }
    });
  }
  // Le pregunta algo a otro jugador por su ID (si no está conectado, devuelve null)
  function presenceAsk(id, msg, timeout = 6000) {
    return new Promise((done) => {
      const p = FR.peer;
      if (!FR.ready || !p || !account) { done(null); return; }
      const pid = NET_PREFIX + 'u' + id;
      let fin = false, c = null;
      const end = (r) => {
        if (fin) return; fin = true; clearTimeout(to); p.off('error', onErr);
        setTimeout(() => { try { if (c) c.close(); } catch (e) { /* nada */ } }, 300);
        done(r);
      };
      const to = setTimeout(() => end(null), timeout);
      const onErr = (err) => { if (err && err.type === 'peer-unavailable' && String(err.message || '').includes(pid)) end(null); };
      p.on('error', onErr);
      try { c = p.connect(pid, { reliable: true, serialization: 'json' }); } catch (e) { end(null); return; }
      c.on('open', () => c.send({ ...msg, id: account.id, n: account.name, a: account.av, c: account.col }));
      c.on('data', (d) => end(d && typeof d === 'object' ? d : null));
      c.on('error', () => end(null));
    });
  }
  // Para conectarse al grupo de otro se usa tu misma conexión de presencia (o una nueva si no hay)
  function clientPeer() {
    if (FR.peer && FR.ready && !FR.peer.disconnected) return Promise.resolve(FR.peer);
    return loadPeer().then(() => new Promise((ok, fail) => {
      const p = new Peer(peerOpts());
      const to = setTimeout(() => { try { p.destroy(); } catch (e) { /* nada */ } fail(new Error('timeout')); }, 10000);
      p.on('open', () => { clearTimeout(to); ok(p); });
      p.on('error', (err) => { if (!p.open) { clearTimeout(to); try { p.destroy(); } catch (e) { /* nada */ } fail(err); } });
    }));
  }

  // ------------------------------------------------------------------
  // Ventana de amigos (botón de la personita con +)
  // ------------------------------------------------------------------
  const STATUS_TXT = { menu: '🟢 En el menú', search: '🔎 Buscando partida', play: '🎮 Jugando' };
  function openFriends() {
    if (!account) return;
    initAudio(); sfx('swap');
    $('frMyId').textContent = account.id; $('frCopy').textContent = '📋 Copiar';
    $('frMsg').textContent = ''; $('frResult').innerHTML = '';
    $('friends').classList.remove('hidden'); document.body.classList.add('account-open');
    if (!FR.ready) { startPresence(); $('frMsg').textContent = hasNet() ? 'Conectando…' : '📡 Sin internet no se pueden buscar amigos.'; }
    renderFriends(); pollFriends();
    clearInterval(FR.pollIv); FR.pollIv = setInterval(pollFriends, 10000);
  }
  function closeFriends() { $('friends').classList.add('hidden'); document.body.classList.remove('account-open'); clearInterval(FR.pollIv); }
  async function pollFriends() {
    if (!FR.ready || !account || FR.polling) { renderFriends(); return; }
    FR.polling = true;
    const ids = [...new Set([...account.friends.map((f) => f.id), ...account.sent])];
    await Promise.all(ids.map(async (id) => {
      const r = await presenceAsk(id, { t: 'who' });
      const ok = r && r.t === 'me' && pidOk(r.id) === id;
      FR.status.set(id, ok ? { st: STATUS_TXT[r.st] ? r.st : 'menu', code: String(r.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) } : null);
      if (!ok) return;
      const f = friendOf(id);
      if (f) { f.n = cleanName(r.n); f.a = avIdx(r.a); f.c = colIdx(r.c); } else if (account.sent.includes(id) && r.fr) addFriend(id, r); // aceptó mientras no estabas
    }));
    FR.polling = false;
    saveAccount(); renderFriends();
  }
  function renderFriends() {
    if (!account) return;
    paintFriendsBadge();
    if ($('friends').classList.contains('hidden')) return;
    $('frReqs').innerHTML = FR.reqs.map((q) => `<li>${avHtml(q.a, q.c)}<span class="fn"><b>${escName(q.n)}</b><small>Quiere ser tu amigo</small></span><button class="onBtn mini ok" data-acc="${q.id}">Aceptar</button><button class="onBtn mini gray" data-rej="${q.id}">No</button></li>`).join('');
    $('frReqsBox').classList.toggle('hidden', !FR.reqs.length);
    const list = account.friends.slice().sort((a, b) => (FR.status.get(a.id) ? 0 : 1) - (FR.status.get(b.id) ? 0 : 1) || a.n.localeCompare(b.n));
    $('frCount').textContent = account.friends.length;
    $('frList').innerHTML = list.length ? list.map((f) => {
      const st = FR.status.get(f.id), inMine = net.on && net.players.some((p) => p.id === f.id);
      let btns = '';
      if (inMine) btns = '<span class="tagIn">En tu grupo</span>';
      else if (st && st.code && st.code !== net.code) btns = `<button class="onBtn mini ok" data-join="${st.code}">Unirme</button>`;
      if (!inMine && st && st.st !== 'play' && state === 'menu' && !net.stranger) btns += `<button class="onBtn mini" data-inv="${f.id}">Invitar</button>`;
      btns += `<button class="onBtn mini gray" data-del="${f.id}" title="Borrar amigo">✕</button>`;
      return `<li class="${st ? 'on' : 'off'}">${avHtml(f.a, f.c)}<span class="fn"><b>${escName(f.n)}</b><small>${st ? STATUS_TXT[st.st] : '⚫ Desconectado'}</small></span>${btns}</li>`;
    }).join('') : '<li class="empty">Todavía no tienes amigos agregados. ¡Busca a alguien con su ID!</li>';
    const pend = account.sent.filter((id) => !isFriend(id));
    $('frSent').textContent = pend.length ? 'Solicitudes enviadas esperando respuesta: ' + pend.length : '';
  }
  function paintFriendsBadge() {
    const n = FR.reqs.length, b = $('frBadge');
    b.textContent = n; b.classList.toggle('hidden', !n);
  }
  async function friendSearch() {
    const id = $('frInput').value.replace(/\D/g, ''), msg = $('frMsg');
    $('frResult').innerHTML = '';
    if (id.length !== 10) { msg.textContent = 'El ID de tu amigo tiene 10 números.'; return; }
    if (id === account.id) { msg.textContent = '¡Ese es tu propio ID! 😄 Pásaselo a tus amigos.'; return; }
    if (!FR.ready) { startPresence(); msg.textContent = hasNet() ? 'Conectando… prueba de nuevo en unos segundos.' : '📡 Sin internet no se pueden buscar amigos.'; return; }
    msg.textContent = '🔎 Buscando…';
    const r = await presenceAsk(id, { t: 'who' });
    if (!r || r.t !== 'me' || pidOk(r.id) !== id) { msg.textContent = 'No encontramos a nadie conectado con ese ID. Revisa los números: tu amigo tiene que tener el juego abierto.'; return; }
    msg.textContent = '';
    const n = cleanName(r.n), a = avIdx(r.a), c = colIdx(r.c);
    const btn = isFriend(id) ? '<span class="tagIn">Ya es tu amigo</span>' : account.sent.includes(id) ? '<span class="tagIn">Solicitud enviada</span>' : `<button class="onBtn ok" data-add="${id}">➕ Agregar</button>`;
    $('frResult').innerHTML = `<div class="frCard">${avHtml(a, c)}<span class="fn"><b>${escName(n)}</b><small>ID ${id}</small></span>${btn}</div>`;
    $('frResult').dataset.info = JSON.stringify({ n, a, c });
  }
  async function sendFriendRequest(id) {
    const msg = $('frMsg');
    msg.textContent = 'Enviando solicitud…';
    const r = await presenceAsk(id, { t: 'freq' });
    if (!r) { msg.textContent = 'No se pudo enviar. Prueba otra vez.'; return; }
    if (!account.sent.includes(id)) account.sent.push(id);
    saveAccount();
    msg.textContent = '✔ ¡Solicitud enviada! Cuando la acepte, aparece en tu lista.';
    $('frResult').querySelectorAll('[data-add]').forEach((b) => { b.outerHTML = '<span class="tagIn">Solicitud enviada</span>'; });
    renderFriends();
  }
  function addFriend(id, d) {
    const f = friendOf(id), info = { id, n: cleanName(d.n), a: avIdx(d.a), c: colIdx(d.c) };
    if (f) Object.assign(f, info); else if (account.friends.length < FRIENDS_MAX) account.friends.push(info);
    account.sent = account.sent.filter((x) => x !== id);
    FR.reqs = FR.reqs.filter((q) => q.id !== id);
    saveAccount(); renderFriends();
  }
  function gotFriendRequest(id, d) {
    if (isFriend(id)) { presenceAsk(id, { t: 'facc' }); return; }
    if (account.sent.includes(id)) { // los dos se mandaron solicitud: listo, son amigos
      addFriend(id, d); presenceAsk(id, { t: 'facc' });
      toast('🎉 ¡Ahora <b>' + escName(cleanName(d.n)) + '</b> es tu amigo!'); return;
    }
    if (FR.reqs.some((q) => q.id === id) || FR.reqs.length > 20) return;
    const q = { id, n: cleanName(d.n), a: avIdx(d.a), c: colIdx(d.c) };
    FR.reqs.push(q);
    sfx('swap');
    toast(avHtml(q.a, q.c) + ' <b>' + escName(q.n) + '</b> quiere ser tu amigo', [['Aceptar', () => acceptReq(id), 'ok'], ['No', () => rejectReq(id)]], 20000);
    renderFriends();
  }
  function acceptReq(id) {
    const q = FR.reqs.find((x) => x.id === id); if (!q) return;
    addFriend(id, q); presenceAsk(id, { t: 'facc' });
    toast('🎉 ¡Ahora <b>' + escName(q.n) + '</b> es tu amigo!');
  }
  function rejectReq(id) { FR.reqs = FR.reqs.filter((q) => q.id !== id); renderFriends(); }
  function removeFriend(id) {
    account.friends = account.friends.filter((f) => f.id !== id);
    FR.status.delete(id); saveAccount(); renderFriends();
  }
  async function inviteFriend(id) {
    if (state !== 'menu' || net.stranger) return;
    const f = friendOf(id); if (!f) return;
    if (!net.on) {
      $('frMsg').textContent = 'Armando tu grupo…';
      if (!(await ensureRoom())) { $('frMsg').textContent = 'No se pudo armar el grupo. Revisa tu internet.'; return; }
    }
    const r = await presenceAsk(id, { t: 'inv', code: net.code });
    $('frMsg').textContent = r ? (r.busy ? '📨 Le llegó la invitación (ahora está jugando).' : '📨 ¡Invitación enviada a ' + escName(f.n) + '!') : 'No se pudo invitar: tu amigo no está conectado.';
  }
  function gotInvite(id, d) {
    const code = String(d.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (code.length !== 5 || (net.on && net.code === code)) return;
    const f = friendOf(id); sfx('swap');
    toast(avHtml(f.a, f.c) + ' <b>' + escName(f.n) + '</b> te invita a su grupo', [['Unirme', () => joinParty(code), 'ok'], ['Ahora no']], 25000);
  }
  async function copyInviteLink() {
    if (state !== 'menu' || net.stranger) return;
    if (!net.on) {
      $('frMsg').textContent = 'Armando tu grupo…';
      if (!(await ensureRoom())) { $('frMsg').textContent = 'No se pudo armar el grupo. Revisa tu internet.'; return; }
    }
    const link = roomLink();
    let ok = false;
    try { await navigator.clipboard.writeText(link); ok = true; } catch (e) { /* sin portapapeles */ }
    if (navigator.share && touchMode) { navigator.share({ title: 'Plastic Army', text: '¡Juguemos juntos a Plastic Army!', url: link }).catch(() => {}); ok = true; }
    const t = ok ? '🔗 ¡Link copiado! Pásaselo a tu amigo para que entre a tu grupo.' : 'Link para tu grupo: ' + link;
    if (!$('friends').classList.contains('hidden')) $('frMsg').textContent = t; else toast(escName(t));
  }
  function roomLink() {
    const q = new URLSearchParams(location.search); q.delete('sala'); q.set('sala', net.code);
    return location.origin + location.pathname + '?' + q.toString();
  }

  // ------------------------------------------------------------------
  // Grupo (sala): el líder (host) recibe a sus amigos y, cuando busca partida, a otros jugadores
  // ------------------------------------------------------------------
  let roomPromise = null;
  function ensureRoom() {
    if (net.on) return Promise.resolve(net.host);
    if (!hasNet()) return Promise.resolve(false);
    if (roomPromise) return roomPromise;
    roomPromise = loadPeer().then(() => new Promise((ok) => {
      let left = 3;
      const tryCode = () => {
        const code = Array.from({ length: 5 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join('');
        const peer = new Peer(NET_PREFIX + code, peerOpts());
        const to = setTimeout(() => { try { peer.destroy(); } catch (e) { /* nada */ } ok(false); }, 10000);
        peer.on('open', () => {
          clearTimeout(to);
          if (net.on) { peer.destroy(); ok(net.host); return; }
          Object.assign(net, { on: true, host: true, peer, code, slot: 0, conn: null, stranger: false, nextSlot: 1, players: [{ s: 0, ...myInfo(), party: true }], lastRx: netNow() });
          net.conns.clear(); refreshLobby(); ok(true);
        });
        peer.on('connection', (c) => { if (net.peer === peer) hostAccept(c); else c.close(); });
        peer.on('error', (err) => {
          if (net.peer === peer) return; // con el grupo armado, los errores sueltos no lo cierran
          clearTimeout(to); try { peer.destroy(); } catch (e) { /* nada */ }
          if (err.type === 'unavailable-id' && left-- > 0) tryCode(); else ok(false);
        });
        peer.on('disconnected', () => { if (net.peer === peer && !peer.destroyed) setTimeout(() => { try { if (net.peer === peer && !peer.destroyed) peer.reconnect(); } catch (e) { /* nada */ } }, 2000); });
      };
      tryCode();
    })).catch(() => false).finally(() => { roomPromise = null; });
    return roomPromise;
  }
  // Conectarse a un grupo (con su código) o a una partida encontrada buscando (mm = qué partida busca)
  function connectTo(peerId, hello, timeout) {
    return new Promise((done) => {
      clientPeer().then((peer) => {
        let fin = false, c = null;
        const end = (r) => {
          if (fin) return; fin = true; clearTimeout(to); peer.off('error', onErr);
          if (r !== 'ok') { try { if (c) c.close(); } catch (e) { /* nada */ } if (peer !== FR.peer && !net.on) setTimeout(() => { try { peer.destroy(); } catch (e) { /* nada */ } }, 300); }
          done(r);
        };
        const to = setTimeout(() => end('timeout'), timeout);
        const onErr = (err) => { if (err && err.type === 'peer-unavailable' && String(err.message || '').includes(peerId)) end('nf'); };
        peer.on('error', onErr);
        try { c = peer.connect(peerId, { reliable: true, serialization: 'json' }); } catch (e) { end('net'); return; }
        c.on('open', () => c.send({ t: 'hello', v: 2, ...myInfo(), ...hello }));
        c.on('data', (d) => {
          if (!fin) {
            if (!d || typeof d !== 'object') return;
            if (d.t === 'no') { end(String(d.r || 'full')); return; }
            if (d.t !== 'wl') return;
            if (net.on) { end('already'); return; } // ya entraste a otra (se probaban varias a la vez)
            end('ok');
            Object.assign(net, { on: true, host: false, peer, conn: c, code: String(d.code || '').slice(0, 5), slot: num(d.s) | 0, stranger: !!hello.mm, players: [], lastRx: netNow() });
            net.conns.clear();
            if (hello.mm && SR) SR.host = false; // ahora manda el temporizador del otro
            c.on('close', () => { if (net.conn === c) onLostHost('El grupo se cerró.'); });
            clientMsg(d);
            return;
          }
          if (net.conn === c) { net.lastRx = netNow(); clientMsg(d); }
        });
        c.on('close', () => end('closed'));
        c.on('error', () => end('closed'));
      }).catch(() => done('net'));
    });
  }
  const JOIN_ERR = { nf: 'Ese grupo ya no existe.', full: 'El grupo está lleno.', busy: 'Están jugando una partida. Prueba cuando termine.', dup: 'Ya estás en ese grupo.', version: 'Tu amigo tiene otra versión del juego. Recarguen la página.' };
  async function joinParty(raw) {
    const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (code.length !== 5 || (net.on && net.code === code)) return;
    if (state !== 'menu') { toast('Termina la partida para unirte al grupo.'); return; }
    if (!hasNet()) { toast('📡 Sin internet no puedes unirte a un grupo.'); return; }
    if (SR) stopSearch(true);
    if (net.on) leaveRoom();
    toast('👥 Entrando al grupo…', null, 3000);
    const r = await connectTo(NET_PREFIX + code, {}, 12000);
    if (r !== 'ok') toast(JOIN_ERR[r] || 'No se pudo entrar al grupo. Revisa tu internet.');
  }
  function resetNet() {
    const peer = net.peer, conn = net.conn, conns = [...net.conns.values()], old = net.oldMM.splice(0);
    setTimeout(() => {
      for (const p of old) { try { p.destroy(); } catch (e) { /* nada */ } }
      try { if (conn) conn.close(); } catch (e) { /* nada */ }
      for (const c of conns) { try { c.close(); } catch (e) { /* nada */ } }
      if (peer && peer !== FR.peer) { try { peer.destroy(); } catch (e) { /* nada */ } }
    }, 300);
    for (const c of conns) c.slot = null;
    Object.assign(net, { on: false, host: false, peer: null, conn: null, code: '', slot: 0, players: [], stranger: false });
    net.conns.clear();
  }
  function leaveRoom() {
    if (!net.on) return;
    if (SR) stopSearch(true);
    if (net.host) hostBroadcast({ t: 'bye', r: 'closed' }); else netSendHost({ t: 'leave' });
    resetNet(); refreshLobby();
  }
  function kickStrangers(r) {
    if (!net.host) return;
    for (const p of net.players.filter((q) => !q.party)) {
      const c = net.conns.get(p.s);
      if (!c) continue;
      try { c.send({ t: 'bye', r: r || 'done' }); } catch (e) { /* nada */ }
      c.slot = null; net.conns.delete(p.s);
      setTimeout(() => { try { c.close(); } catch (e) { /* nada */ } }, 300);
    }
    net.players = net.players.filter((q) => q.party);
    hostBroadcast({ t: 'pl', pl: net.players });
  }
  // Se cortó (o cerró) la conexión con el líder
  function onLostHost(reason) {
    const wasStranger = net.stranger, searching = !!SR && !SR.host;
    resetNet();
    if (NM && !NM.host) {
      if (!NM.ended && state !== 'menu') { NM.ended = true; toMenu(); toast('Se cortó la conexión con la partida.'); return; }
      if (state === 'over') overButtons();
    }
    if (searching) {
      stopSearch();
      if (wasStranger && state === 'menu') { setTimeout(() => startSearch(true), 300); return; } // sigue buscando solo
    }
    if (reason && reason !== 'done' && reason !== 'cancel') toast(escName(reason));
    refreshLobby();
  }

  // --- El líder recibe a los que se conectan ---
  function hostAccept(c) {
    c.lastRx = netNow();
    c.on('data', (d) => { c.lastRx = netNow(); hostMsg(c, d); });
    c.on('close', () => hostDrop(c));
    c.on('error', () => hostDrop(c));
    setTimeout(() => { if (c.slot == null && !c.done) { try { c.close(); } catch (e) { /* nada */ } } }, 15000);
  }
  const cleanPlayers = (pl) => (Array.isArray(pl) ? pl.slice(0, 12) : []).filter((p) => p && Number.isInteger(p.s)).map((p) => ({ s: p.s, n: cleanName(p.n), a: avIdx(p.a), c: colIdx(p.c), id: pidOk(p.id), party: !!p.party, cls: CLASSES[p.cls] ? p.cls : 'fusilero', sk: SKINS[p.sk] ? p.sk : '' }));
  function hostMsg(c, d) {
    if (!d || typeof d !== 'object' || !net.on || !net.host) return;
    if (d.t === 'hello') {
      if (c.slot != null || c.done) return;
      const no = (r) => { c.done = true; try { c.send({ t: 'no', r }); } catch (e) { /* nada */ } setTimeout(() => { try { c.close(); } catch (e) { /* nada */ } }, 400); };
      if (d.v !== 2) return no('version');
      const mm = typeof d.mm === 'string' ? d.mm : '', id = pidOk(d.id);
      if (mm) { if (!SR || !SR.host || SR.key !== mm || net.players.length >= SR.cap) return no('full'); }
      else {
        if (state !== 'menu') return no('busy');
        if (net.players.filter((p) => p.party).length >= PARTY_MAX || (SR && net.players.length >= SR.cap)) return no('full');
      }
      if (id && net.players.some((p) => p.id === id)) return no('dup');
      const slot = net.nextSlot++;
      c.slot = slot; net.conns.set(slot, c);
      const p = cleanPlayers([{ ...d, s: slot, party: !mm }])[0];
      net.players.push(p);
      c.send({ t: 'wl', s: slot, code: net.code, pl: net.players, pm: modeInfo(), sr: SR ? srMsg() : null });
      hostBroadcast({ t: 'pl', pl: net.players }, slot);
      if (!mm) { toast(avHtml(p.a, p.c) + ' <b>' + escName(p.n) + '</b> entró a tu grupo'); sfx('win'); }
      refreshLobby(); renderSearch(); renderFriends();
      return;
    }
    if (c.slot == null || net.conns.get(c.slot) !== c) return;
    const s = NM && !NM.ended ? soldiers.find((o) => o.remote && o.hs === c.slot) : null;
    switch (d.t) {
      case 'st': if (s) applyState(s, d); break;
      case 'sh': if (s && s.alive) hostShot(s, d); break;
      case 'hit': if (s) hostHit(s, d); break;
      case 'n': if (s && s.alive) hostNade(s, d); break;
      case 'use': if (s && s.alive && s.item === 'shield') useItem(s); break;
      case 'sp': if (s) hostRespawn(s, d); break;
      case 'fall': if (s && s.alive) kill(s, null, 'fall'); break;
      case 'qt': if (s) remoteGone(s); break;
      case 'leave': hostDrop(c); break;
    }
  }
  function hostDrop(c) {
    if (c.slot == null || net.conns.get(c.slot) !== c) return;
    const slot = c.slot; net.conns.delete(slot); c.slot = null;
    try { c.close(); } catch (e) { /* nada */ }
    const p = net.players.find((q) => q.s === slot);
    net.players = net.players.filter((q) => q.s !== slot);
    hostBroadcast({ t: 'pl', pl: net.players });
    const s = NM && !NM.ended ? soldiers.find((o) => o.remote && o.hs === slot) : null;
    if (s) remoteGone(s);
    if (p && p.party && state === 'menu') toast('<b>' + escName(p.n) + '</b> salió del grupo');
    refreshLobby(); renderSearch(); renderFriends();
  }
  // Un jugador se fue en plena partida: un bot sigue en su lugar
  function remoteGone(s) {
    if (!s.remote) return;
    Object.assign(s, { remote: false, isBot: true, hs: -1, skill: s.team === P.team ? ALLY_SKILL : diff, strafeDir: 1, think: 0, burst: 0, nadeCd: 12, route: null, target: null, nades: 0, goal: null, boxGoal: null, stuckT: 0, retreatT: 0, alertT: 0 });
    if (!s.wdef) s.wdef = mode === 'ffa' ? PISTOL : WEAPONS[0];
    s.ammo = s.wdef.mag; s.reloadT = 0;
    if (!s.alive) { s.deathT = 2; s.respawnT = mode === 'teams' ? 3 : Infinity; }
    if (s.label) { s.label.material.emissiveTexture.dispose(); s.label.material.dispose(); s.label.dispose(); s.label = null; }
    bots.push(s);
    addNote(s, 'se fue de la partida (sigue un bot)');
    hostBroadcast({ t: 'gone', o: s.nid });
  }

  // ------------------------------------------------------------------
  // Buscar partida: temporizador a la vista; a los 15 s empieza igual y los lugares vacíos los ocupan bots
  // ------------------------------------------------------------------
  const modeInfo = () => ({ m: cfg.mode, map: cfg.map, sq: cfg.squad, pv: cfg.pvp });
  function applyMode(d) {
    if (!d || typeof d !== 'object') return;
    if (['teams', 'ffa', 'pvp'].includes(d.m)) cfg.mode = d.m;
    if (['plaza', 'casa', 'barrio'].includes(d.map)) cfg.map = d.map;
    cfg.squad = SQUADS[d.sq] ? d.sq : 'solo'; cfg.pvp = d.pv === '2v2' ? '2v2' : '3';
    showModePick();
  }
  function modeChanged() { if (net.on && net.host) hostBroadcast({ t: 'pm', ...modeInfo() }); }
  const mmKey = () => (cfg.mode === 'ffa' ? 'bc-' + cfg.map + '-' + cfg.squad : cfg.mode === 'pvp' ? 'pv-' + cfg.pvp : 'eq');
  const modeCap = () => (cfg.mode === 'pvp' ? (cfg.pvp === '2v2' ? 4 : 3) : 8); // jugadores de verdad (el resto, bots)
  const partyLimit = () => (cfg.mode === 'pvp' ? (cfg.pvp === '2v2' ? 2 : 3) : PARTY_MAX);
  const modeLabel = () => (cfg.mode === 'ffa' ? 'Batalla campal · ' + MAPS[cfg.map].name + ' · ' + SQ_NAME[SQUADS[cfg.squad]]
    : cfg.mode === 'pvp' ? 'PvP por rondas · ' + (cfg.pvp === '2v2' ? '2 vs 2' : '1 vs 1 vs 1') : 'Por equipos · Jardín');
  const mmId = (key, i) => NET_PREFIX + 'mm-' + key + '-' + i;
  const srMsg = () => ({ t: 'sr', e: r2(netNow() - SR.t0), n: net.on ? net.players.length : 1, cap: SR.cap, l: SR.label });
  async function startSearch(again) {
    initAudio();
    if (SR || state !== 'menu' || !account) return;
    if (net.on && !net.host) { toast('👑 El líder del grupo es el que inicia la partida'); return; }
    const party = net.on ? net.players.filter((p) => p.party).length : 1;
    if (party > partyLimit()) { toast(`En ${escName(modeLabel())} el grupo puede ser de hasta ${partyLimit()} jugadores.`); return; }
    if (!hasNet()) { toast(OFFLINE_TXT); beginMatch(); return; } // sin internet: directo contra bots
    if (net.on) kickStrangers();
    SR = { host: true, key: mmKey(), cap: modeCap(), label: modeLabel(), t0: netNow(), mm: null, bt: 0, note: again ? 'Sigo buscando…' : 'Buscando jugadores…' };
    showSearch();
    const my = SR;
    try { await loadPeer(); } catch (e) { if (SR === my) SR.note = 'No se pudo conectar: si no aparece nadie, juegas con bots.'; return; }
    if (party <= 1) { // solo: primero se fija si alguien ya está buscando lo mismo
      if (net.on) leaveRoom();
      if (!FR.ready && !FR.peer) startPresence();
      const found = await probeSlots(my.key);
      if (SR !== my) { if (found && net.on && !net.host) leaveRoom(); return; } // cancelaste mientras tanto
      if (found) return; // entraste a la búsqueda de otro jugador: ahora manda su temporizador
    }
    if (!(await ensureRoom())) { if (SR === my) SR.note = 'No se pudo conectar con el servidor: si no aparece nadie, juegas con bots.'; return; }
    if (SR !== my) return;
    hostBroadcast(srMsg());
    for (let i = 0; i < MM_SLOTS && SR === my && !SR.mm; i++) await claimSlot(my, i);
  }
  // Prueba los lugares de búsqueda de ese modo: si alguien está buscando y hay lugar, entra
  function probeSlots(key) {
    return new Promise((done) => {
      let left = MM_SLOTS, found = false;
      for (let i = 0; i < MM_SLOTS; i++) {
        connectTo(mmId(key, i), { mm: key }, 4500).then((r) => {
          if (r === 'ok' && !found) { found = true; done(true); }
          if (--left === 0 && !found) done(false);
        });
      }
    });
  }
  // Ocupa un lugar de búsqueda para que los demás te encuentren
  function claimSlot(my, i) {
    return new Promise((done) => {
      const peer = new Peer(mmId(my.key, i), peerOpts());
      const to = setTimeout(() => { try { peer.destroy(); } catch (e) { /* nada */ } done(false); }, 8000);
      peer.on('open', () => {
        clearTimeout(to);
        if (SR !== my || my.mm) { peer.destroy(); done(true); return; }
        my.mm = peer; done(true);
      });
      peer.on('connection', (c) => { if (SR === my && my.mm === peer && net.on && net.host) hostAccept(c); else c.close(); });
      peer.on('error', () => { if (my.mm === peer) return; clearTimeout(to); try { peer.destroy(); } catch (e) { /* nada */ } done(false); });
    });
  }
  function showSearch() {
    $('mapPick').classList.add('hidden'); $('pvpPick').classList.add('hidden'); $('armyModes').classList.add('hidden');
    if (state === 'menu') $('search').classList.remove('hidden');
    clearInterval(searchIv); searchIv = setInterval(searchTick, 250);
    renderSearch();
  }
  function stopSearch(cancel) {
    if (!SR) return;
    const my = SR; SR = null;
    if (my.mm) { // deja libre el lugar de búsqueda, pero sin cortar a los que ya entraron por ahí
      const mm = my.mm; my.mm = null;
      try { mm.disconnect(); } catch (e) { /* nada */ }
      if (net.on && net.host) net.oldMM.push(mm); else setTimeout(() => { try { mm.destroy(); } catch (e) { /* nada */ } }, 400);
    }
    clearInterval(searchIv); $('search').classList.add('hidden');
    if (cancel && my.host && net.on && net.host) { hostBroadcast({ t: 'sx' }); kickStrangers('cancel'); }
    refreshLobby();
  }
  function searchTick() {
    if (!SR) return;
    if (state === 'menu' && $('search').classList.contains('hidden')) $('search').classList.remove('hidden');
    renderSearch();
    if (!SR.host) return;
    const e = netNow() - SR.t0, n = net.on && net.host ? net.players.length : 1;
    if (e >= SEARCH_WAIT || (n >= SR.cap && n > 1)) { beginMatch(); return; }
    if (net.on && net.host && (SR.bt -= 0.25) <= 0) { SR.bt = 0.5; hostBroadcast(srMsg()); }
  }
  function renderSearch() {
    if (!SR) return;
    const e = SR.host ? netNow() - SR.t0 : num(SR.e) + (netNow() - SR.rx);
    const list = net.on ? net.players : [{ s: 0, ...myInfo(), party: true }];
    const n = SR.host ? list.length : num(SR.n, list.length), cap = num(SR.cap, 8);
    $('sMode').textContent = SR.label || '';
    $('sTime').textContent = fmtTime(e);
    $('sFill').style.width = Math.min(100, (e / SEARCH_WAIT) * 100) + '%';
    $('sInfo').textContent = e < SEARCH_WAIT ? `Jugadores encontrados: ${n} de ${cap}. A los ${SEARCH_WAIT} segundos empieza igual y los lugares vacíos los ocupan bots.` : '¡Empezando!';
    $('sPlayers').innerHTML = list.map((p) => `<li>${avHtml(p.a, p.c)}${escName(p.n)}${p.s === net.slot ? ' (tú)' : ''}${p.s === 0 && net.on ? ' 👑' : ''}</li>`).join('');
    $('sNote').textContent = SR.host ? SR.note || '' : net.stranger ? 'Entraste a la búsqueda de otro jugador.' : 'El líder del grupo está buscando partida.';
    $('sNow').classList.toggle('hidden', !SR.host);
    $('sCancel').textContent = SR.host || net.stranger ? 'Cancelar' : 'Salir del grupo';
  }
  function onSearchMsg(d) {
    if (!d || net.host) return;
    if (!SR) { SR = { host: false }; showSearch(); }
    Object.assign(SR, { e: num(d.e), rx: netNow(), n: num(d.n), cap: num(d.cap, 8), label: escName(d.l).slice(0, 60) });
    renderSearch();
  }
  // ¡Empieza! Si hay otros jugadores conectados es online (tú eres el host); si no, contra bots
  function beginMatch() {
    stopSearch(false);
    NM = net.on && net.host && net.players.length > 1 ? { host: true, ended: false } : null;
    startMatch();
  }
  function cancelSearch() {
    if (!SR) return;
    if (SR.host) { stopSearch(true); return; }
    stopSearch(); leaveRoom(); // en la búsqueda de otro: sales de esa búsqueda (o del grupo)
  }

  // ------------------------------------------------------------------
  // La partida online del lado del host
  // ------------------------------------------------------------------
  // Los otros jugadores ocupan el lugar de bots: los amigos van a tu equipo, los demás se reparten
  function adoptHumans() {
    const humans = net.players.filter((p) => p.s !== net.slot).sort((a, b) => (b.party ? 1 : 0) - (a.party ? 1 : 0));
    const humansIn = new Map([[P.team, 1]]), partyTeams = new Set([P.team]);
    const solo = (mode === 'ffa' && !duo) || (mode === 'pvp' && pvpKind === '3');
    for (const h of humans) {
      const free = (t) => bots.filter((b) => b.team === t).length;
      const teams = [...new Set(bots.map((b) => b.team))];
      if (!teams.length) break;
      let team = null;
      if (solo) team = teams.find((t) => !humansIn.has(t)) ?? teams[0];
      else {
        if (h.party) team = [...partyTeams].find((t) => free(t) > 0) ?? null;
        if (team == null) team = teams.slice().sort((a, b) => free(b) - free(a) || (humansIn.get(a) || 0) - (humansIn.get(b) || 0))[0];
        if (h.party) partyTeams.add(team);
      }
      const b = bots.find((x) => x.team === team);
      if (!b) continue;
      humansIn.set(team, (humansIn.get(team) || 0) + 1);
      bots.splice(bots.indexOf(b), 1);
      const cls = mode !== 'pvp' && CLASSES[h.cls] ? CLASSES[h.cls] : CLASSES.fusilero;
      Object.assign(b, { isBot: false, remote: true, hs: h.s, name: h.n, av: h.a, tgt: b.pos.clone(), hasState: false, deadT: 0, maxHp: cls.hp, hp: cls.hp, lastSt: 0, yawT: null, item: null, skin: h.sk || '' });
      if (b.skin) reskin(b, hexOf(b), b.skin);
      b.label = nameLabel(h.n); b.label.parent = b.mesh; b.label.position.y = 2.3;
    }
  }
  const hexOf = (s) => (mode === 'teams' ? TEAM_HEX[s.team] : s === P ? myHex() : s.hex || '#5aa2ff');
  const stormArr = () => [storm.on ? 1 : 0, r2(storm.cx), r2(storm.cz), r2(storm.r), r2(storm.toX), r2(storm.toZ), r2(storm.toR), r2(storm.fx), r2(storm.fz), r2(storm.fr), storm.phase, Number.isFinite(storm.t) ? r2(storm.t) : -1, storm.shrinking ? 1 : 0, r2(storm.R0)];
  function applyStorm(a) {
    if (!Array.isArray(a) || a.length < 14 || !a[0]) return;
    [storm.cx, storm.cz, storm.r, storm.toX, storm.toZ, storm.toR, storm.fx, storm.fz, storm.fr] = a.slice(1, 10).map((v) => num(v));
    storm.phase = num(a[10]) | 0; storm.t = num(a[11]) < 0 ? Infinity : num(a[11]); storm.shrinking = !!a[12]; storm.R0 = num(a[13], storm.R0);
  }
  const boxState = () => ({ a: boxes[0].active ? 1 : 0, x: r2(boxes[0].pos.x), z: r2(boxes[0].pos.z), d: boxDrops, dt: r2(dropT) });
  const pkArr = (p) => [p.id, Math.max(0, PK_KINDS.indexOf(p.kind)), r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), p.active ? 1 : 0, p.temp ? 1 : 0];
  const roundMsg = () => ({ n: RD.n, lo: RD.lo, w: RD.wins.slice(), tt: r2(RD.t), sp: soldiers.map((s) => v3a(s.pos)) });
  function netBox() { if (isHostNet()) hostBroadcast({ t: 'bx', ...boxState() }); }
  function netPk(p) { if (isHostNet() && p) hostBroadcast({ t: 'pu', e: pkArr(p) }); }
  function hostSendStart() {
    const ro = soldiers.map((s) => [s.team, s === P ? myInfo().n : s.name, hexOf(s), s === P || s.remote ? 1 : 0, gunIdx(s === P ? curDef() : s.wdef || PISTOL), s === P ? inv.skin : s.skin || '']);
    const base = { t: 'ms', mode, map: curMap.id, duo: duo ? 1 : 0, sq: sqN, pk: pvpKind, ro, st: stormArr(), bx: boxState(), pks: pickups.map(pkArr), rd: mode === 'pvp' ? roundMsg() : null };
    for (const s of soldiers) if (s.remote) netTo(s, { ...base, me: s.nid, sp: v3a(s.pos) });
  }
  function applyState(s, d) {
    if (!Array.isArray(d.p)) return;
    const now = netNow(), x = clamp(num(d.p[0]), -300, 300), y = clamp(num(d.p[1]), -40, 150), z = clamp(num(d.p[2]), -300, 300);
    if (s.lastSt) { const dt = Math.max(0.03, now - s.lastSt); s.vel.set((x - s.tgt.x) / dt, 0, (z - s.tgt.z) / dt); }
    s.lastSt = now;
    s.tgt.set(x, y, z);
    if (!s.hasState || V3.DistanceSquared(s.pos, s.tgt) > 36) s.pos.copyFrom(s.tgt);
    s.hasState = true;
    s.yawT = num(d.y, s.yaw); s.pitch = clamp(num(d.pi), -1.5, 1.5); s.h = d.c ? H_CROUCH : H;
    s.leanDir = clamp(num(d.l) | 0, -1, 1);
    s.wdef = gunAt(d.w);
  }
  const shotQ = [];
  function queueShot(s, def, o, dirs) {
    const e = [s.nid, gunIdx(def), r2(o.x), r2(o.y), r2(o.z)];
    for (const d of dirs) e.push(r3(d.x), r3(d.y), r3(d.z));
    shotQ.push(e);
    if (shotQ.length > 300) shotQ.splice(0, shotQ.length - 300);
  }
  function hostShot(s, d) {
    if (!Array.isArray(d.o) || !Array.isArray(d.d)) return;
    const def = gunAt(d.w), o = aV3(d.o), dirs = [];
    for (const v of d.d.slice(0, 10)) {
      if (!Array.isArray(v)) continue;
      const dir = new V3(num(v[0]), num(v[1]), num(v[2]));
      if (dir.lengthSquared() < 0.5) continue;
      dir.normalize(); dirs.push(dir); spawnProjectile(s, def, o.clone(), dir, 0);
    }
    sfx(def.sound, Math.max(0.08, volAt(o))); s.wdef = def;
    queueShot(s, def, o, dirs);
  }
  function hostHit(s, d) {
    const t = soldiers[num(d.v, -1) | 0];
    if (!t || t === s || !s.alive || t.team === s.team) return;
    if (V3.Distance(t.pos, s.pos) > 160) return;
    const how = ALL_GUNS.some((g) => g.id === d.w) ? d.w : 'rifle';
    damage(t, clamp(num(d.d), 0, 115), s, !!d.h, how);
  }
  function hostNade(s, d) {
    const mega = !!d.m;
    if (mega) { if (s.item !== 'mega') return; s.item = null; }
    const v = aV3(d.v); v.x = clamp(v.x, -40, 40); v.y = clamp(v.y, -40, 40); v.z = clamp(v.z, -40, 40);
    const p = aV3(d.p);
    if (V3.Distance(p, s.pos) > 6) p.copyFrom(eyeOf(s));
    throwNade(s, v, mega, p);
  }
  function hostRespawn(s, d) {
    if (mode !== 'teams' || s.alive || gameTime - (s.diedAt || 0) < 2.5) return;
    const p = aV3(d.p);
    Object.assign(s, { alive: true, hp: s.maxHp, spawnProt: 1.5, lastHurtT: -99, deadT: 0, hasState: true, item: null, shieldT: 0 });
    s.pos.copyFrom(p); s.tgt.copyFrom(p); setShield(s, false);
    if (s.marker) s.marker.setEnabled(true);
  }
  function netKill(t, a, how, head) {
    if (t.remote || t === P) t.diedAt = gameTime;
    hostBroadcast({ t: 'k', v: t.nid, k: a ? a.nid : -1, h: how, hd: head ? 1 : 0, sc: mode === 'teams' ? score.slice() : undefined });
    if (mode === 'ffa') {
      for (const s of soldiers) if (s.remote && !s.alive && !s.outSent && !teamAlive(s.team)) { s.outSent = true; netTo(s, { t: 'o', pl: teamsAlive() + 1 }); }
    }
  }
  function netNade(owner, pos, vel, mega) {
    const m = { t: 'n', p: v3a(pos), v: v3a(vel), m: mega ? 1 : 0 };
    if (isHostNet()) hostBroadcast({ ...m, o: owner.nid });
    else if (owner === P) netSendHost(m);
  }
  function netShot(o, dirs, def) {
    if (isHostNet()) queueShot(P, def, o, dirs);
    else netSendHost({ t: 'sh', w: gunIdx(def), o: v3a(o), d: dirs.map((d) => [r3(d.x), r3(d.y), r3(d.z)]) });
  }
  function netHit(t, dmg, head, how) {
    hitmarker(head); sfx(head ? 'head' : 'hit');
    netSendHost({ t: 'hit', v: t.nid, d: r2(dmg), h: head ? 1 : 0, w: how });
  }
  function netSpawn() { netSendHost({ t: 'sp', p: v3a(P.pos) }); }

  // --- PvP por rondas (lo decide el host, o tú si juegas solo) ---
  function pvpSpawn(team) {
    const S = CUBOS_S - 4;
    let cx = 0, cz = 0;
    if (pvpKind === '2v2') cz = team === 0 ? -S + 3 : S - 3;
    else { const a = -Math.PI / 2 + team * (Math.PI * 2 / 3); cx = Math.cos(a) * (S - 5); cz = Math.sin(a) * (S - 5); }
    for (let i = 0; i < 60; i++) {
      const x = clamp(cx + rand(-8, 8), -S, S), z = clamp(cz + rand(-4, 4), -S, S);
      if (!freeSpot(x, z)) continue;
      if (soldiers.some((s) => s.alive && Math.hypot(s.pos.x - x, s.pos.z - z) < 1.8)) continue;
      return new V3(x, 0.05, z);
    }
    return new V3(cx, 0.05, cz);
  }
  function roundStart(first) {
    RD.n++; RD.lo = (RD.n - 1) % LOADOUTS.length; RD.phase = 'fight'; RD.t = ROUND_TIME;
    for (const s of soldiers) s.alive = false; // así nadie aparece encima de otro
    P.weapons = startWeapons(); P.wi = 0; buildSlots();
    for (const s of soldiers) { respawn(s); s.spawnProt = 2; }
    if (!first) { showBanner('🧊 RONDA ' + RD.n + ' · ' + LOADOUTS[RD.lo].name.toUpperCase()); sfx('swap'); killerName = null; }
    if (isHostNet() && !first) hostBroadcast({ t: 'rd', ...roundMsg() });
    updateHud(true);
  }
  function updateRounds(dt) {
    RD.t -= dt;
    if (!isClient() && state !== 'over') {
      if (RD.phase === 'fight') {
        const alive = new Set(soldiers.filter((s) => s.alive).map((s) => s.team));
        if (alive.size <= 1) roundEnd(alive.size ? [...alive][0] : -1, false);
        else if (RD.t <= 0) { // se acabó el tiempo: gana el equipo con más vida
          const hp = [0, 0, 0];
          for (const s of soldiers) if (s.alive) hp[s.team] += s.hp;
          const top = Math.max(...hp), ws = [0, 1, 2].filter((t) => hp[t] === top);
          roundEnd(ws.length === 1 ? ws[0] : -1, true);
        }
      } else if (RD.t <= 0) roundStart(false);
    }
    const txt = RD.phase === 'fight' ? `⏱ Ronda ${RD.n} · ${fmtTime(Math.max(0, RD.t))}` : `Próxima ronda en ${Math.max(1, Math.ceil(RD.t))}…`;
    if (hud.storm.textContent !== txt) hud.storm.textContent = txt;
  }
  function roundEnd(w, timeUp) {
    if (w >= 0) RD.wins[w]++;
    const msg = { t: 're', w, tu: timeUp ? 1 : 0, wins: RD.wins.slice() };
    if (isHostNet()) hostBroadcast(msg);
    onRoundEnd(msg);
    if (w >= 0 && RD.wins[w] >= PVP_WINS) endMatch();
  }
  function onRoundEnd(d) {
    if (Array.isArray(d.wins)) RD.wins = [0, 1, 2].map((i) => num(d.wins[i]));
    RD.phase = 'break'; RD.t = ROUND_BREAK;
    const w = num(d.w, -1), mine = w === P.team;
    const head = d.tu ? '⏱ ¡TIEMPO! ' : '';
    showBanner(w < 0 ? head + '¡EMPATE!' : head + (mine ? (pvpKind === '2v2' ? '¡TU EQUIPO GANÓ LA RONDA!' : '¡GANASTE LA RONDA!') : 'Ronda para ' + escName(pvpTeamName(w)).toUpperCase()));
    sfx(mine ? 'win' : 'swap');
    updateHud(true);
  }

  // ------------------------------------------------------------------
  // La partida online del lado de los demás jugadores (clientes)
  // ------------------------------------------------------------------
  function nameLabel(text) {
    const t = new BABYLON.DynamicTexture('nl', { width: 256, height: 64 }, scene, true);
    const c = t.getContext(); c.clearRect(0, 0, 256, 64);
    c.font = 'bold 34px "Trebuchet MS", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 7; c.strokeStyle = 'rgba(20,20,40,.9)'; c.strokeText(text, 128, 34); c.fillStyle = '#ffffff'; c.fillText(text, 128, 34);
    t.update(); t.hasAlpha = true;
    const m = new BABYLON.StandardMaterial('nlm', scene);
    m.emissiveTexture = t; m.opacityTexture = t; m.disableLighting = true; m.fogEnabled = false; m.backFaceCulling = false;
    m.diffuseColor = m.specularColor = C3.Black();
    const pl = BABYLON.MeshBuilder.CreatePlane('nlp', { width: 1.7, height: 0.42 }, scene);
    pl.material = m; pl.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; pl.isPickable = false;
    return pl;
  }
  function onMatchStart(d) {
    const ro = Array.isArray(d.ro) ? d.ro.slice(0, 64) : [];
    const me = num(d.me, -1) | 0;
    if (!ro[me]) return;
    initAudio();
    ['mapPick', 'pvpPick', 'armyModes', 'friends', 'profile', 'search'].forEach((id) => $(id).classList.add('hidden'));
    if (!settingsUI.classList.contains('hidden')) closeSettings();
    document.body.classList.remove('account-open');
    clearInterval(FR.pollIv);
    NM = { host: false, ended: false };
    mode = ['teams', 'ffa', 'pvp'].includes(d.mode) ? d.mode : 'teams'; sqN = mode === 'ffa' ? clamp(num(d.sq, d.duo ? 2 : 1) | 0, 1, 4) : 1; duo = sqN > 1; pvpKind = d.pk === '2v2' ? '2v2' : '3';
    setMap(MAPS[d.map] && !(mode === 'teams' && d.map !== 'jardin') ? d.map : mode === 'pvp' ? 'cubos' : mode === 'ffa' ? 'plaza' : 'jardin');
    disposeOthers();
    P.team = num(ro[me][0]) | 0; P.nid = me; P.mates = [];
    const marks = mode === 'teams' || duo || (mode === 'pvp' && pvpKind === '2v2');
    soldiers = ro.map((e, i) => {
      if (i === me) return P;
      const team = num(e && e[0]) | 0, name = escName(e && e[1]).slice(0, 16) || 'Soldadito';
      const hex = /^#[0-9a-f]{6}$/i.test(e && e[2]) ? e[2] : '#5aa2ff';
      const s = makeSoldier(team, false, name);
      Object.assign(s, { remote: true, nid: i, hex, tgt: new V3(), hasState: false, deadT: 0, yawT: null, wdef: gunAt(e && e[4]), human: !!(e && e[3]) });
      s.skin = SKINS[e && e[5]] ? e[5] : '';
      s.mesh = makeSoldierMesh('n' + i, hex, s.skin); s.mesh.setEnabled(false);
      if (marks && team === P.team) addMarker(s);
      if (s.human) { s.label = nameLabel(name); s.label.parent = s.mesh; s.label.position.y = 2.3; }
      return s;
    });
    bots = [];
    linkMates();
    P.cls = mode === 'pvp' ? CLASSES.fusilero : CLASSES[chosenClass]; P.maxHp = P.cls.hp;
    const rd = d.rd || {};
    Object.assign(RD, { n: num(rd.n, 1) | 0, lo: clamp(num(rd.lo) | 0, 0, LOADOUTS.length - 1), wins: [0, 1, 2].map((i) => num(rd.w && rd.w[i])), phase: 'fight', t: num(rd.tt, ROUND_TIME) });
    P.weapons = startWeapons(); P.wi = 0; buildSlots(); clearPickups();
    setupScoreHud(); score.fill(0);
    projectiles.forEach((p) => giveMesh(p.key, p.mesh)); projectiles.length = 0;
    grenades.forEach((g) => giveMesh(g.key, g.mesh)); grenades.length = 0;
    soldiers.forEach((s) => { s.kills = 0; s.deaths = 0; s.revives = duo ? 1 : 0; });
    P.place = null; P.outT = null; P.waiting = false; P.spect = false; clearTags(); stormInit(); applyStorm(d.st);
    respawn(P); P.pos.copyFrom(aV3(d.sp)); P.vel.setAll(0); P.yaw = Math.atan2(-P.pos.x, -P.pos.z);
    resetBoxes(); if (d.bx) onBox(d.bx);
    if (Array.isArray(d.pks)) d.pks.slice(0, 200).forEach(applyPk);
    P.crouchToggle = false; $('bCrouch').classList.remove('on'); setLeanTouch(0);
    hud.feed.innerHTML = '';
    gameTime = 0; P.nextShot = 0; P.reloadT = 0; lastHudKey = ''; killerName = null; netLastHp = P.hp;
    $('pauseNote').textContent = 'Online la partida sigue mientras estás en pausa.'; $('pauseNote').classList.remove('hidden');
    net.sendT = 0;
    resume();
    paintMyColor();
    startBanner();
  }
  function applySnap(d) {
    const a = d.a;
    if (Array.isArray(a)) {
      for (let i = 0; i < soldiers.length && i * 8 + 7 < a.length; i++) {
        const s = soldiers[i], o = i * 8, f = num(a[o + 5]) | 0;
        if (s === P) { if (P.alive && f & 1) P.hp = clamp(num(a[o + 6]), 0, 250); continue; }
        const alive = !!(f & 1);
        if (alive && !s.alive) { s.hasState = false; s.deadT = 0; if (s.marker) s.marker.setEnabled(true); } // volvió a aparecer
        else if (!alive && s.alive) s.deadT = 1.2;
        s.alive = alive;
        s.tgt.set(num(a[o]) / 20, num(a[o + 1]) / 20, num(a[o + 2]) / 20);
        if (!s.hasState || V3.DistanceSquared(s.pos, s.tgt) > 36) s.pos.copyFrom(s.tgt);
        s.hasState = true;
        s.yawT = num(a[o + 3]) / 100; s.pitch = num(a[o + 4]) / 100; s.h = f & 2 ? H_CROUCH : H;
        s.leanDir = f & 8 ? -1 : f & 16 ? 1 : 0;
        const sh = !!(f & 4);
        if (sh !== s.shieldT > 0) { s.shieldT = sh ? 1 : 0; setShield(s, sh); }
        s.hp = num(a[o + 6]); s.wdef = gunAt(a[o + 7]);
      }
    }
    if (Array.isArray(d.sh)) playShots(d.sh);
  }
  function playShots(list) {
    for (const e of list.slice(0, 300)) {
      if (!Array.isArray(e) || e.length < 8) continue;
      const s = soldiers[num(e[0], -1) | 0];
      if (!s || s === P) continue;
      const def = gunAt(e[1]), o = new V3(num(e[2]), num(e[3]), num(e[4]));
      s.wdef = def;
      if (V3.DistanceSquared(o, camera.position) > 130 * 130) continue; // muy lejos: ni se ve
      for (let i = 5; i + 2 < e.length && i < 35; i += 3) {
        const dir = new V3(num(e[i]), num(e[i + 1]), num(e[i + 2]));
        if (dir.lengthSquared() < 0.5) continue;
        spawnProjectile(s, def, o.clone(), dir.normalize(), 0);
      }
      sfx(def.sound, Math.max(0.06, volAt(o)));
    }
  }
  function onNetKill(d) {
    const v = soldiers[num(d.v, -1) | 0], k = num(d.k, -1) >= 0 ? soldiers[d.k | 0] : null;
    if (!v) return;
    if (Array.isArray(d.sc)) d.sc.slice(0, 4).forEach((x, i) => { score[i] = num(x); });
    const was = v.alive;
    v.alive = false; v.hp = 0; if (was) v.deaths++;
    if (k && k !== v && k.team !== v.team) k.kills++;
    const how = typeof d.h === 'string' ? d.h : 'rifle';
    confetti(chestOf(v), 1);
    addFeed(k, v, how, !!d.hd);
    if (v === P) {
      P.deathT = 3; P.reloadT = 0; P.killer = k && k !== P ? k : null;
      killerName = k && k !== P ? k.name : how === 'storm' ? 'la tormenta' : null;
      P.waiting = mode === 'ffa' && !!tagOf(P);
    } else { v.deadT = 1.2; if (v.marker) v.marker.setEnabled(false); }
    if (k === P && v !== P) { sfx('kill'); showBanner(d.hd ? '¡TIRO A LA CABEZA! +1' : '¡ELIMINADO! +1'); }
    updateHud(true);
  }
  function onBox(d) {
    const bx = boxes[0], was = bx.active;
    boxDrops = num(d.d) | 0; dropT = num(d.dt, BOX_GAP); bx.active = !!d.a;
    if (bx.active) {
      bx.pos.set(num(d.x), 0, num(d.z)); bx.mesh.setEnabled(true);
      if (!was) { confetti(new V3(bx.pos.x, 1.5, bx.pos.z), 1.5); sfx('clink', 1); showBanner('📦 ¡CAJA SORPRESA EN EL CENTRO!'); }
    } else { if (was) confetti(bx.mesh.position, 1.2); bx.mesh.setEnabled(false); }
  }
  function applyPk(e) {
    if (!Array.isArray(e) || e.length < 7) return;
    const id = num(e[0]) | 0, kind = PK_KINDS[clamp(num(e[1]) | 0, 0, PK_KINDS.length - 1)], pos = { x: num(e[2]), y: num(e[3]), z: num(e[4]) };
    let i = pickups.findIndex((p) => p.id === id);
    if (!e[5]) {
      if (i < 0) return;
      const p = pickups[i];
      if (e[6]) { p.mesh.dispose(); p.ring.dispose(); pickups.splice(i, 1); return; }
      p.active = false; p.mesh.setEnabled(false); p.ring.setEnabled(false);
      return;
    }
    if (i < 0) { const p = spawnPickup(kind, pos, !!e[6]); p.id = id; return; }
    const p = pickups[i];
    placePickup(p, kind, pos); p.mesh.setEnabled(true);
  }
  function onRound(d) {
    if (!Array.isArray(d.sp)) return;
    Object.assign(RD, { n: num(d.n) | 0, lo: clamp(num(d.lo) | 0, 0, LOADOUTS.length - 1), wins: [0, 1, 2].map((i) => num(d.w && d.w[i])), phase: 'fight', t: num(d.tt, ROUND_TIME) });
    soldiers.forEach((s, i) => {
      const p = aV3(d.sp[i]);
      if (s === P) {
        P.weapons = startWeapons(); P.wi = 0; buildSlots();
        respawn(P); P.pos.copyFrom(p); P.vel.setAll(0); P.yaw = Math.atan2(-p.x, -p.z); P.hp = P.maxHp; netLastHp = P.hp;
        return;
      }
      Object.assign(s, { alive: true, hasState: true, deadT: 0, hp: 100 });
      s.pos.copyFrom(p); s.tgt.copyFrom(p);
      if (s.marker) s.marker.setEnabled(true);
    });
    killerName = null; showMsg('');
    showBanner('🧊 RONDA ' + RD.n + ' · ' + LOADOUTS[RD.lo].name.toUpperCase()); sfx('swap');
    updateHud(true);
  }
  function onRevive(d) {
    const s = soldiers[num(d.o, -1) | 0], mate = soldiers[num(d.m, -1) | 0];
    if (!s) return;
    const p = aV3(d.p);
    removeTag(s);
    if (s === P) {
      P.weapons = [{ def: PISTOL, ammo: PISTOL.mag }]; P.wi = 0; buildSlots();
      respawn(P); P.revives = 0; P.hp = 50; P.spawnProt = 2; P.pos.copyFrom(p); P.vel.setAll(0); netLastHp = 50;
      showBanner('🪂 ¡TU COMPAÑERO TE REVIVIÓ! 50 de vida'); showMsg(''); updateHud(true);
    } else {
      Object.assign(s, { alive: true, hasState: true, deadT: 0, hp: 50 });
      s.pos.copyFrom(p); s.tgt.copyFrom(p);
      if (mate === P) showBanner('🪂 ¡REVIVISTE A ' + s.name.toUpperCase() + '!');
    }
    confetti(new V3(p.x, p.y + 2, p.z), 1.2); sfx('win');
    addNote(s, 'volvió cayendo del cielo 🪂');
  }
  function clientMsg(d) {
    if (!d || typeof d !== 'object') return;
    switch (d.t) {
      case 'wl':
        net.players = cleanPlayers(d.pl); if (d.pm) applyMode(d.pm);
        if (d.sr) onSearchMsg(d.sr);
        if (!net.stranger) { toast('👥 ¡Entraste al grupo! El líder elige el modo y empieza la partida.'); sfx('win'); }
        refreshLobby(); renderFriends(); return;
      case 'pl': net.players = cleanPlayers(d.pl); refreshLobby(); renderSearch(); return;
      case 'pm': applyMode(d); return;
      case 'hd': dmgDir(num(d.x, NaN), num(d.z, NaN), num(d.a, 10)); return;
      case 'sr': onSearchMsg(d); return;
      case 'sx': if (SR && !SR.host) stopSearch(); return;
      case 'ms': stopSearch(); onMatchStart(d); return;
      case 'lb':
        if (NM && !NM.host && !NM.ended && state !== 'menu' && state !== 'over') { NM.ended = true; toMenu(); toast(d.r === 'left' ? 'El líder salió y se terminó la partida.' : 'Se terminó la partida.'); }
        return;
      case 'bye': onLostHost(d.r === 'cancel' ? 'cancel' : d.r === 'done' ? 'done' : 'El líder cerró el grupo.'); return;
      case 'pg': return;
    }
    if (!NM || NM.host || NM.ended || state === 'menu') return;
    switch (d.t) {
      case 's': applySnap(d); break;
      case 'w': applyStorm(d.st); if (d.bx) onBox(d.bx); if (Array.isArray(d.sc)) d.sc.slice(0, 4).forEach((x, i) => { score[i] = num(x); }); if (Array.isArray(d.rd)) { RD.t = num(d.rd[0], RD.t); RD.phase = d.rd[1] === 'break' ? 'break' : 'fight'; } break;
      case 'k': onNetKill(d); break;
      case 'n': { const s = soldiers[num(d.o, -1) | 0]; if (s && s !== P) throwNade(s, aV3(d.v), !!d.m, aV3(d.p), true); break; }
      case 'pu': applyPk(d.e); break;
      case 'g': if (PK_KINDS.includes(d.k)) takePickup(P, { kind: d.k, pos: P.pos }); break;
      case 'pw': if (POWERS[d.k]) givePower(P, d.k); break;
      case 'bx': onBox(d); break;
      case 'tg': { const s = soldiers[num(d.o, -1) | 0]; if (s && !tagOf(s)) { dropTag(s, aV3(d.p)); P.waiting = !P.alive && !!tagOf(P); } break; }
      case 'ut': { const s = soldiers[num(d.o, -1) | 0]; if (s) { removeTag(s); P.waiting = !P.alive && !!tagOf(P); } break; }
      case 'rv': onRevive(d); break;
      case 'o': P.place = num(d.pl, 2) | 0; if (P.outT == null && !P.spect) P.outT = 2.6; break;
      case 'rd': onRound(d); break;
      case 're': onRoundEnd(d); break;
      case 'gone': { const s = soldiers[num(d.o, -1) | 0]; if (s && s !== P) { if (s.label) { s.label.material.emissiveTexture.dispose(); s.label.material.dispose(); s.label.dispose(); s.label = null; } addNote(s, 'se fue de la partida (sigue un bot)'); } break; }
      case 'end': showResult(d); break;
    }
  }
  // Mueve a los soldaditos que maneja otro (en el host: los otros jugadores; en los clientes: todos menos tú)
  function updatePuppets(dt) {
    const k = 1 - Math.exp(-14 * dt), host = isHostNet();
    for (const s of soldiers) {
      if (!s.remote || !s.mesh) continue;
      if (s.hasState) { s.pos.x += (s.tgt.x - s.pos.x) * k; s.pos.y += (s.tgt.y - s.pos.y) * k; s.pos.z += (s.tgt.z - s.pos.z) * k; }
      if (s.yawT != null) s.yaw += angDiff(s.yaw, s.yawT) * k;
      if (s.deadT > 0) s.deadT -= dt;
      const show = s.hasState && (s.alive || s.deadT > 0) && state !== 'menu';
      s.mesh.setEnabled(show);
      if (show) {
        s.mesh.position.copyFrom(s.pos);
        updLean(s, dt);
        s.mesh.rotation.set(s.alive ? 0 : -Math.PI / 2 * Math.min(1, (1.2 - s.deadT) / 0.3), s.yaw, s.alive ? -(s.lean || 0) * 0.22 : 0);
        s.mesh.scaling.y = s.h / H;
        setSoldierGun(s, (s.wdef || PISTOL).id);
      }
      if (host && s.alive) {
        s.spawnProt = Math.max(0, s.spawnProt - dt);
        if (mode !== 'pvp' && gameTime - s.lastHurtT > 4 && s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + 14 * dt);
      }
    }
  }
  // Te vas de una partida online (si eres el host, se termina para todos)
  function leaveNetMatch() {
    if (!NM) return;
    if (NM.host) {
      if (net.on) { hostBroadcast({ t: 'lb', r: NM.ended ? '' : 'left' }); kickStrangers('done'); }
    } else {
      if (!NM.ended) netSendHost({ t: 'qt' });
      if (net.stranger) leaveRoom();
    }
    NM.ended = true;
  }
  function overButtons() {
    const again = $('again'), menu = $('toMenu');
    if (NM && !NM.host && net.on && !net.stranger) { again.classList.add('hidden'); menu.textContent = 'Volver al grupo'; }
    else { again.classList.remove('hidden'); again.textContent = net.stranger || (NM && !NM.host) ? 'Buscar otra partida' : 'Jugar otra vez'; menu.textContent = 'Menú'; }
  }
  function playAgain() { toMenu(); startSearch(); }

  // Se llama en cada cuadro mientras estás conectado a un grupo
  function netUpdate(dt) {
    const now = netNow();
    if (net.host) { for (const c of [...net.conns.values()]) if (now - c.lastRx > 12) hostDrop(c); }
    else if (now - net.lastRx > 12) { onLostHost('Se perdió la conexión con el grupo. Revisa tu internet.'); return; }
    net.sendT -= dt; net.pingT -= dt; net.worldT -= dt;
    const live = !!NM && !NM.ended && state !== 'menu';
    if (live && !net.host) {
      if (P.alive && P.hp < netLastHp - 0.5) { dmgFlash = Math.min(1, dmgFlash + (netLastHp - P.hp) / 45); sfx('hurt'); }
      netLastHp = P.hp;
    }
    if (live && net.sendT <= 0) {
      if (net.host) {
        net.sendT = 1 / 12;
        const a = [];
        for (const s of soldiers) {
          const p = s.remote ? s.tgt : s.pos;
          a.push(Math.round(p.x * 20), Math.round(p.y * 20), Math.round(p.z * 20), Math.round(s.yaw * 100), Math.round(s.pitch * 100),
            (s.alive ? 1 : 0) | (s.h < H ? 2 : 0) | (s.shieldT > 0 ? 4 : 0) | (s.leanDir < 0 ? 8 : s.leanDir > 0 ? 16 : 0), Math.ceil(Math.max(0, s.hp)), gunIdx(s === P ? curDef() : s.wdef || PISTOL));
        }
        hostBroadcast({ t: 's', a, sh: shotQ.splice(0) });
      } else {
        net.sendT = 0.05;
        netSendHost({ t: 'st', p: v3a(P.pos), y: r3(P.yaw), pi: r3(P.pitch), w: gunIdx(curDef()), c: P.crouch ? 1 : 0, l: P.leanDir || 0 });
      }
      net.pingT = 1;
    } else if (net.pingT <= 0) { net.pingT = 1; if (net.host) hostBroadcast({ t: 'pg' }); else netSendHost({ t: 'pg' }); }
    if (live && net.host && net.worldT <= 0) {
      net.worldT = 1;
      hostBroadcast({ t: 'w', st: storm.on ? stormArr() : null, bx: mode === 'teams' ? boxState() : null, sc: mode === 'teams' ? score.slice() : null, rd: mode === 'pvp' ? [r2(RD.t), RD.phase] : null });
    }
  }

  // ------------------------------------------------------------------
  // Lobby: tu grupo, el botón de INICIAR y los botones
  // ------------------------------------------------------------------
  function refreshLobby() {
    const member = net.on && !net.host, party = net.on && !net.stranger ? net.players.filter((p) => p.party) : [];
    const show = party.length > 1 || member;
    $('partyBar').classList.toggle('hidden', !show);
    if (show) $('pbTitle').textContent = `👥 Grupo ${party.length}/${PARTY_MAX}`;
    $('play').textContent = member && !net.stranger ? 'ESPERANDO AL LÍDER…' : 'INICIAR';
    $('play').classList.toggle('waiting', member && !net.stranger);
    paintFriendsBadge();
  }

  $('play').addEventListener('click', () => startSearch());
  $('resume').addEventListener('click', () => { initAudio(); resume(); });
  $('quit').addEventListener('click', toMenu);
  $('again').addEventListener('click', playAgain);
  $('toMenu').addEventListener('click', toMenu);
  $('sCancel').addEventListener('click', () => { initAudio(); sfx('swap'); cancelSearch(); });
  $('sNow').addEventListener('click', () => { initAudio(); if (SR && SR.host) beginMatch(); });
  $('friendsBtn').addEventListener('click', (e) => { e.stopPropagation(); openFriends(); });
  $('frDone').addEventListener('click', closeFriends);
  $('friends').addEventListener('click', (e) => {
    if (e.target === $('friends')) { closeFriends(); return; }
    const b = e.target.closest('button'); if (!b) return;
    const ds = b.dataset;
    if (ds.acc) { sfx('win'); acceptReq(ds.acc); }
    else if (ds.rej) { sfx('swap'); rejectReq(ds.rej); }
    else if (ds.add) { sfx('swap'); sendFriendRequest(ds.add); }
    else if (ds.inv) { sfx('swap'); inviteFriend(ds.inv); }
    else if (ds.join) { sfx('swap'); closeFriends(); joinParty(ds.join); }
    else if (ds.del) {
      if (b.classList.contains('sure')) { sfx('swap'); removeFriend(ds.del); }
      else { b.classList.add('sure'); b.textContent = '¿Borrar?'; setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = '✕'; } }, 3000); }
    }
  });
  $('frSearch').addEventListener('click', () => { initAudio(); friendSearch(); });
  $('frInput').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); });
  $('frInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') friendSearch(); });
  $('frLink').addEventListener('click', () => { initAudio(); sfx('swap'); copyInviteLink(); });
  $('frCopy').addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(account.id); ok = true; } catch (e) { /* sin portapapeles */ }
    $('frCopy').textContent = ok ? '✔ Copiado' : account.id;
  });
  $('profFriends').addEventListener('click', () => { closeProfile(); openFriends(); });
  $('pbInvite').addEventListener('click', () => openFriends());
  $('pbLink').addEventListener('click', () => { initAudio(); sfx('swap'); copyInviteLink(); });
  $('pbLeave').addEventListener('click', () => { initAudio(); sfx('swap'); leaveRoom(); toast('Saliste del grupo.'); });
  addEventListener('offline', () => { if (SR && SR.host && !net.on) return; if (net.on && state === 'menu') { leaveRoom(); toast('📡 Te quedaste sin internet.'); } });
  addEventListener('online', () => { if (account && !FR.peer) startPresence(); });

  // Link de un grupo (…?sala=CODIGO): entra directo al grupo de tu amigo
  {
    const q = new URLSearchParams(location.search), sala = q.get('sala');
    if (sala) {
      const code = sala.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      const go = () => setTimeout(() => joinParty(code), 600);
      if (account) go(); else afterAccount = go; // primero la cuenta
      q.delete('sala');
      try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); } catch (e) { /* nada */ }
    }
  }
  if (account) startPresence();
  refreshLobby();

  // ------------------------------------------------------------------
  // Bucle principal
  // ------------------------------------------------------------------
  colliders = MAPS.jardin.colliders;
  withSeed('jardin', buildWorld);
  MAPS.jardin.meshes = statics.slice(); statics.length = 0;
  MAPS.jardin.grid = colGrid = buildColGrid(MAPS.jardin.colliders);
  buildProjMasters();
  buildBoxes();
  buildViewmodels();
  P.mesh = makeSoldierMesh('Tú', '#5aa2ff'); P.mesh.setEnabled(false);
  createBots();
  soldiers.forEach((s) => respawn(s));

  let framesDrawn = 0;
  engine.runRenderLoop(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    pollPad();
    if (simLive()) { // (online la partida sigue aunque estés en pausa)
      gameTime += dt;
      updatePlayer(dt);
      if (!isClient()) for (const b of bots) updateBot(b, dt);
      if (NM) updatePuppets(dt);
      updateProjectiles(dt);
      updateGrenades(dt);
      if (mode === 'teams') updateBoxes(dt); else if (mode === 'ffa') { updatePickups(dt); updateTags(dt); updateStorm(dt); }
      if (mode === 'pvp') updateRounds(dt);
      updateShields(dt);
    } else if (state === 'over') {
      if (NM) updatePuppets(dt);
      updateProjectiles(dt); updateGrenades(dt);
    }
    if (net.on) netUpdate(dt);
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i]; f.t += dt; const k = Math.min(1, f.t / f.dur); f.upd(k);
      if (k >= 1) { f.end(); fxList.splice(i, 1); }
    }
    flushBursts();
    // HUD con desvanecido
    dmgFlash = Math.max(0, dmgFlash - dt * 1.6); hud.dmg.style.opacity = dmgFlash.toFixed(2); updateDmgDirs(dt);
    if (hitT > 0) { hitT -= dt; if (hitT <= 0) hud.hit.classList.remove('show'); }
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) hud.banner.classList.remove('show'); }
    updateCamera(dt);
    drawMinimap(dt);
    updateShadowFollow();
    scene.render();
    if (++framesDrawn === 3 && window.__paReady) window.__paReady(); // avisa a la pantalla de carga
  });

  // Para pruebas automáticas
  window.__pa = { get dbg() { return { mouseDown, touchMode, locked, nextShot: P.nextShot, gameTime, reloadT: P.reloadT, alive: P.alive }; }, scene, P, get bots() { return bots; }, score, get state() { return state; }, startMatch, firePlayer, playerNade, findRoute, walkable, givePower, playerItem,
    simulate(sec) { for (let t = 0; t < sec && state === 'playing'; t += 1 / 30) { gameTime += 1 / 30; for (const b of bots) updateBot(b, 1 / 30); updateProjectiles(1 / 30); updateGrenades(1 / 30); if (mode === 'teams') updateBoxes(1 / 30); else { updatePickups(1 / 30); updateTags(1 / 30); updateStorm(1 / 30); } updateShields(1 / 30); } }, get boxes() { return boxes; }, get boxDrops() { return boxDrops; },
    setMap, MAPS, camera, photo(p, t, fov) { photoCam = p ? { p: new V3(...p), t: new V3(...t), fov } : null; }, get pickups() { return pickups; }, get mode() { return mode; }, cfg, get soldiers() { return soldiers; }, storm, get tags() { return tags; }, net, get NM() { return NM; }, RD, FR, kill, damage, joinParty, roundEnd, get SR() { return SR; }, startSearch, segWorld, freeSpot, V3, get curMap() { return curMap.id; } };
})();
