# 🎯 Canlı Quiz

Oda koduyla girilen, Kahoot tarzı canlı bilgi yarışması. Node.js + Express + Socket.IO.

## Nasıl oynanır
1. Büyük ekranda siteyi aç → **Oda kur**. 6 haneli kod çıkar.
2. Oyuncular telefondan siteye girip kodu ve isimlerini yazar (veya `/?kod=123456` linkini açar).
3. Sunucu **Başlat**'a basar. Her soru 20 saniye; hızlı doğru cevap daha çok puan (500–1000).
4. Her sorudan sonra cevap dağılımı ve ilk 5 görünür, sonda 🥇🥈🥉 sıralama ve konfeti.

## Çalıştırma
```
npm install
npm start   # http://localhost:3000
```

## Kendi sorularınla oyna
Oda kurunca **Soru seti → Kendi sorularım** seç, her satıra bir soru yaz:
```
Soru | Doğru cevap | Yanlış | Yanlış | Yanlış
2+2 kaç eder? | 4 | 3 | 5 | 22
Gökyüzü ne renk? | Mavi | Yeşil
```
İlk cevap doğrudur, şıklar oyunda karışır (2-4 şık, en fazla 50 soru). Süre 10/20/30/60 sn seçilebilir.

Hazır set `questions.js` içinde (Genel Kültür + Teknoloji, her oyunda rastgele 10 tanesi).

Oda kuran ya da oyuncu sayfadan çıkarsa / sayfayı yenilerse kaldığı yerden devam eder; oda sahibi 5 dk dönmezse oda kapanır.

Fikir ve tasarım: 2 · Kod: 1
