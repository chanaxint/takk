import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

gsap.registerPlugin(ScrollTrigger);

/* ------------------------------------------------------------------
   Temel kurulum
------------------------------------------------------------------ */
const canvas = document.getElementById('stageCanvas');
const stage = canvas.parentElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const FOV = 30;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

scene.add(new THREE.HemisphereLight(0xffffff, 0xcfe9e6, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-3, 6, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -6;
sun.shadow.camera.right = 6;
sun.shadow.camera.top = 6;
sun.shadow.camera.bottom = -6;
sun.shadow.bias = -0.0005;
sun.shadow.radius = 6;
scene.add(sun);
scene.add(sun.target);

const GROUND = -1.6;

// Sadece gölgeyi gösteren görünmez zemin
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(14, 8),
  new THREE.ShadowMaterial({ opacity: 0.12, depthWrite: false })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = GROUND;
ground.receiveShadow = true;
scene.add(ground);

/* ------------------------------------------------------------------
   Hiyerarşi
   boxRoot (x kayar, hafif y açısı)
     └ pivot (kutunun sol-alt kenarı; z dönüşü = devrilme)
         └ box (merkezlenmiş model)
------------------------------------------------------------------ */
const BOX_YAW = -0.32;
// Açılış: kutu büyük, tam karşıdan, üst kısmı ekranın alt ortasında
const INTRO_DUR = 1.4;
const INTRO_SCALE = 2.1;
const INTRO_TOP_Y = -0.35; // kutunun üst kenarının dünya y'si (ekranın alt-ortası)
const INTRO_SPIN = Math.PI * 2; // açılıştan şimdiki pozuna dönerken attığı tur
// çapraz dönüş ekseni (dikeyden ~37° yatık); kutu kendi merkezi etrafında döner
const INTRO_AXIS = new THREE.Vector3(0.75, 1, 0).normalize();
const boxRoot = new THREE.Group();
boxRoot.rotation.y = BOX_YAW;
const introSpin = new THREE.Group(); // açılıştaki çapraz dönüş (kutu merkezinde)
const pivot = new THREE.Group();
boxRoot.add(introSpin);
introSpin.add(pivot);
scene.add(boxRoot);

const pillRoot = new THREE.Group(); // pozisyon + ölçek
const pillSpin = new THREE.Group(); // dönüş
const pillDrag = new THREE.Group(); // sondaki fareyle/parmakla çevirme
pillRoot.add(pillDrag);
pillDrag.add(pillSpin);
pillRoot.visible = false;
scene.add(pillRoot);

const BOX_SCALE = 1.4; // kutunun ekrandaki boyutu
const PILL_START_SCALE = 0.13; // kutudan küçük çıkar, düştükten sonra büyür
const PILL_MID_SCALE = 0.55;

// Aşağı inerken hareket hissi veren nane baloncukları
const DESCENT = 22; // kameranın aşağı ineceği mesafe (dünya birimi)
const bubbles = (() => {
  const count = 70;
  const mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshPhysicalMaterial({
      color: 0x9fd8d3,
      roughness: 0.15,
      metalness: 0,
      clearcoat: 1,
      transparent: true,
      opacity: 0.55,
    }),
    count
  );
  const m = new THREE.Matrix4();
  const rnd = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < count; i++) {
    const s = rnd(0.03, 0.14);
    const side = Math.random() < 0.5 ? -1 : 1;
    m.compose(
      new THREE.Vector3(side * rnd(1.2, 6), rnd(-DESCENT - 4, -3), rnd(-6, 2)),
      new THREE.Quaternion(),
      new THREE.Vector3(s, s, s)
    );
    mesh.setMatrixAt(i, m);
  }
  scene.add(mesh);
  return mesh;
})();

