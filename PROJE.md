# Dijital Kartvizit (QR) Projesi

Fuar ve sempozyumlarda kâğıt kartvizit yerine QR ile dijital kartvizit paylaşmak için hazırlanan araç seti. Kişi sayısı: 3 (Deniz Ertekin, Hüseyin Altıngöz, Fulya Pak). Ortak şirket: DS Bio ve Nano Teknoloji.

## Amaç

QR okutulunca kişinin bilgileri telefonun "Kişi ekle" ekranına gelsin. Ek olarak kartvizit görseli de kullanıcının telefonuna kaydedilebilsin.

## Yaklaşım seçenekleri

| Seçenek | Açıklama | Durum |
|---|---|---|
| A. Statik vCard QR | Bilgiler QR'ın içinde. Sunucu gerekmez. | Hazır |
| B. Link QR + sayfa | QR bir web sayfasına gider; sayfada rehbere ekle ve görsel kaydetme düğmeleri var. | Sayfalar hazır, test bekliyor |
| C. Hazır SaaS | HiHello, Popl, Blinq vb. | Kullanılmadı |

## Yapılanlar

1. **Statik vCard QR üretici** (`uret.js`): `kisiler.json` içindeki bilgilerden vCard 3.0 üretir; PNG (1000 px), SVG ve `.vcf` çıktısı verir. Çıktı: `cikti/`.
2. **Kartvizit görselleri** (`kart.js`): DNACotton ve TXS logolarıyla 1700×1000 px kartvizit PNG/SVG. Görselin sağ altında kişinin vCard QR'ı var. Çıktı: `cikti/kart/`.
3. **Statik indirme sayfası** (`kart.js`): Kendi hosting'inize koymak için hazır sayfa (Rehbere Ekle, Kartviziti Kaydet, Ara, E-posta). Çıktı: `site/<kişi>/`.
4. **Hosting gerektirmeyen sürüm** (`artifact.js`): Görsel ve vCard'ı içine gömen tek dosyalık sayfa. Çıktı: `artifacts/`. Artifact olarak yayınlandı, `downloads` yeteneği tanımlandı.
5. **Test QR'ı**: Deniz Ertekin'in artifact sayfasına yönlenen link QR'ı (`cikti/deniz-ertekin-link-qr.png`).

## Yayınlanan artifact sayfaları

- Deniz Ertekin: https://claude.ai/artifact/6cte2h6nT47Zwqh4iYj8oH
- Hüseyin Altıngöz: https://claude.ai/artifact/JpMz98qtkGaXF8zcRRxx1i
- Fulya Pak: https://claude.ai/artifact/MPpXNmZvQ7NjJEpgiv8YX8

Üçü de şu an **özel** (sadece sahibi görebilir). Dışarıdan açılması için paylaşım ayarı claude.ai'dan elle açılmalıdır.

## Dosya yapısı

```
kisiler.json      Kişi bilgileri (tek kaynak)
kartvizit.js      Tek betik: vCard (.vcf) + kartvizit PNG/SVG (QR'lı, QR'sız) + artifact HTML + site/; link-qr komutu
dogrula.py        Kart QR'larını opencv/zbar ile çözüp kisiler.json ile karşılaştırır; site/ çıktısını denetler
package.json      Node bağımlılıkları (@resvg/resvg-js, qrcode)
fonts/            Inter (OFL) - görseller her makinede aynı çıksın diye
logolar/          Temizlenmiş logo SVG'leri
cikti/            <id>.vcf, <id>-link-qr.png/.svg
cikti/kart/       <id>.png (1700x1000) ve <id>.svg - QR'lı, baskı için
cikti/kart-qrsiz/ <id>.png ve <id>.svg - QR'sız kart (sağ altta ikinci halka deseni)
site/             Statik site (GitHub Pages vb.): index.html (boş, noindex), .nojekyll
site/<id>/        index.html (yalnızca kart + "Rehbere Kaydet"), <id>.vcf, kart.png; JS ve dış istek yok
artifacts/        <id>.html - görsel + vCard gömülü tek dosya, dış istek yok
```

## Kullanım

İlk kurulum (bir kez, Node 22):

```powershell
npm install
```

Her şeyi yeniden üretmek (vCard + QR'lı/QR'sız kart PNG/SVG + artifact HTML + site/):

```powershell
node kartvizit.js
```

Link QR'ı (URL ve kişi id'si; çıktı `cikti/<id>-link-qr.png` 1000 px + `.svg`, ECC Q):

```powershell
node kartvizit.js link-qr deniz-ertekin https://claude.ai/artifact/6cte2h6nT47Zwqh4iYj8oH
```

Statik site: `site/` klasörünün içeriği olduğu gibi bir statik hosta (ör. GitHub Pages) yüklenir. Kişi adresi `<alan-adı>/<id>/` olur; "Rehbere Kaydet" düğmesi düz bir `<id>.vcf` bağlantısıdır (sunucu `text/vcard` veya `text/x-vcard` vermeli). Kök sayfa boştur ve arama motorlarına kapalıdır. Link QR'ı bu adresle üretilir: `node kartvizit.js link-qr <id> https://<alan-adı>/<id>/`.

Doğrulama (Python 3 + opencv-python + pyzbar):

```powershell
python dogrula.py
```

Bilgi değiştirmek için `kisiler.json` düzenlenip `node kartvizit.js` yeniden çalıştırılır. Artifact sayfaları değiştiyse yeniden yayınlanmalıdır. Eski `uret.js`, `kart.js`, `artifact.js` ve `site/` bu sürümde yok; yerlerini `kartvizit.js` aldı.

## Sınırlar ve bilinenler

- Tarayıcı/telefon güvenliği nedeniyle bir QR okutunca görsel galeriye **kendiliğinden kaydedilemez**; kullanıcı dokunuşuyla kaydeder. iPhone'da görsele uzun basılır.
- Tek bir QR hem doğrudan kişi ekleyip hem görsel kaydedemez. Doğrudan ekleme için statik vCard QR, görsel için link QR gerekir.
- Artifact sayfasındaki indirme düğmelerinin hesapsız (dışarıdan) ziyaretçilerde çalışıp çalışmadığı **test edilmedi**. Çalışmazsa düğmeler gizlenir; görsele uzun basma ve "Bilgileri Kopyala" kalır.
- Artifact `downloads` yeteneğinin izinli uzantı listesinde `.vcf` yok (contract 0.2.109). "Rehbere Ekle" önce `.vcf` dener; `rejected_extension` gelirse düğme gizlenir ve kartın vCard QR'ı ile "Bilgileri Kopyala" önerilir. Sayfa kendi hosting'inde (window.claude yokken) açılırsa normal indirme bağlantısı kullanılır.
- `tel:` ve `mailto:` bağlantıları bazı cihazlarda açılmayabilir; bilgiler metin olarak da yazılıdır.
- Hiçbir QR gerçek bir telefonla okutularak test edilmedi.

## Sıradaki adımlar

1. Deniz'in link QR'ıyla iPhone ve Android'de test (paylaşım açıkken, hesapsız kişiyle de).
2. Sonuca göre: link QR'larını 3 kişi için üretmek **veya** statik vCard QR'larla devam etmek.
3. Kalıcı çözüm için kendi alan adı (ör. `kart.dsbionano.com`) ve ücretsiz hosting; `site/` klasörü hazır.
4. Basılı ürünlerde QR en az 3×3 cm olmalı.
