const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const BANK = require('./questions');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(__dirname + '/public'));
app.get('/saglik', (_, res) => res.send('ok'));

const SURE = 20;            // soru başına saniye
const SORU_SAYISI = 10;     // oyun başına soru
const rooms = new Map();    // kod -> oda

const yeniKod = () => { let k; do { k = String(Math.floor(100000 + Math.random() * 900000)); } while (rooms.has(k)); return k; };
const karistir = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const oyuncuListesi = r => [...r.players.values()].map(p => ({ isim: p.isim, puan: p.puan }));
const siralama = r => oyuncuListesi(r).sort((a, b) => b.puan - a.puan);

function soruGonder(r) {
  const s = r.sorular[r.index];
  r.cevaplar = new Map();
  r.baslangic = Date.now();
  r.durum = 'soru';
  io.to(r.kod).emit('soru', { no: r.index + 1, toplam: r.sorular.length, q: s.q, o: s.o, sure: SURE });
  clearTimeout(r.timer);
  r.timer = setTimeout(() => sonucGoster(r), SURE * 1000 + 300);
}

function sonucGoster(r) {
  if (r.durum !== 'soru') return;
  clearTimeout(r.timer);
  r.durum = 'sonuc';
  const s = r.sorular[r.index];
  const dagilim = [0, 0, 0, 0];
  for (const [id, c] of r.cevaplar) {
    dagilim[c.secim]++;
    const p = r.players.get(id); if (!p) continue;
    if (c.secim === s.a) { p.kazanilan = Math.round(1000 * (1 - (c.ms / (SURE * 1000)) / 2)); p.puan += p.kazanilan; p.seri++; }
    else { p.kazanilan = 0; p.seri = 0; }
  }
  for (const [id, p] of r.players) {
    if (!r.cevaplar.has(id)) { p.kazanilan = 0; p.seri = 0; }
    const sira = siralama(r).findIndex(x => x.isim === p.isim) + 1;
    io.to(id).emit('benimSonucum', { dogru: r.cevaplar.get(id)?.secim === s.a, cevapladi: r.cevaplar.has(id), kazanilan: p.kazanilan, puan: p.puan, sira, seri: p.seri });
  }
  io.to(r.kod).emit('sonuc', { dogru: s.a, dagilim, siralama: siralama(r).slice(0, 5), son: r.index === r.sorular.length - 1 });
}

io.on('connection', socket => {
  socket.on('odaKur', () => {
    const kod = yeniKod();
    rooms.set(kod, { kod, host: socket.id, players: new Map(), durum: 'lobi', index: -1, sorular: [] });
    socket.join(kod); socket.data = { kod, host: true };
    socket.emit('odaKuruldu', { kod });
  });

  socket.on('katil', ({ kod, isim }, cb) => {
    const r = rooms.get(String(kod || '').trim());
    isim = String(isim || '').trim().slice(0, 16);
    if (!r) return cb?.({ hata: 'Oda bulunamadı' });
    if (!isim) return cb?.({ hata: 'İsim gerekli' });
    if (r.durum !== 'lobi') return cb?.({ hata: 'Oyun başladı, sonraki oyunu bekle' });
    if ([...r.players.values()].some(p => p.isim.toLowerCase() === isim.toLowerCase())) return cb?.({ hata: 'Bu isim alınmış' });
    r.players.set(socket.id, { isim, puan: 0, seri: 0, kazanilan: 0 });
    socket.join(r.kod); socket.data = { kod: r.kod, host: false };
    cb?.({ ok: true, isim });
    io.to(r.host).emit('oyuncular', oyuncuListesi(r));
  });

  socket.on('basla', () => {
    const r = rooms.get(socket.data?.kod);
    if (!r || r.host !== socket.id || r.players.size === 0) return;
    r.sorular = karistir(BANK).slice(0, SORU_SAYISI).map(s => {
      const sira = karistir([0, 1, 2, 3]);
      return { q: s.q, o: sira.map(i => s.o[i]), a: sira.indexOf(s.a) };
    });
    for (const p of r.players.values()) { p.puan = 0; p.seri = 0; }
    r.index = 0; soruGonder(r);
  });

  socket.on('cevap', secim => {
    const r = rooms.get(socket.data?.kod);
    if (!r || r.durum !== 'soru' || !r.players.has(socket.id) || r.cevaplar.has(socket.id)) return;
    if (![0, 1, 2, 3].includes(secim)) return;
    r.cevaplar.set(socket.id, { secim, ms: Math.min(Date.now() - r.baslangic, SURE * 1000) });
    io.to(r.host).emit('cevapSayisi', { cevap: r.cevaplar.size, toplam: r.players.size });
    socket.emit('cevapAlindi');
    if (r.cevaplar.size >= r.players.size) sonucGoster(r);
  });

  socket.on('sonraki', () => {
    const r = rooms.get(socket.data?.kod);
    if (!r || r.host !== socket.id || r.durum !== 'sonuc') return;
    if (r.index < r.sorular.length - 1) { r.index++; soruGonder(r); }
    else { r.durum = 'bitti'; io.to(r.kod).emit('bitti', { siralama: siralama(r) }); }
  });

  socket.on('tekrar', () => {
    const r = rooms.get(socket.data?.kod);
    if (!r || r.host !== socket.id) return;
    r.durum = 'lobi'; r.index = -1;
    for (const p of r.players.values()) { p.puan = 0; p.seri = 0; }
    io.to(r.kod).emit('lobi'); io.to(r.host).emit('oyuncular', oyuncuListesi(r));
  });

  socket.on('disconnect', () => {
    const { kod, host } = socket.data || {};
    const r = rooms.get(kod); if (!r) return;
    if (host) { clearTimeout(r.timer); io.to(kod).emit('odaKapandi'); rooms.delete(kod); return; }
    r.players.delete(socket.id);
    io.to(r.host).emit('oyuncular', oyuncuListesi(r));
    if (r.durum === 'soru' && r.players.size && r.cevaplar.size >= r.players.size) sonucGoster(r);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Canlı Quiz çalışıyor: ' + PORT));