/* ------------------------------------------------------------------
   Sahne durumu (GSAP bunu canlandırır, render döngüsü okur)
------------------------------------------------------------------ */
// fallT: devrilme başladığından beri geçen süre (zaman çizelgesi birimi)
// settle: 0 = hap serbest düşüyor, 1 = hap kameraya yerleşti
// pillX / pillZ: hap yerleştikten sonraki yatay konum ve derinlik
const state = { camY: 0, fallT: -1, settle: 0, pillX: 0, pillY: 0, pillZ: 0, introAngle: 0, dragOK: 0, sway: 0, swayN: 0 };
const BOX = { w: 1, h: 1.9, d: 0.6 };
const L = {}; // ekran boyutuna bağlı yerleşim değerleri

function computeLayout() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const aspect = w / h;
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

  // Dar ekranlarda kamerayı geri çek: devrilmiş kutu ekrana sığsın
  L.camDist = Math.max(10, 2.4 / (tan * Math.max(aspect, 0.4)));
  const halfW = L.camDist * tan * aspect;

  L.aspect = aspect;
  L.boxStartX = 0;
  // ölçek boxRoot orijinine göre: üst kenar (GROUND + h) * S + y = INTRO_TOP_Y
  L.introY = INTRO_TOP_Y - (GROUND + BOX.h) * INTRO_SCALE;
  // kutunun sağa kayacağı yer: dik dururken ekrandan taşmasın,
  // devrildikten sonra sol ucu da ekranda kalsın
  const maxRight = halfW - BOX.w * 0.65;
  const minRight = -halfW + BOX.h + BOX.w * 0.5 + 0.2;
  L.boxEndX = Math.max(Math.min(halfW * 0.5, 2.6, maxRight), Math.min(minRight, maxRight));
  L.pillSide = Math.min(halfW * 0.32, 1.6); // bilgi yazıları açıkken hap'ın kayması
  if (aspect < 0.8) L.pillSide = 0;

  computeRelease();

  // Son yaklaşmada hap ekranın ~%80'ini doldursun
  // masaüstünde hap ekran yüksekliğinin ~%70'i, sağa kayık (solda yazı);
  // mobilde genişliğin ~%75'i, biraz yukarıda (altta yazı)
  const wide = aspect >= 1;
  const fit = wide ? 0.7 * 2 * tan : 0.75 * 2 * tan * aspect;
  L.fillDist = (1.9 * PILL_MID_SCALE) / fit;
  const halfHd = L.fillDist * tan; // hap derinliğinde görünen yarı yükseklik
  L.finalX = wide ? halfHd * aspect * 0.4 : 0;
  L.finalY = wide ? 0 : halfHd * 0.22;

  return { w, h };
}

function resize() {
  const { w, h } = computeLayout();
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

/* ------------------------------------------------------------------
   Hapın düşüşü (fizik)
   1) Kutu devrilirken hap içinde, kutuyla birlikte döner.
   2) Kutu yeterince eğilince hap ağızdan ivmelenerek kayar.
   3) Ağızdan çıktığı an kutunun o noktadaki hızını alır ve
      yerçekimi + hava direnciyle serbest düşer, takla atarak döner.
   Kamera takibe başlayınca fizikten hedef poza yumuşak karışım yapılır
   (hız sürekli kalır, sıçrama olmaz).
------------------------------------------------------------------ */
const FALL_START = INTRO_DUR + 1.6; // kutunun devrilmeye başladığı an
const FALL_DUR = 0.7; // devrilme süresi
const SLIDE_START = 0.38; // hap ağza doğru kaymaya başlar (fallT)
const RELEASE = 0.6; // hap ağızdan tamamen çıkar (fallT, kutu ~57° eğik)
const HANDOFF = 0.65; // kamera hapı takibe başlar (fallT), çıkıştan hemen sonra
const DESCENT_DUR = 4.6;
const CAM_RAMP = 0.3; // kamera bu sürede hızlanıp hapın düşüş hızını yakalar
const CAM_RAMP_DIST = (DESCENT * CAM_RAMP) / DESCENT_DUR; // rampa sonunda hız eşleşsin
const GRAVITY = 110; // kutunun devrilme hızıyla uyumlu
const TERMINAL = (2 * DESCENT) / DESCENT_DUR; // = kameranın rampa sonundaki hızı
const DRAG = GRAVITY / TERMINAL;
const DRAG_H = 3; // yatay hava direnci (düşük: hap ağızdan net şekilde uzaklaşsın)
const VEL_KEEP = 0.45; // kutudan devralınan hızın oranı (sürtünme payı)
const TUMBLE = 5; // düşerken takla hızı (rad / birim)
const EXIT_PUSH = 3; // ağızdan dışarı, kutu ekseni boyunca itme: hap kutunun ucundan dışarı düşer

const fallEase = gsap.parseEase('power3.in');
const boxAngleAt = (ft) => (Math.PI / 2) * fallEase(THREE.MathUtils.clamp(ft / FALL_DUR, 0, 1));

// Kutunun herhangi bir devrilme açısındaki pozunu hesaplamak için görünmez kopya
const ghostRoot = new THREE.Group();
const ghostPivot = new THREE.Group();
const ghostHolder = new THREE.Object3D();
ghostRoot.add(ghostPivot);
ghostPivot.add(ghostHolder);

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const ID_QUAT = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const REL = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), spin: 0, axis: new THREE.Vector3() };

