#!/usr/bin/env node
// Dijital kartvizit üretici.
//   node kartvizit.js                      -> vCard + kart PNG/SVG (QR'lı ve QR'sız) + artifact HTML + site/ (hepsi)
//   node kartvizit.js link-qr <id> <url>   -> cikti/<id>-link-qr.png (1000 px) + .svg
// Tek kaynak: kisiler.json. Bağımlılıklar: npm install (@resvg/resvg-js, qrcode).
'use strict';
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { Resvg } = require('@resvg/resvg-js');

const KOK = __dirname;
const FONTLAR = ['Regular', 'Medium', 'SemiBold', 'Bold'].map(w => path.join(KOK, 'fonts', `Inter-${w}.otf`));
const RENK = { gece: '#031E4A', lacivert: '#0C3B78', camgobegi: '#04AEE8', orta: '#1D5FA0', cizgi: '#D5E3EF' };
const FONT = "Inter, 'Segoe UI', Roboto, Arial, sans-serif";

const veri = JSON.parse(fs.readFileSync(path.join(KOK, 'kisiler.json'), 'utf8'));

// ---------- yardımcılar ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vEsc = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const yaz = (p, d) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, d); };
const telGoster = t => t.replace(/^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/, '+90 $1 $2 $3 $4');
const webGoster = u => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
const tamAd = k => `${k.ad} ${k.soyad}`;

// charset=true: ASCII dışı karakter içeren metin alanlarına CHARSET=UTF-8 eklenir (.vcf dosyası
// ve sayfadan indirilen kişi kartı). QR içeriğinde eklenmez: orada karakter setini ECI 26 bildirir,
// QR'ı çözen uygulama rehbere zaten Unicode metin verir; 14 baytlık parametre yalnızca QR'ı büyütürdü.
function vcard(k, charset = false) {
  const alan = (ad, deger) => `${ad}${charset && /[^\x00-\x7F]/.test(deger) ? ';CHARSET=UTF-8' : ''}:${deger}`;
  return [
    'BEGIN:VCARD', 'VERSION:3.0',
    alan('N', `${vEsc(k.soyad)};${vEsc(k.ad)};;;`),
    alan('FN', vEsc(tamAd(k))),
    alan('ORG', vEsc(veri.sirket)),
    alan('TITLE', vEsc(k.unvan)),
    `TEL;TYPE=CELL:${k.telefon}`,
    `EMAIL;TYPE=INTERNET:${k.eposta}`,
    `URL:${veri.web}`,
    'END:VCARD', ''
  ].join('\r\n');
}

// ECI 26 (UTF-8) işareti. qrcode paketi ECI desteklemediği için segment listesine sahte bir segment
// eklenir: createData her segmentte mode.bit (4 bit) + getLength() (ccBits) + write() yazar;
// bu segment yalnızca 0111 + 00011010 (12 bit) üretir. Sürüm hesabı da bu 12 biti sayar.
const Segmentler = require('qrcode/lib/core/segments');
class EciSegment {
  constructor(no) { this.mode = { id: 'ECI', bit: 0b0111, ccBits: [8, 8, 8] }; this.no = no; }
  getLength() { return this.no; }   // 0-127 arası tek baytlık ECI göstergesi
  getBitsLength() { return 0; }
  write() {}
}
if (!Segmentler.__eci) {
  const asil = Segmentler.fromArray;
  Segmentler.fromArray = dizi => dizi.flatMap(s => (s instanceof EciSegment ? [s] : asil([s])));
  Segmentler.__eci = true;
}
// Tek bayt (UTF-8) segmentli QR: karışık segmentleri bazı okuyucular çözemiyor.
// ASCII dışı karakter varsa başa ECI 26 konur; böylece zbar gibi kodlama tahmin eden okuyucular da doğru okur.
const qrOlustur = (metin, ecc) => {
  const seg = [{ data: Buffer.from(metin, 'utf8'), mode: 'byte' }];
  if (/[^\x00-\x7F]/.test(metin)) seg.unshift(new EciSegment(26));
  return QRCode.create(seg, { errorCorrectionLevel: ecc });
};

