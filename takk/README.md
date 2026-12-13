# takk — scroll animasyonu

takk sitesine eklenecek 3D scroll animasyon bölümü (Three.js + GSAP ScrollTrigger). Build adımı yok.

## Çalıştırma

Gerekenler: [Node.js](https://nodejs.org) (18+) ve [Git](https://git-scm.com). `npm install` gerekmez.

```bash
npm run dev      # sunucuyu başlatır, tarayıcıyı açar (http://localhost:8000)
npm run update   # son değişiklikleri çeker (git pull)
```

Komutlar repo kök klasöründe çalıştırılır. Dosya kaydedildiğinde sayfa kendiliğinden yenilenir.
Farklı port için (PowerShell): `$env:PORT=8080; npm run dev`

## Sahne akışı (scroll ile)

0. **Açılış** — kutunun üst kısmı ekranın alt ortasında, büyük ve tam karşıdan; üstünde slogan.
   Scroll'la kutu çapraz bir eksende bir tur dönerek küçülür ve yerine oturur, arkada dev "takk" yazısı belirir.
1. **Kutu sağa kayar**, çekilirken hafif geriye yatar.
2. **Kutu yan devrilir** (küçük sekme ile).
3. **Tablet devrilen kutunun içinden düşer** — kutuyla birlikte döner, ağızdan kayar, kutunun hızını
   alıp yerçekimiyle takla atarak aşağı düşer. Kamera onu yakalar.
4. **Sayfa aşağı iner**, tablet her bilgi metninde tam 360° döner; bilgiler sırayla solda/sağda belirir.
5. **Tablet düzleşir ve ekrana yaklaşır** — "Tek tablet. Tam ferahlık."
   Sonda tablet fareyle/parmakla tutulup çevrilebilir (bırakınca ataletle yavaşlar).

Devamı (`section.next`) sonra tasarlanacak.

## Dosyalar

| Dosya | Açıklama |
| --- | --- |
| `index.html` | Bölüm işaretlemesi (`section.takk-scroll`) ve metinler |
| `css/style.css` | Stil; `.takk-scroll` yüksekliği animasyonun scroll uzunluğunu belirler |
| `js/main.js` | 3D sahne + scroll zaman çizelgesi (`buildTimeline`) |
| `models/*.web.glb` | Web için sıkıştırılmış modeller (2048px WebP doku) |
| `models/source/` | Meshy'den gelen orijinal modeller |
| `vendor/` | three@0.169.0 ve gsap@3.12.5 (yerel kopya) |

## Ayar noktaları (`js/main.js`)

- Zamanlama: `buildTimeline()` içindeki sayılar zaman çizelgesi konumlarıdır (toplam ~10 birim).
- Açılış: `INTRO_SCALE` (büyüklük), `INTRO_TOP_Y` (kutu üst kenarının yüksekliği), `INTRO_SPIN` (dönüş miktarı),
  `INTRO_AXIS` (çapraz dönüş ekseni).
- Sondaki çevirme: `DRAG_SPEED`.
- `BOX_SCALE` — kutunun boyutu; `L.boxEndX` — sağa gideceği mesafe.
- Hap düşüşü: `RELEASE` (ağızdan çıkış anı), `GRAVITY`, `VEL_KEEP` (kutudan alınan hız),
  `EXIT_PUSH` (ağızdan dışarı itme), `DRAG_H` (yatay direnç), `TUMBLE` (takla hızı).
- Bilgi metinlerinde salınım: `L.pillSide` (genlik), `updateSway()` (yatma miktarı).
- `DESCENT` — aşağı iniş mesafesi.
- `PILL_START_SCALE` / `PILL_MID_SCALE` — tabletin kutudan çıkarkenki ve inişteki boyutu.
- Bilgi metinleri `index.html` içindeki `.info` elemanlarıdır; sayı değişirse zamanlama otomatik bölünür.
- `?debug` ile açınca scroll yumuşatması kapanır ve zaman çizelgesi `window.takkTimeline` olarak erişilebilir.