// Hap kutunun içindeyken (devrilme + ağızdan kayma) dünya pozu
function attachedPose(ft, outPos, outQuat) {
  ghostRoot.rotation.y = BOX_YAW;
  ghostRoot.position.set(L.boxEndX, 0, 0);
  ghostPivot.position.set(-BOX.w / 2, GROUND, 0);
  ghostPivot.rotation.z = boxAngleAt(ft);
  ghostHolder.position.set(BOX.w / 2, BOX.h / 2, 0);
  ghostRoot.updateMatrixWorld(true);

  const r = 0.95 * PILL_START_SCALE;
  const inY = BOX.h / 2 - r - 0.1; // ağza yakın, tamamen kutunun içinde
  const outY = BOX.h / 2 + r + 0.02; // ağızdan tamamen çıkmış
  const k = THREE.MathUtils.clamp((ft - SLIDE_START) / (RELEASE - SLIDE_START), 0, 1);
  // kutunun ekseni boyunca, ağzın tam ortasından kayarak çıkar
  outPos.copy(ghostHolder.localToWorld(_v.set(0, inY + (outY - inY) * k * k, 0)));
  ghostHolder.getWorldQuaternion(outQuat);
}

// Çıkış anındaki konum, hız ve dönüş hızını hesapla
function computeRelease() {
  const dt = 0.005;
  const prev = new THREE.Vector3();
  attachedPose(RELEASE - dt, prev, _q);
  attachedPose(RELEASE, REL.pos, REL.quat);
  REL.vel.subVectors(REL.pos, prev).divideScalar(dt).multiplyScalar(VEL_KEEP);
  // kutunun ekseni (ağzın baktığı yön) boyunca dışarı it
  REL.vel.addScaledVector(_v.set(0, 1, 0).applyQuaternion(REL.quat), EXIT_PUSH);
  REL.vel.z += 0.8; // hafif öne: ağız ucu kameradan uzakta, kutunun arkasına düşmesin
  // kutunun dönme ekseni (yaw uygulanmış z) ve o anki açısal hızı
  REL.axis.set(0, 0, 1).applyAxisAngle(AXIS_Y, BOX_YAW);
  REL.spin = (boxAngleAt(RELEASE) - boxAngleAt(RELEASE - dt)) / dt;
}

// Serbest düşüş: yerçekimi + doğrusal hava direnci (analitik çözüm)
function freePose(ft, outPos, outQuat) {
  const t = ft - RELEASE;
  const e = (1 - Math.exp(-DRAG * t)) / DRAG;
  const eh = (1 - Math.exp(-DRAG_H * t)) / DRAG_H;
  outPos.set(
    REL.pos.x + REL.vel.x * eh,
    REL.pos.y - TERMINAL * t + (REL.vel.y + TERMINAL) * e,
    REL.pos.z + REL.vel.z * eh
  );
  // kutudan aldığı dönüşle devam eder, üstüne öne doğru takla
  outQuat.setFromAxisAngle(REL.axis, REL.spin * 0.6 * t);
  _qa.setFromAxisAngle(AXIS_X, -TUMBLE * t);
  outQuat.multiply(_qa).multiply(REL.quat);
}