// QR matrisini tek bir SVG path'ine çevirir (yatay koşular birleştirilir).
function qrYol(metin, ecc, x0, y0, modul) {
  const qr = qrOlustur(metin, ecc);
  const n = qr.modules.size, d = qr.modules.data;
  let p = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!d[y * n + x]) continue;
      let w = 1; while (x + w < n && d[y * n + x + w]) w++;
      p += `M${x0 + x * modul} ${y0 + y * modul}h${w * modul}v${modul}h${-w * modul}z`;
      x += w - 1;
    }
  }
  return { n, yol: p };
}

// Logo SVG'sini kimlikleri önekleyerek iç içe <svg> olarak gömer.
function logo(dosya, onek, x, y, yukseklik) {
  const ham = fs.readFileSync(path.join(KOK, 'logolar', dosya), 'utf8');
  const vb = ham.match(/viewBox="([^"]+)"/)[1];
  const [, , vw, vh] = vb.split(/\s+/).map(Number);
  let ic = ham.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title>[\s\S]*?<\/title>/, '').replace(/<metadata>[\s\S]*?<\/metadata>/g, '');
  ic = ic.replace(/\bid="([^"]+)"/g, `id="${onek}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${onek}$1)`).replace(/href="#([^"]+)"/g, `href="#${onek}$1"`);
  const gen = yukseklik * vw / vh;
  return { gen, svg: `<svg x="${x}" y="${y}" width="${gen.toFixed(1)}" height="${yukseklik}" viewBox="${vb}">${ic}</svg>` };
}

const IKON = {
  tel: '<path fill="#fff" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25c1.1.37 2.3.57 3.6.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/>',
  posta: '<g fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/></g>',
  web: '<g fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></g>'
};

// ---------- kartvizit (1700 x 1000) ----------
// qrli=false: QR paneli ve okutma yazısı olmadan, boşalan sağ alt köşeye ikinci halka deseni (site/ için).
function kartSvg(k, qrli = true) {
  const W = 1700, H = 1000;
  const dna = logo('DNACotton.svg', 'dna-', 110, 80, 230);
  const txs = logo('TXS.svg', 'txs-', 110 + dna.gen + 80, 132, 130);
  // DNACotton diskinden türetilmiş çeyrek halka deseni; (ox, oy) merkez, a0 başlangıç açısı.
  // Sağ üst: merkez (W, 0), açı 90-180 derece. QR'sız kartta ek olarak sağ alt: merkez (W, 872), 180-270 derece.
  const halka = (ox, oy, a0, tohum) => {
  let desen = '';
  let s = tohum;
  const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let h = 0; h < 4; h++) {
    const r = 170 + h * 62, adet = 5 + h * 3;
    for (let i = 0; i < adet; i++) {
      const a = a0 + (i + 0.5) * (Math.PI / 2) / adet;
      if (rnd() < 0.28) continue;
      const cx = ox + r * Math.cos(a), cy = oy + r * Math.sin(a), b = 34 - h * 2;
      const renk = rnd() < 0.5 ? RENK.camgobegi : RENK.lacivert;
      desen += `<rect x="${(cx - b / 2).toFixed(1)}" y="${(cy - b / 2).toFixed(1)}" width="${b}" height="${b}" rx="4" fill="${renk}" opacity="${(0.16 + rnd() * 0.12).toFixed(2)}" transform="rotate(${(a * 180 / Math.PI + 90).toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"/>`;
    }
  }
  return desen;
  };
  const desen = halka(W, 0, Math.PI / 2, 7) + (qrli ? '' : halka(W, 872, Math.PI, 11));
  // QR paneli: sağ alt, 460 px (sağ ve alt kenar eskisiyle aynı), tam sayı modül boyutu.
  // 460 px ile sürüm 11-12 QR'da modül 6 px olur (420 px'te 5 px idi): küçültülmüş görselde daha iyi okunur.
  const PX = 1150, PY = 390, PS = 460;
  const tmp = qrOlustur(vcard(k), 'M').modules.size;
  const modul = Math.floor((PS - 20) / (tmp + 8)); // en az 4 modül sessiz bölge + panel kenarı
  const qrBoy = tmp * modul;
  const qx = PX + Math.round((PS - qrBoy) / 2), qy = PY + Math.round((PS - qrBoy) / 2);
  const qr = qrYol(vcard(k), 'M', qx, qy, modul);

  const satir = (ikon, metin, y) => `
  <g transform="translate(110 ${y - 34})"><circle cx="24" cy="24" r="24" fill="${RENK.lacivert}"/><g transform="translate(10 10) scale(1.17)">${IKON[ikon]}</g></g>
  <text x="182" y="${y}" font-size="36" font-weight="500" fill="${RENK.gece}">${esc(metin)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <title>${esc(tamAd(k))} - ${esc(veri.sirket)}</title>
  <defs><linearGradient id="bant" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${RENK.gece}"/><stop offset="1" stop-color="${RENK.lacivert}"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="#fff"/>
  <g>${desen}</g>
  ${dna.svg}
  <rect x="${110 + dna.gen + 39}" y="110" width="2" height="170" fill="${RENK.cizgi}"/>
  ${txs.svg}
  <text x="110" y="478" font-size="92" font-weight="700" fill="${RENK.gece}" letter-spacing="-1.5">${esc(tamAd(k))}</text>
  <text x="112" y="540" font-size="38" font-weight="500" fill="${RENK.orta}">${esc(k.unvan)}</text>
  ${satir('tel', telGoster(k.telefon), 660)}
  ${satir('posta', k.eposta, 736)}
  ${satir('web', webGoster(veri.web), 812)}
  <rect x="0" y="872" width="${W}" height="8" fill="${RENK.camgobegi}"/>
  <rect x="0" y="880" width="${W}" height="120" fill="url(#bant)"/>
  <text x="110" y="952" font-size="36" font-weight="600" fill="#fff">${esc(veri.sirket)}</text>
  ${qrli ? `<rect x="${PX}" y="${PY}" width="${PS}" height="${PS}" rx="22" fill="#fff" stroke="${RENK.cizgi}" stroke-width="3"/>
  <path d="${qr.yol}" fill="${RENK.gece}" shape-rendering="crispEdges"/>
  <text x="${PX + PS / 2}" y="952" font-size="27" font-weight="500" fill="#fff" text-anchor="middle">Rehbere eklemek için okutun</text>` : ''}
</svg>
`;
}

function pngYap(svg) {
  const r = new Resvg(svg, { font: { fontFiles: FONTLAR, loadSystemFonts: false, defaultFontFamily: 'Inter' }, shapeRendering: 2 });
  return r.render().asPng();
}

// ---------- link QR ----------
function linkQr(id, url) {
  if (!id || !/^https?:\/\//.test(url || '')) {
    console.error('Kullanım: node kartvizit.js link-qr <kisi-id> <https://...>');
    process.exit(1);
  }
  if (!veri.kisiler.some(k => k.id === id)) console.warn(`Uyarı: "${id}" kisiler.json içinde yok; yine de üretiliyor.`);
  const W = 1000;
  const n = qrOlustur(url, 'Q').modules.size;
  const modul = Math.floor(W / (n + 8));
  const boy = n * modul, o = Math.round((W - boy) / 2);
  const qr = qrYol(url, 'Q', o, o, modul);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}" viewBox="0 0 ${W} ${W}"><rect width="${W}" height="${W}" fill="#fff"/><path d="${qr.yol}" fill="#000" shape-rendering="crispEdges"/></svg>\n`;
  yaz(path.join(KOK, 'cikti', `${id}-link-qr.svg`), svg);
  yaz(path.join(KOK, 'cikti', `${id}-link-qr.png`), pngYap(svg));
  console.log(`cikti/${id}-link-qr.png ve .svg yazıldı (${n}x${n} modül, ${modul} px/modül, ECC Q)`);
}

