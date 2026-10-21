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
const boxRoot = new THREE.Group();
boxRoot.rotation.y = BOX_YAW;
const pivot = new THREE.Group();
boxRoot.add(pivot);
scene.add(boxRoot);

const pillRoot = new THREE.Group(); // pozisyon + ölçek
const pillSpin = new THREE.Group(); // dönüş
pillRoot.add(pillSpin);
pillRoot.visible = false;
scene.add(pillRoot);

const BOX_SCALE = 1.4; // kutunun ekrandaki boyutu
const PILL_START_SCALE = 0.15; // kutudan çıkarken küçük, inişte büyür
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
// follow=1 iken hap kameraya bağlanır: y = camY + pillRel
const state = { camY: 0, follow: 0, pillRel: 0 };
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
  // kutunun sağa kayacağı yer: dik dururken ekrandan taşmasın,
  // devrildikten sonra sol ucu da ekranda kalsın
  const maxRight = halfW - BOX.w * 0.65;
  const minRight = -halfW + BOX.h + BOX.w * 0.5 + 0.2;
  L.boxEndX = Math.max(Math.min(halfW * 0.85, maxRight), Math.min(minRight, maxRight));
  L.pillSide = Math.min(halfW * 0.32, 1.6); // bilgi yazıları açıkken hap'ın kayması
  if (aspect < 0.8) L.pillSide = 0;

  // Kutunun devrildikten sonraki dünya koordinatlarını hesapla
  const r = new THREE.Group();
  r.rotation.y = BOX_YAW;
  r.position.x = L.boxEndX;
  const p = new THREE.Group();
  p.position.set(-BOX.w / 2, GROUND, 0);
  p.rotation.z = Math.PI / 2;
  const b = new THREE.Object3D();
  b.position.set(BOX.w / 2, BOX.h / 2, 0);
  r.add(p);
  p.add(b);
  r.updateMatrixWorld(true);
  L.inside = b.localToWorld(new THREE.Vector3(0, 0, 0));
  L.mouth = b.localToWorld(new THREE.Vector3(0, BOX.h / 2 + 0.3, 0));

  // Son yaklaşmada hap ekranın ~%80'ini doldursun
  const fit = 0.8 * 2 * tan * Math.min(aspect, 1);
  L.fillDist = (1.9 * PILL_MID_SCALE) / fit;

  return { w, h };
}

function resize() {
  const { w, h } = computeLayout();
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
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
  boxRoot.position.x = L.boxStartX;
  pivot.position.set(-BOX.w / 2, GROUND, 0);
  pivot.rotation.z = 0;
  pillRoot.position.copy(L.inside);
  pillRoot.scale.setScalar(PILL_START_SCALE);
  pillRoot.rotation.y = BOX_YAW;
}