// Bilgi metinleri boyunca sarkaç gibi kesintisiz salınım:
// her metnin ortasında hap metnin karşı tarafında en uçta, arada hiç durmadan geçer.
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const sw = { x: 0, roll: 0 };
function updateSway() {
  const n = state.swayN;
  const tau = state.sway;
  if (n <= 0 || tau <= 0 || tau >= n) {
    sw.x = sw.roll = 0;
    return;
  }
  // baş ve sonda genliği yumuşakça aç/kapat
  const env = THREE.MathUtils.smoothstep(tau, 0, 0.6) * THREE.MathUtils.smoothstep(n - tau, 0, 0.6);
  sw.x = L.pillSide * Math.sin(Math.PI * tau) * env;
  sw.roll = -0.22 * Math.cos(Math.PI * tau) * env;
}

const _fp = new THREE.Vector3();
const _fq = new THREE.Quaternion();

function updatePill() {
  updateSway();
  const ft = state.fallT;
  pillRoot.visible = ft > 0;
  if (ft <= 0) return;

  if (ft < RELEASE) {
    attachedPose(ft, pillRoot.position, pillRoot.quaternion);
    return;
  }

  freePose(ft, _fp, _fq);
  const s = state.settle;
  if (s <= 0) {
    pillRoot.position.copy(_fp);
    pillRoot.quaternion.copy(_fq);
    return;
  }
  // kamera takibine yumuşak geçiş: fizikten hedef poza karışım
  pillRoot.position.set(
    THREE.MathUtils.lerp(_fp.x, state.pillX + sw.x, s),
    THREE.MathUtils.lerp(_fp.y, state.camY + state.pillY, s),
    THREE.MathUtils.lerp(_fp.z, state.pillZ, s)
  );
  pillRoot.quaternion.slerpQuaternions(_fq, ID_QUAT, s);
  // salınırken hareket yönüne doğru hafifçe yatar
  _qa.setFromAxisAngle(AXIS_Z, sw.roll * s);
  pillRoot.quaternion.premultiply(_qa);
}

/* ------------------------------------------------------------------
   Model yükleme
------------------------------------------------------------------ */
const manager = new THREE.LoadingManager();
const loaderBar = document.getElementById('loaderBar');
manager.onProgress = (_url, loaded, total) => {
  loaderBar.style.width = `${(loaded / total) * 100}%`;
};
const gltfLoader = new GLTFLoader(manager);
const load = (url) =>
  new Promise((res, rej) => gltfLoader.load(url, (g) => res(g.scene), undefined, rej));

const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

function prepare(model, scale = 1) {
  // Modeli ölçekle, orijine ortala, gölge ve malzeme ayarları
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);
  const box3 = new THREE.Box3().setFromObject(model);
  const center = box3.getCenter(new THREE.Vector3());
  model.position.sub(center);
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      // Meshy çıktısı metalness=1 geliyor; karton/tablet için gerçekçi değil
      o.material.metalness = 0;
      o.material.envMapIntensity = 0.9;
      // eğik açılarda yazıların bulanıklaşmaması için anizotropik filtre
      for (const key of ['map', 'normalMap', 'metalnessMap', 'roughnessMap']) {
        const tex = o.material[key];
        if (tex) {
          tex.anisotropy = MAX_ANISO;
          tex.needsUpdate = true;
        }
      }
    }
  });
  return box3.getSize(new THREE.Vector3());
}

document.body.classList.add('is-loading');

