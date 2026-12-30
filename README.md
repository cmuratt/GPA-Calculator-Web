# GPA Calculator

Üniversite öğrencileri için GPA ve CGPA takip uygulaması. Telefona kurulabilen ve çevrimdışı çalışan bir PWA'dır.

## Özellikler

- **Saved Profile:** Dönem ve derslerini kaydet, dönem ve genel ortalamanı gör.
- **Ortalama grafiği:** Ana ekranda genel ortalamanın dönemlere göre değişimi. Bir döneme dokununca o dönemin değerleri görünür.
- **Tekrar alınan dersler:** Aynı kodlu bir ders eklenince onay sorulur; eski ders "Retaken" olarak işaretlenir ve ortalamaya girmez. `BİL 123` ile `bil123` aynı ders sayılır.
- **Geri alma:** Silinen ders veya dönem birkaç saniye içinde "Undo" ile geri getirilebilir.
- **Scenario modu:** Not veya kredileri geçici olarak değiştirip sonucu dene. Mod kapanınca asıl verilerin geri gelir. Bir dersi hesaba katmamak için kredisini 0 yapabilirsin.
- **Guest Mode:** Mevcut ortalaman ve toplam kredinle, yeni derslerden sonraki ortalamanı tahmin et. Tekrar aldığın derste eski notunu da seçebilirsin.
- **Transkript yükleme:** Üniversitenin sisteminden indirdiğin transkript PDF'ini seç; dönemler, dersler ve not sistemi otomatik dolar. PDF cihazda okunur, hiçbir yere gönderilmez. Taranmış ya da fotoğraf PDF'ler okunamaz.
- **Tanıtım turu:** `?` tuşu ekranları tek tek anlatır.
- Açık ve koyu tema, altı vurgu rengi.

## Not sistemi

| AA | BA | BB | CB | CC | DC | DD | FD | FF |
|----|----|----|----|----|----|----|----|----|
| 4.0 | 3.5 | 3.0 | 2.5 | 2.0 | 1.5 | 1.0 | 0.5 | 0.0 |

Artı/eksi kullanan okullar (örn. Sabancı) için Ayarlar → Grade Scale → `A, A-, B+`:

| A | A- | B+ | B | B- | C+ | C | C- | D+ | D | F |
|---|----|----|---|----|----|---|----|----|---|---|
| 4.0 | 3.7 | 3.3 | 3.0 | 2.7 | 2.3 | 2.0 | 1.7 | 1.3 | 1.0 | 0.0 |

Ara notlu çift harf kullanan okullar (örn. İTÜ) için `AA, BA+, BA`:

| AA | BA+ | BA | BB+ | BB | CB+ | CB | CC+ | CC | DC+ | DC | DD+ | DD | FF | VF |
|----|-----|----|-----|----|-----|----|-----|----|-----|----|-----|----|----|----|
| 4.0 | 3.75 | 3.5 | 3.25 | 3.0 | 2.75 | 2.5 | 2.25 | 2.0 | 1.75 | 1.5 | 1.25 | 1.0 | 0.0 | 0.0 |

Sistemi değiştirmek kayıtlı dersleri değiştirmez. Transkriptte farklı bir sistem bulunursa ayarlara `From transcript` seçeneği eklenir.

PDF okumak için [pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0) kullanılır.

## Çalıştırma

Kurulum veya derleme gerekmez. Proje klasöründe yerel bir sunucu başlat:

```
python -m http.server 8000
```

Ardından tarayıcıda `http://localhost:8000` adresini aç.

## Veriler

Verilerin yalnızca tarayıcının `localStorage` alanında tutulur. Tarayıcı verilerini silersen kayıtların da silinir.

**iPhone/iPad:** Safari, bir süre ziyaret edilmeyen sitelerin verilerini silebilir. Uygulamayı Paylaş → Ana Ekrana Ekle ile kur ve hep oradan aç. Safari'de girdiğin dersler kurulu uygulamaya kendiliğinden geçmez; önce yedek al, sonra uygulamada geri yükle.

**Yedekleme:** Ayarlar → Back up ile dosya oluştur, Restore ile geri yükle. Geri yükleme mevcut verilerin yerine geçer.

---

Designed by Murat Can IŞIK
