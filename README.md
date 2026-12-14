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

Sorular `questions.js` içinde (Genel Kültür + Teknoloji, her oyunda rastgele 10 tanesi).

Fikir ve tasarım: 2 · Kod: 1