Promise.all([load('models/box.web.glb'), load('models/pill.web.glb')]).then(([boxModel, pillModel]) => {
  const size = prepare(boxModel, BOX_SCALE);
  BOX.w = size.x;
  BOX.h = size.y;
  BOX.d = size.z;
  const boxHolder = new THREE.Group();
  boxHolder.add(boxModel);
  boxHolder.position.set(BOX.w / 2, BOX.h / 2, 0);
  pivot.add(boxHolder);

  prepare(pillModel);
  pillSpin.add(pillModel);

  resize();
  initPose();
  buildTimeline();

  document.getElementById('loader').classList.add('is-done');
  document.body.classList.remove('is-loading');
  ScrollTrigger.refresh();
});

function initPose() {
  boxRoot.position.set(L.boxStartX, L.introY, 0);
  boxRoot.scale.setScalar(INTRO_SCALE);
  boxRoot.rotation.y = 0;
  // dönüş merkezi kutunun ortası; pivot ona göre konumlanır
  introSpin.position.set(0, GROUND + BOX.h / 2, 0);
  pivot.position.set(-BOX.w / 2, -BOX.h / 2, 0);
  pivot.rotation.z = 0;
  pillRoot.scale.setScalar(PILL_START_SCALE);
}

/* ------------------------------------------------------------------
   Scroll zaman çizelgesi (toplam ~10 birim)
------------------------------------------------------------------ */
const TAU = Math.PI * 2;
const PILL_TILT = 0.35;

const DEBUG = new URLSearchParams(location.search).has('debug');

function buildTimeline() {
  const $ = (s) => document.querySelector(s);
  const infos = gsap.utils.toArray('.info');
  const progressBar = $('#progressBar');

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: '#takkScroll',
      start: 'top top',
      end: 'bottom bottom',
      scrub: DEBUG ? true : 1.1,
      invalidateOnRefresh: true,
      onUpdate: (self) => gsap.set(progressBar, { scaleY: self.progress }),
    },
  });

  /* --- 0) Açılış: büyük kutu dönerek küçülür ve yerine oturur --- */
  tl.to('#hero', { autoAlpha: 0, y: -40, duration: 0.5 }, 0)
    .to('#scrollHint', { autoAlpha: 0, duration: 0.3 }, 0)
    // başta tam karşıdan bakar (yaw 0), çapraz eksende bir tur dönerek açılı pozuna geçer
    .fromTo(boxRoot.rotation, { y: 0 }, { y: BOX_YAW, duration: INTRO_DUR, ease: 'power2.inOut' }, 0)
    .fromTo(state, { introAngle: INTRO_SPIN }, { introAngle: 0, duration: INTRO_DUR, ease: 'power2.inOut' }, 0)
    .fromTo(boxRoot.scale, { x: INTRO_SCALE, y: INTRO_SCALE, z: INTRO_SCALE }, { x: 1, y: 1, z: 1, duration: INTRO_DUR, ease: 'power2.inOut' }, 0)
    .fromTo(boxRoot.position, { y: () => L.introY }, { y: 0, duration: INTRO_DUR, ease: 'power2.inOut' }, 0)
    .fromTo(ground.material, { opacity: 0 }, { opacity: 0.12, duration: 0.5 }, INTRO_DUR - 0.5)
    .fromTo('#bgWord', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6 }, INTRO_DUR - 0.6)

  /* --- 1) Kutu sağa kayar --- */
    .to('#bgWord', { xPercent: -18, duration: 2.4, ease: 'power1.inOut' }, INTRO_DUR)
    .fromTo(boxRoot.position, { x: () => L.boxStartX }, { x: () => L.boxEndX, duration: 1.6, ease: 'power2.inOut' }, INTRO_DUR)
    // çekilirken geriye doğru hafif yatar, sonra toparlanır
    .to(pivot.rotation, { z: 0.1, duration: 0.8, ease: 'sine.out' }, INTRO_DUR + 0.2)
    .to(pivot.rotation, { z: 0, duration: 0.5, ease: 'sine.inOut' }, INTRO_DUR + 1.0)

  /* --- 2) Kutu yan yatar (devrilme + küçük sekme) --- */
    .to(pivot.rotation, { z: Math.PI / 2, duration: FALL_DUR, ease: 'power3.in' }, FALL_START)
    .to(pivot.rotation, { z: Math.PI / 2 - 0.07, duration: 0.12, ease: 'power1.out' }, FALL_START + FALL_DUR)
    .to(pivot.rotation, { z: Math.PI / 2, duration: 0.18, ease: 'bounce.out' }, FALL_START + FALL_DUR + 0.12)

