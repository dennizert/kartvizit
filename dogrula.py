import re
#!/usr/bin/env python3
"""Kart PNG'lerindeki ve link QR'larındaki kodları iki ayrı çözücüyle (OpenCV ve zbar) çözüp
kisiler.json ile karşılaştırır. zbar kodlamayı tahmin eden bir okuyucudur; Türkçe karakterleri
doğru okuması QR'daki ECI 26 (UTF-8) işaretine bağlıdır.
Kurulum: pip install opencv-python pyzbar  +  apt install libzbar0
Ayrıca site/ çıktısını (dosyalar, .vcf eşleşmesi, dış istek yokluğu, QR'sız kart) denetler.
Kullanım: python3 dogrula.py"""
import json, re, sys, pathlib
import cv2

try:
    from pyzbar import pyzbar
except ImportError:  # libzbar0 / pyzbar yoksa doğrulama eksik kalır: hata say
    pyzbar = None

KOK = pathlib.Path(__file__).resolve().parent
veri = json.loads((KOK / "kisiler.json").read_text(encoding="utf-8"))
det = cv2.QRCodeDetector()
CHARSET = ";CHARSET=UTF-8"


def coz_opencv(img):
    metin, _, _ = det.detectAndDecode(img)
    if not metin:  # büyük görselde küçültüp tekrar dene
        metin, _, _ = det.detectAndDecode(cv2.resize(img, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
    return metin or None


def coz_zbar(img):
    sonuc = [s for s in pyzbar.decode(img, symbols=[pyzbar.ZBarSymbol.QRCODE])]
    return sonuc[0].data.decode("utf-8", errors="replace") if sonuc else None


COZUCULER = [("opencv", coz_opencv)] + ([("zbar", coz_zbar)] if pyzbar else [])


def coz(yol, fn):
    img = cv2.imread(str(yol))
    return None if img is None else fn(img)


def alanlar(vcf):
    """Özellik adı -> değer. CHARSET parametresi anahtardan atılır (QR'da yok, .vcf'de var)."""
    d = {}
    for satir in vcf.replace("\r\n", "\n").split("\n"):
        if ":" in satir:
            k, v = satir.split(":", 1)
            d[k.replace(CHARSET, "")] = v
    return d


def vcf_denetle(ham):
    """.vcf dosyası: CRLF, satır <= 75 bayt, ASCII dışı metin içeren her alanda CHARSET=UTF-8."""
    sorun = []
    if "\n" in ham.replace("\r\n", ""):
        sorun.append(".vcf satır sonları CRLF değil")
    for satir in ham.split("\r\n"):
        if len(satir.encode("utf-8")) > 75:
            sorun.append(f".vcf satırı 75 baytı aşıyor: {satir[:30]}…")
        if ":" in satir:
            k, v = satir.split(":", 1)
            if re.search(r"[^\x00-\x7F]", v) and CHARSET not in k:
                sorun.append(f".vcf {k} alanında CHARSET=UTF-8 yok")
    return sorun


if pyzbar is None:
    print("HATA  pyzbar/libzbar0 bulunamadı: zbar denetimi yapılamadı")
hata = 0 if pyzbar else 1
for k in veri["kisiler"]:
    beklenen = {
        "N": f"{k['soyad']};{k['ad']};;;",
        "FN": f"{k['ad']} {k['soyad']}",
        "ORG": veri["sirket"],
        "TITLE": k["unvan"],
        "TEL;TYPE=CELL": k["telefon"],
        "EMAIL;TYPE=INTERNET": k["eposta"],
        "URL": veri["web"],
    }
    vcf_ham = (KOK / "cikti" / f"{k['id']}.vcf").read_bytes().decode("utf-8")
    vcf_dosya = vcf_ham.replace(CHARSET, "")
    for ad, fn in COZUCULER:
        metin = coz(KOK / "cikti" / "kart" / f"{k['id']}.png", fn)
        if not metin:
            print(f"HATA  {k['id']} [{ad}]: QR çözülemedi"); hata += 1; continue
        a = alanlar(metin)
        farklar = [f"{alan}: '{a.get(alan)}' != '{v}'" for alan, v in beklenen.items() if a.get(alan) != v]
        if vcf_dosya.replace("\r\n", "\n").strip() != metin.replace("\r\n", "\n").strip():
            farklar.append(".vcf dosyası (CHARSET hariç) QR içeriğiyle aynı değil")
        if farklar:
            hata += 1; print(f"HATA  {k['id']} [{ad}]: " + "; ".join(farklar))
        else:
            print(f"TAMAM {k['id']} [{ad}]: {len(beklenen)} alan birebir eşleşti")
    sorun = vcf_denetle(vcf_ham)
    if sorun:
        hata += 1; print(f"HATA  {k['id']} .vcf: " + "; ".join(sorun))
    else:
        print(f"TAMAM {k['id']} .vcf: CRLF, ≤75 bayt, CHARSET=UTF-8")
    link = KOK / "cikti" / f"{k['id']}-link-qr.png"
    if link.exists():
        for ad, fn in COZUCULER:
            print(f"      link QR [{ad}] -> {coz(link, fn)}")


# ---------- statik site (site/) ve QR'sız kart ----------
DIS_ISTEK = re.compile(r"""(?:src|href|content|action|poster|srcset)\s*=\s*["']?\s*(?:https?:)?//|url\(\s*["']?\s*(?:https?:)?//|@import""", re.I)


def site_denetle(k, beklenen):
    sorun = []
    d = KOK / "site" / k["id"]
    for ad in ("index.html", f"{k['id']}.vcf", "kart.png"):
        if not (d / ad).is_file():
            sorun.append(f"site/{k['id']}/{ad} yok")
    if sorun:
        return sorun
    vcf = (d / f"{k['id']}.vcf").read_bytes().decode("utf-8")
    if vcf != (KOK / "cikti" / f"{k['id']}.vcf").read_bytes().decode("utf-8"):
        sorun.append("site .vcf, cikti/ .vcf ile aynı değil")
    if not vcf.startswith("BEGIN:VCARD\r\nVERSION:3.0\r\n") or not vcf.rstrip().endswith("END:VCARD"):
        sorun.append(".vcf BEGIN/VERSION/END hatalı")
    if "PHOTO" in vcf:
        sorun.append(".vcf içinde PHOTO var")
    sorun += vcf_denetle(vcf)
    a = alanlar(vcf)
    sorun += [f".vcf {alan}: '{a.get(alan)}' != '{v}'" for alan, v in beklenen.items() if a.get(alan) != v]
    html = (d / "index.html").read_text(encoding="utf-8")
    if DIS_ISTEK.search(html):
        sorun.append(f"HTML'de dış istek: {DIS_ISTEK.search(html).group(0)}")
    if not re.search(r'href="' + re.escape(k["id"]) + r'\.vcf(\?v=[0-9a-f]+)?"', html):
        sorun.append("Rehbere Kaydet bağlantısı yok")
    if not re.search(r'src="kart\.png(\?v=[0-9a-f]+)?"', html) or not re.search(r'property="og:image" content="kart\.png(\?v=[0-9a-f]+)?"', html):
        sorun.append("kart.png / og:image bağlantısı yok")
    alt = re.search(r'<img[^>]*\balt="([^"]*)"', html)
    tel = re.sub(r"^\+90(\d{3})(\d{3})(\d{2})(\d{2})$", r"+90 \1 \2 \3 \4", k["telefon"])
    if not alt or not all(x in alt.group(1) for x in (f"{k['ad']} {k['soyad']}", k["unvan"], tel, k["eposta"])):
        sorun.append("img alt metni ad/unvan/telefon/e-posta içermiyor")
    if html.count("<a ") != 1 or "<button" in html or "<script" in html:
        sorun.append("sayfada tek bağlantı dışında öğe/JS var")
    for ad, fn in COZUCULER:  # QR'sız kartta QR bulunmamalı
        for yol in (d / "kart.png", KOK / "cikti" / "kart-qrsiz" / f"{k['id']}.png"):
            if coz(yol, fn):
                sorun.append(f"{yol.name} [{ad}] içinde QR bulundu")
    # Bayt değil piksel karşılaştırması: resvg aynı görseli farklı sıkıştırmayla yazabiliyor.
    p1 = cv2.imread(str(d / "kart.png"), cv2.IMREAD_UNCHANGED)
    p2 = cv2.imread(str(KOK / "cikti" / "kart-qrsiz" / f"{k['id']}.png"), cv2.IMREAD_UNCHANGED)
    if p1 is None or p2 is None or p1.shape != (1000, 1700, 4) or p1.shape != p2.shape or (p1 != p2).any():
        sorun.append("site kart.png, cikti/kart-qrsiz ile aynı değil (1700x1000)")
    return sorun


for k in veri["kisiler"]:
    beklenen = {
        "N": f"{k['soyad']};{k['ad']};;;", "FN": f"{k['ad']} {k['soyad']}", "ORG": veri["sirket"],
        "TITLE": k["unvan"], "TEL;TYPE=CELL": k["telefon"], "EMAIL;TYPE=INTERNET": k["eposta"], "URL": veri["web"],
    }
    sorun = site_denetle(k, beklenen)
    if sorun:
        hata += 1; print(f"HATA  {k['id']} site: " + "; ".join(sorun))
    else:
        print(f"TAMAM {k['id']} site: html+vcf+kart.png, .vcf eşleşti, dış istek yok, kartta QR yok")

kok_html = KOK / "site" / "index.html"
if not kok_html.is_file() or not (KOK / "site" / ".nojekyll").is_file():
    hata += 1; print("HATA  site/index.html veya site/.nojekyll yok")
else:
    h = kok_html.read_text(encoding="utf-8")
    sorun = []
    if not re.search(r'<meta name="robots" content="noindex', h):
        sorun.append("robots noindex yok")
    if DIS_ISTEK.search(h) or "http-equiv" in h or "<a " in h:
        sorun.append("dış istek / yönlendirme / bağlantı var")
    if any(k["soyad"] in h or k["id"] in h for k in veri["kisiler"]):
        sorun.append("kişi listesi/adı var")
    if sorun:
        hata += 1; print("HATA  site/index.html: " + "; ".join(sorun))
    else:
        print("TAMAM site/index.html: noindex, boş, yönlendirme yok; .nojekyll var")

sys.exit(1 if hata else 0)