/* ------------------------------------------------------------------
   Scroll zaman çizelgesi (toplam ~10 birim)
------------------------------------------------------------------ */
const TAU = Math.PI * 2;
const PILL_TILT = 0.35;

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
      scrub: 1.1,
      invalidateOnRefresh: true,
      onUpdate: (self) => gsap.set(progressBar, { scaleY: self.progress }),
    },
  });

  /* --- 1) Hero kaybolur, kutu sağa kayar --- */
  tl.to('#hero', { autoAlpha: 0, y: -40, duration: 0.5 }, 0)
    .to('#scrollHint', { autoAlpha: 0, duration: 0.3 }, 0)
    .to('#bgWord', { xPercent: -18, duration: 2.4, ease: 'power1.inOut' }, 0)
    .fromTo(boxRoot.position, { x: () => L.boxStartX }, { x: () => L.boxEndX, duration: 1.6, ease: 'power2.inOut' }, 0)
    // çekilirken geriye doğru hafif yatar, sonra toparlanır
    .to(pivot.rotation, { z: 0.1, duration: 0.8, ease: 'sine.out' }, 0.2)
    .to(pivot.rotation, { z: 0, duration: 0.5, ease: 'sine.inOut' }, 1.0)

  /* --- 2) Kutu yan yatar (devrilme + küçük sekme) --- */
    .to(pivot.rotation, { z: Math.PI / 2, duration: 0.7, ease: 'power3.in' }, 1.6)
    .to(pivot.rotation, { z: Math.PI / 2 - 0.07, duration: 0.12, ease: 'power1.out' }, 2.3)
    .to(pivot.rotation, { z: Math.PI / 2, duration: 0.18, ease: 'bounce.out' }, 2.42)

  /* --- 3) Hap kutunun ağzından çıkar ve düşer --- */
    .set(pillRoot, { visible: true }, 2.55)
    .fromTo(
      pillRoot.position,
      { x: () => L.inside.x, y: () => L.inside.y, z: () => L.inside.z },
      { x: () => L.mouth.x, y: () => L.mouth.y, z: () => L.mouth.z, duration: 0.8, ease: 'power2.out', immediateRender: false },
      2.55
    )
    // dışarı çıkarken madeni para gibi yuvarlanır
    .to(pillSpin.rotation, { z: TAU, duration: 0.8, ease: 'power2.out' }, 2.55)
    // ağızdan sekip boşluğa düşer (düşerken tam bir takla)
    .to(pillRoot.position, { x: () => L.mouth.x - 0.9, z: 0.6, duration: 0.9, ease: 'power1.out' }, 3.35)
    .to(pillRoot.position, { y: () => L.mouth.y + 0.35, duration: 0.3, ease: 'power1.out' }, 3.35)
    .to(pillRoot.position, { y: GROUND - 0.6, duration: 0.5, ease: 'power2.in' }, 3.65)
    .to(pillRoot.rotation, { y: 0, duration: 0.9 }, 3.35)
    .to(pillSpin.rotation, { x: -TAU, duration: 0.9, ease: 'power1.in' }, 3.35)
    .fromTo('#dropCaption', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.4 }, 2.6)
    .to('#dropCaption', { autoAlpha: 0, y: -30, duration: 0.4 }, 4.1)

  /* --- 4) Sayfa aşağı iner, hap dönerek eşlik eder --- */
    .to(state, { camY: -DESCENT, duration: 4.6 }, 4.15)
    .set(state, { follow: 1 }, 4.15)
    .fromTo(state, { pillRel: GROUND - 0.6 }, { pillRel: 0, duration: 1.4, ease: 'sine.inOut', immediateRender: false }, 4.15)
    .to(pillRoot.position, { z: 0, duration: 1.4, ease: 'sine.inOut' }, 4.15)
    .to(pillRoot.scale, { x: PILL_MID_SCALE, y: PILL_MID_SCALE, z: PILL_MID_SCALE, duration: 1.4, ease: 'power2.out' }, 4.15)
    // iniş pozu: hafif eğik, böylece dönerken kalınlığı görünür
    .to(pillSpin.rotation, { x: -TAU - PILL_TILT, duration: 0.6, ease: 'sine.inOut' }, 4.15)
    .to('#bgWord', { autoAlpha: 0, duration: 0.6 }, 4.15);

  // bilgiler sırayla sol/sağ; hap metnin karşı tarafına kayar
  const slot = 4.6 / infos.length;
  infos.forEach((el, i) => {
    const t = 4.45 + i * slot;
    const isLeft = el.classList.contains('info--left');
    const fromX = isLeft ? -50 : 50;
    tl.fromTo(el, { autoAlpha: 0, x: fromX }, { autoAlpha: 1, x: 0, duration: 0.3, ease: 'power2.out' }, t)
      .to(el, { autoAlpha: 0, x: -fromX * 0.4, duration: 0.25, ease: 'power2.in' }, t + slot - 0.35)
      .to(pillRoot.position, { x: () => (isLeft ? 1 : -1) * L.pillSide, duration: slot * 0.6, ease: 'sine.inOut', overwrite: false }, t - 0.1)
      // her bilgide tam 360° dönüş; her tur aynı pozda biter
      .fromTo(pillSpin.rotation, { y: TAU * i }, { y: TAU * (i + 1), duration: slot, ease: 'power1.inOut', immediateRender: false }, t - 0.1);
  });

  /* --- 5) Hap düzleşip ekrana yaklaşır --- */
  tl.to(pillRoot.position, { x: 0, duration: 0.6, ease: 'sine.inOut' }, 8.85)
    // son tam takla ile yüzü kameraya döner (tüm açılar 2π'nin katı = düz)
    .to(pillSpin.rotation, { x: -TAU * 2, duration: 1.2, ease: 'power2.out' }, 8.85)
    .to(pillRoot.position, { z: () => L.camDist - L.fillDist, duration: 1.2, ease: 'power2.inOut' }, 8.9)
    .fromTo('#finale', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.4 }, 9.6)
    .to({}, { duration: 0.3 }); // sonda küçük bir bekleme
}

/* ------------------------------------------------------------------
   Render döngüsü + hafif fare paralaksı
------------------------------------------------------------------ */
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
window.addEventListener('pointermove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
});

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

  if (state.follow) pillRoot.position.y = state.camY + state.pillRel;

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