;

  const DS = FALL_START + HANDOFF; // iniş başlangıcı

  /* --- 4) Sayfa aşağı iner, hap dönerek eşlik eder --- */
  // kamera önce hızlanır (hapı yakalar), sonra yavaşlayarak iner
  tl.fromTo(state, { camY: 0 }, { camY: -CAM_RAMP_DIST, duration: CAM_RAMP, ease: 'power1.in', immediateRender: false }, DS)
    .to(state, { camY: -DESCENT, duration: DESCENT_DUR - CAM_RAMP, ease: 'power1.out' }, DS + CAM_RAMP)
    .to(state, { settle: 1, duration: 1.4, ease: 'sine.inOut' }, DS)
    // düştükten sonra kameraya gelirken yavaşça büyür
    .to(pillRoot.scale, { x: PILL_MID_SCALE, y: PILL_MID_SCALE, z: PILL_MID_SCALE, duration: 1.3, ease: 'sine.inOut' }, DS + 0.15)
    // iniş pozu: hafif eğik, böylece dönerken kalınlığı görünür
    .to(pillSpin.rotation, { x: -PILL_TILT, duration: 1.2, ease: 'sine.inOut' }, DS)
    // "Tanışın" yazısı ilk bilgi gelmeden tamamen kaybolur (üst üste binmesin)
    .fromTo('#dropCaption', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.3 }, FALL_START + 0.3)
    .to('#dropCaption', { autoAlpha: 0, y: -30, duration: 0.3 }, DS + 0.1)
    .to('#bgWord', { autoAlpha: 0, duration: 0.6 }, DS);

  // bilgiler sırayla sol/sağ; hap metnin karşı tarafına kayar
  const slot = DESCENT_DUR / infos.length;
  // salınım fazı: her metnin ortasında (sway = i + 0.5) hap en uçta.
  // Sıralama sol/sağ dönüşümlü olduğu için sin işareti tarafı belirler (sol metin → hap sağda)
  state.swayN = infos.length;
  tl.fromTo(state, { sway: 0 }, { sway: infos.length, duration: slot * infos.length, immediateRender: false }, DS + 0.4);
  infos.forEach((el, i) => {
    const t = DS + 0.5 + i * slot;
    const isLeft = el.classList.contains('info--left');
    const fromX = isLeft ? -50 : 50;
    tl.fromTo(el, { autoAlpha: 0, x: fromX }, { autoAlpha: 1, x: 0, duration: 0.3, ease: 'power2.out' }, t)
      .to(el, { autoAlpha: 0, x: -fromX * 0.4, duration: 0.25, ease: 'power2.in' }, t + slot - 0.35)
      // her bilgide tam 360° dönüş; her tur aynı pozda biter
      .fromTo(pillSpin.rotation, { y: TAU * i }, { y: TAU * (i + 1), duration: slot, ease: 'power1.inOut', immediateRender: false }, t - 0.1);
  });

  /* --- 5) Hap düzleşip ekrana yaklaşır --- */
  const AP = DS + DESCENT_DUR + 0.1;
  tl.to(state, { pillX: () => L.finalX, pillY: () => L.finalY, duration: 1.2, ease: 'power2.inOut' }, AP)
    // son tam takla ile yüzü kameraya döner (tüm açılar 2π'nin katı = düz)
    .to(pillSpin.rotation, { x: -TAU, duration: 1.2, ease: 'power2.out' }, AP)
    .to(state, { pillZ: () => L.camDist - L.fillDist, duration: 1.2, ease: 'power2.inOut' }, AP + 0.05)
    .fromTo('#finale', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.4 }, AP + 0.75)
    // sona gelince hap tutulup çevrilebilir
    .fromTo(state, { dragOK: 0 }, { dragOK: 1, duration: 0.01, immediateRender: false }, AP + 1.1)
    .to({}, { duration: 0.3 }); // sonda küçük bir bekleme

  /* --- 3) Hap devrilen kutunun içinden kayıp düşer (fizik: updatePill) ---
     fallT devrilme anından sahnenin sonuna kadar doğrusal akar */
  const END = tl.duration();
  tl.fromTo(state, { fallT: 0 }, { fallT: END - FALL_START, duration: END - FALL_START, immediateRender: false }, FALL_START);

  if (DEBUG) window.takkTimeline = tl;
}