// ---------- tek dosyalık sayfa ----------
function sayfa(k, png, vcf) {
  const ad = tamAd(k);
  const kopya = [ad, k.unvan, veri.sirket, `Tel: ${telGoster(k.telefon)}`, `E-posta: ${k.eposta}`, `Web: ${veri.web}`].join('\n');
  const js = JSON.stringify({ ad, id: k.id, vcf, kopya }).replace(/</g, '\\u003c');
  const ik = (n, renk) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${IKON[n].replace(/#fff/g, renk)}</svg>`;
  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(ad)} kartvizit</title>
<meta name="claude:search" content="Dijital kartvizit sayfası. Kartvizit görseli, kişi bilgileri ve rehbere ekleme, görseli kaydetme, arama, e-posta ve bilgileri kopyalama düğmeleri içerir. Lacivert ve camgöbeği tonlarında, telefona uygun tek sayfa.">
<style>
/* VOICE  sakin, kurumsal: elden verilen bir kartvizit
   IDEA   basılı kartın kendisi; sayfa onun zarfı gibi davranır
   PICTURE kartvizit görseli, ekranın üst yarısında tam genişlik
   COLOUR beyaz zemin, gece laciverti bant, camgöbeği ince vurgu
   TYPE   sistem sans (Inter varsa), dış font yok
   LAYOUT bant içinde ad + kart; altında düğmeler, sonra düz metin bilgiler */
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#061632);--ink:light-dark(#031E4A,#E8F1FA);--sub:light-dark(#1D5FA0,#9FD3F0);--band:light-dark(#031E4A,#020F26);--line:light-dark(#D5E3EF,#1E3A63);--btn:light-dark(#0C3B78,#04AEE8);--btnink:light-dark(#ffffff,#031E4A);--card:light-dark(#F4F8FC,#0A2148)}
:root{--odak:light-dark(#0284C7,#04AEE8)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html,body{margin:0}
body{background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-x:clip}
.ust{background:var(--band);color:#fff;padding:28px max(5vw,16px) 0;border-bottom:6px solid #04AEE8}
.ic{max-width:760px;margin:0 auto}
h1{font-size:clamp(30px,6vw,44px);line-height:1.05;letter-spacing:-.02em;margin:0 0 6px;text-wrap:balance}
.unvan{margin:0 0 4px;color:#BFE6F8;font-size:17px}
.sirket{margin:0 0 22px;color:#ffffff;opacity:.85;font-size:15px}
.kart{display:block;width:100%;height:auto;border-radius:14px 14px 0 0;box-shadow:0 -1px 0 rgba(255,255,255,.15);-webkit-touch-callout:default;user-select:auto}
main{padding:24px max(5vw,16px) 40px}
.dug{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 14px}
.dug>*{flex:1 1 calc(33.333% - 10px)}
.dug>.ana,.dug>#kaydet{flex-basis:calc(50% - 10px)}
.dug a,.dug button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:10px 12px;border-radius:12px;font-family:inherit;font-size:16px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;cursor:pointer;border:2px solid var(--btn);background:transparent;color:var(--ink)}
.dug .ana{background:var(--btn);color:var(--btnink)}
.dug a:focus-visible,.dug button:focus-visible,textarea:focus-visible{outline:3px solid var(--odak);outline-offset:2px}
.dug button:active,.dug a:active{transform:translateY(1px)}
[hidden]{display:none!important}
.ipucu{margin:0 0 14px;padding:12px 14px;border-radius:12px;background:var(--card);border:1px solid var(--line);font-size:15px}
.durum{min-height:1.5em;margin:0 0 18px;font-size:15px;color:var(--sub)}
dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 16px;margin:0;padding:18px;border-radius:14px;background:var(--card);border:1px solid var(--line)}
dt{color:var(--sub);font-size:15px}
dd{margin:0;font-weight:500;overflow-wrap:anywhere}
dd a{color:inherit}
h2{font-size:19px;margin:28px 0 10px}
textarea{width:100%;min-height:150px;font:15px/1.5 ui-monospace,Menlo,Consolas,monospace;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
footer{padding:0 max(5vw,16px) 32px;font-size:14px;color:var(--sub)}
@media(max-width:600px){.dug>*{flex-basis:calc(50% - 5px)}.dug>.ana,.dug>#kaydet{flex-basis:100%}}
.dug svg{flex:none}
@media(max-width:420px){dl{grid-template-columns:minmax(0,1fr);gap:2px}dd{margin-bottom:8px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
</head>
<body>
<header class="ust"><div class="ic">
<h1>${esc(ad)}</h1>
<p class="unvan">${esc(k.unvan)}</p>
<p class="sirket">${esc(veri.sirket)}</p>
<img class="kart" id="kart" width="1700" height="1000" alt="${esc(ad)} kartvizit görseli: ${esc(k.unvan)}, ${esc(telGoster(k.telefon))}, ${esc(k.eposta)}" src="data:image/png;base64,${png.toString('base64')}">
</div></header>
<main><div class="ic">
<div class="dug">
<button type="button" class="ana" id="rehber" hidden>${ik('posta', 'currentColor').replace(/<g[\s\S]*<\/g>/, '<g fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.3-6.5 8-6.5s7 2 8 6.5"/></g>')}Rehbere Ekle</button>
<button type="button" id="kaydet" hidden>${ik('web', 'currentColor').replace(/<g[\s\S]*<\/g>/, '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/></g>')}Kartviziti Kaydet</button>
<a href="tel:${esc(k.telefon)}">${ik('tel', 'currentColor')}Ara</a>
<a href="mailto:${esc(k.eposta)}">${ik('posta', 'currentColor')}E-posta</a>
<button type="button" id="kopyala">${ik('web', 'currentColor').replace(/<g[\s\S]*<\/g>/, '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/></g>')}Bilgileri Kopyala</button>
</div>
<p class="ipucu" id="ipucu"><span id="ipucuKaydet">Kartviziti kaydetmek için görsele uzun basın (bilgisayarda sağ tıklayın) ve "Resmi kaydet"i seçin. </span><span id="ipucuRehber">Rehbere eklemek için kart üzerindeki QR'ı telefon kamerasıyla okutun veya "Bilgileri Kopyala"yı kullanın.</span></p>
<p class="durum" id="durum" role="status" aria-live="polite"></p>
<div id="yedek" hidden><label for="metin">Bilgiler aşağıda seçili; kopyalayın:</label><textarea id="metin" readonly></textarea></div>
<h2>İletişim bilgileri</h2>
<dl>
<dt>Ad soyad</dt><dd>${esc(ad)}</dd>
<dt>Unvan</dt><dd>${esc(k.unvan)}</dd>
<dt>Şirket</dt><dd>${esc(veri.sirket)}</dd>
<dt>Telefon</dt><dd><a href="tel:${esc(k.telefon)}">${esc(telGoster(k.telefon))}</a></dd>
<dt>E-posta</dt><dd><a href="mailto:${esc(k.eposta)}">${esc(k.eposta)}</a></dd>
<dt>Web</dt><dd><a href="${esc(veri.web)}">${esc(webGoster(veri.web))}</a></dd>
</dl>
</div></main>
<footer><div class="ic">Ara ve E-posta bazı cihazlarda açılmayabilir; bilgiler yukarıda metin olarak da yazılıdır.</div></footer>
<script>
{
  const K = ${js};
  const $ = id => document.getElementById(id);
  const durum = m => { $('durum').textContent = m; };
  let indir = null; // {kaydet(ad, veri)} ya da null

  const pngBayt = () => {
    const b64 = $('kart').src.split(',')[1];
    const s = atob(b64), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  };
  // İpucu cümleleri yalnızca karşılığı olan düğme görünmüyorsa gösterilir.
  const ipucuGuncelle = () => {
    $('ipucuKaydet').hidden = !$('kaydet').hidden;
    $('ipucuRehber').hidden = !$('rehber').hidden;
    $('ipucu').hidden = !$('kaydet').hidden && !$('rehber').hidden;
  };
  const goster = (rehber) => { $('rehber').hidden = !rehber; $('kaydet').hidden = false; ipucuGuncelle(); };

  // 1) Claude artifact görünümü: downloads yeteneği. İzin listesinde .vcf olmadığı için
  //    Rehbere Ekle hiç gösterilmez; yerine QR / Bilgileri Kopyala notu kalır.
  const cl = window.claude;
  if (cl && typeof cl.use === 'function') {
    Promise.resolve().then(() => cl.use('downloads')).then(d => {
      if (d && typeof d.save === 'function') {
        indir = { kaydet: (ad, veri) => d.save({ filename: ad, data: veri }) };
        goster(false);
      }
    }).catch(() => {});
  } else if (!cl && 'download' in document.createElement('a')) {
    // 2) Sayfa kendi sunucusunda / yerelde açıldıysa: klasik indirme bağlantısı
    indir = {
      kaydet: (ad, veri) => new Promise(res => {
        const tip = ad.endsWith('.vcf') ? 'text/vcard;charset=utf-8' : 'image/png';
        const url = URL.createObjectURL(new Blob([veri], { type: tip }));
        const a = document.createElement('a'); a.href = url; a.download = ad;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000); res({ status: 'saved' });
      })
    };
    goster(true);
  }

  const hata = (e, tur) => {
    const c = e && e.code;
    if (c === 'declined') return durum('İndirme iptal edildi.');
    if (c === 'rate_limited') return durum('Biraz bekleyip tekrar deneyin.');
    if (tur === 'vcf' && (c === 'rejected_extension' || c === 'extension_not_enabled')) {
      $('rehber').hidden = true; ipucuGuncelle();
      return durum('Bu görünüm .vcf dosyası indirmeye izin vermiyor. Görselin sağ altındaki QR ile ya da "Bilgileri Kopyala" ile ekleyin.');
    }
    if (c === 'host_unavailable') durum('Bu uygulama dosya kaydedemiyor; sayfayı tarayıcıda açın ya da görsele uzun basın.');
    else durum('İndirme bu görünümde çalışmadı; görsele uzun basarak kaydedin.');
    $('rehber').hidden = true; $('kaydet').hidden = true; ipucuGuncelle();
  };

  $('rehber').addEventListener('click', () => {
    if (!indir) return;
    durum('');
    indir.kaydet(K.id + '.vcf', K.vcf).then(() => durum('Kişi kartı (.vcf) indirildi; açıp "Kişi ekle"ye dokunun.'), e => hata(e, 'vcf'));
  });
  $('kaydet').addEventListener('click', () => {
    if (!indir) return;
    durum('');
    indir.kaydet(K.id + '-kartvizit.png', pngBayt()).then(() => durum('Kartvizit görseli kaydedildi.'), e => hata(e, 'png'));
  });
  $('kopyala').addEventListener('click', () => {
    const yedek = () => {
      $('yedek').hidden = false; const t = $('metin'); t.value = K.kopya; t.focus(); t.select();
      durum('Otomatik kopyalama kullanılamadı; metin seçildi.');
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(K.kopya).then(() => durum('Bilgiler panoya kopyalandı.'), yedek);
      } else yedek();
    } catch (e) { yedek(); }
  });
}
</script>
</body>
</html>
`;
}

// ---------- statik site (claude.ai dışında, ör. GitHub Pages) ----------
// site/<id>/index.html yalnızca kart görseli + "Rehbere Kaydet" bağlantısı (<id>.vcf). JS yok, dış istek yok.
function siteSayfa(k) {
  // önbellek kırıcı: kişi bilgisi değişince adres değişir, telefon eski görseli göstermez
  const v = require('crypto').createHash('sha1').update(JSON.stringify([k, veri.sirket, veri.web])).digest('hex').slice(0, 8);
  const ad = tamAd(k);
  const alt = `${ad}, ${k.unvan}, ${veri.sirket}. Telefon: ${telGoster(k.telefon)}. E-posta: ${k.eposta}`;
  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(ad)} | ${esc(veri.sirket)}</title>
<meta name="description" content="${esc(ad)}, ${esc(k.unvan)} - dijital kartvizit">
<meta property="og:title" content="${esc(ad)} | ${esc(veri.sirket)}">
<meta property="og:image" content="kart.png?v=${v}">
<meta name="theme-color" content="${RENK.gece}">
<link rel="icon" href="data:,">
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{min-height:100vh;min-height:100svh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(24px,5vh,44px);padding:max(20px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:${RENK.gece};background:radial-gradient(120% 80% at 50% 0%,${RENK.lacivert} 0%,${RENK.gece} 70%);color:#fff;font:16px/1.4 Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-x:hidden}
img{display:block;width:min(100%,960px,calc((100vh - 170px) * 1.7));width:min(100%,960px,calc((100svh - 170px) * 1.7));height:auto;border-radius:clamp(8px,1.6vw,18px);box-shadow:0 18px 48px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.08)}
a{display:inline-flex;align-items:center;justify-content:center;gap:12px;min-height:60px;min-width:min(100%,300px);padding:14px 32px;border-radius:999px;background:${RENK.camgobegi};color:${RENK.gece};font-size:19px;font-weight:700;letter-spacing:.01em;text-decoration:none;box-shadow:0 8px 24px rgba(4,174,232,.35)}
a:hover{background:#29BDF0}
a:active{transform:translateY(1px)}
a:focus-visible{outline:3px solid #fff;outline-offset:3px}
svg{flex:none}
</style>
</head>
<body>
<img src="kart.png?v=${v}" width="1700" height="1000" alt="${esc(alt)}">
<a href="${esc(k.id)}.vcf?v=${v}" type="text/vcard"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10" cy="8" r="4"/><path d="M3 21c.9-4.2 3.8-6.3 7-6.3s6.1 2.1 7 6.3M19 8v6M16 11h6"/></g></svg>Rehbere Kaydet</a>
</body>
</html>
`;
}

const SITE_KOK = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(veri.sirket)}</title>
<style>html,body{margin:0;min-height:100%;background:${RENK.gece}}</style>
</head>
<body></body>
</html>
`;

// ---------- hepsi ----------
function hepsi() {
  for (const k of veri.kisiler) {
    const vcf = vcard(k, true); // dosya: CHARSET=UTF-8 ile; kart QR: vcard(k) + ECI 26
    yaz(path.join(KOK, 'cikti', `${k.id}.vcf`), vcf);
    const svg = kartSvg(k);
    yaz(path.join(KOK, 'cikti', 'kart', `${k.id}.svg`), svg);
    const png = pngYap(svg);
    yaz(path.join(KOK, 'cikti', 'kart', `${k.id}.png`), png);
    const html = sayfa(k, png, vcf);
    yaz(path.join(KOK, 'artifacts', `${k.id}.html`), html);
    const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
    // QR'sız kart + statik site
    const svgQ = kartSvg(k, false);
    yaz(path.join(KOK, 'cikti', 'kart-qrsiz', `${k.id}.svg`), svgQ);
    const pngQ = pngYap(svgQ);
    yaz(path.join(KOK, 'cikti', 'kart-qrsiz', `${k.id}.png`), pngQ);
    yaz(path.join(KOK, 'site', k.id, 'index.html'), siteSayfa(k));
    yaz(path.join(KOK, 'site', k.id, `${k.id}.vcf`), vcf);
    yaz(path.join(KOK, 'site', k.id, 'kart.png'), pngQ);
    console.log(`${k.id}: vcf, kart png/svg (QR'lı + QR'sız), artifacts/${k.id}.html (${kb} KB), site/${k.id}/`);
    if (Buffer.byteLength(html) >= 1024 * 1024) console.warn(`  UYARI: ${k.id}.html 1 MB sınırını aşıyor`);
  }
  yaz(path.join(KOK, 'site', 'index.html'), SITE_KOK);
  yaz(path.join(KOK, 'site', '.nojekyll'), '');
}

const [komut, ...arg] = process.argv.slice(2);
if (!komut || komut === 'hepsi') hepsi();
else if (komut === 'link-qr') linkQr(arg[0], arg[1]);
else { console.error('Komutlar: hepsi | link-qr <id> <url>'); process.exit(1); }