/* ------------------------------------------------------------------
   Render döngüsü + hafif fare paralaksı
------------------------------------------------------------------ */
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
window.addEventListener('pointermove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
});

/* ------------------------------------------------------------------
   Sonda hapı tutup çevirme (ataletli)
------------------------------------------------------------------ */
const drag = { active: false, x: 0, y: 0, yaw: 0, pitch: 0, vYaw: 0, vPitch: 0 };
const DRAG_SPEED = 0.008; // piksel başına radyan

canvas.addEventListener('pointerdown', (e) => {
  if (state.dragOK < 1) return;
  drag.active = true;
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.vYaw = drag.vPitch = 0;
  canvas.setPointerCapture(e.pointerId);
  stage.classList.add('is-dragging');
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag.active) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.vYaw = dx * DRAG_SPEED;
  // dokunmatikte dikey hareket sayfayı kaydırır; yalnız fareyle eğilir
  drag.vPitch = e.pointerType === 'mouse' ? dy * DRAG_SPEED : 0;
  drag.yaw += drag.vYaw;
  drag.pitch += drag.vPitch;
});
const endDrag = () => {
  drag.active = false;
  stage.classList.remove('is-dragging');
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

const _dq = new THREE.Quaternion();
function updateDrag() {
  stage.classList.toggle('is-draggable', state.dragOK >= 1);
  if (state.dragOK < 1) {
    // sahneden çıkınca hap normal pozuna döner
    drag.active = false;
    drag.yaw *= 0.9;
    drag.pitch *= 0.9;
  } else if (!drag.active) {
    // bırakınca atalet ile dönmeye devam eder, yavaşça durur
    drag.vYaw *= 0.94;
    drag.vPitch *= 0.94;
    drag.yaw += drag.vYaw;
    drag.pitch += drag.vPitch;
  }
  // dünya eksenlerinde: önce yatay (y), sonra dikey (x) çevirme
  pillDrag.quaternion.setFromAxisAngle(AXIS_X, drag.pitch);
  _dq.setFromAxisAngle(AXIS_Y, drag.yaw);
  pillDrag.quaternion.multiply(_dq);
}

const clock = new THREE.Clock();
const bgWord = document.getElementById('bgWord');

function tick() {
  const t = clock.getElapsedTime();
  mouse.sx += (mouse.x - mouse.sx) * 0.05;
  mouse.sy += (mouse.y - mouse.sy) * 0.05;

  camera.position.set(mouse.sx * 0.25, state.camY - mouse.sy * 0.15, L.camDist || 10);
  camera.lookAt(0, state.camY, 0);

  // ışık kamerayla birlikte iner ki gölgeler tutarlı kalsın
  sun.position.set(-3, state.camY + 6, 5);
  sun.target.position.set(0, state.camY, 0);

  introSpin.quaternion.setFromAxisAngle(INTRO_AXIS, state.introAngle);
  updatePill();
  updateDrag();

  // havada süzülme hissi
  pillSpin.position.y = state.camY < -0.5 ? Math.sin(t * 1.6) * 0.04 : 0;

  // arka plan yazısı sahneyle birlikte yukarı kayar
  const pxPerUnit = stage.clientHeight / (2 * (L.camDist || 10) * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  bgWord.style.translate = `0 ${state.camY * pxPerUnit * 0.5}px`;

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

resize();
tick();

window.addEventListener('resize', () => {
  resize();
  ScrollTrigger.refresh();
});
