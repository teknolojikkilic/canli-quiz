const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const BANK = require('./questions');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingTimeout: 30000 });
app.use(express.static(__dirname + '/public'));
app.get('/saglik', (_, res) => res.send('ok'));

const SURE = 20;                 // soru başına saniye
const SORU_SAYISI = 10;          // oyun başına soru
const BEKLEME = 5 * 60 * 1000;   // oda sahibi kopunca oda bu kadar bekler
const rooms = new Map();         // kod -> oda

// Özel soru seti: her satır "Soru | Doğru cevap | Yanlış | Yanlış | Yanlış" (2-4 şık)
function ozelSet(metin) {
  const satirlar = String(metin).split('\n').map(s => s.trim()).filter(Boolean).slice(0, 50);
  if (!satirlar.length) return { hata: 'Hiç soru yazılmamış' };
  const sorular = [];
  for (const [i, sat] of satirlar.entries()) {
    const p = sat.split('|').map(x => x.trim().slice(0, 120)).filter(Boolean);
    if (p.length < 3 || p.length > 5) return { hata: `${i + 1}. satır hatalı: soru + 2-4 şık olmalı` };
    sorular.push({ q: p[0], o: p.slice(1), a: 0 });
  }
  return { sorular };
}

const yeniKod = () => { let k; do { k = String(Math.floor(100000 + Math.random() * 900000)); } while (rooms.has(k)); return k; };
const jeton = () => crypto.randomBytes(12).toString('hex');
const karistir = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const oyuncuListesi = r => [...r.players.values()].map(p => ({ isim: p.isim, puan: p.puan, bagli: !!p.sid }));
const siralama = r => oyuncuListesi(r).sort((a, b) => b.puan - a.puan).map(({ isim, puan }) => ({ isim, puan }));
const bagliSayisi = r => [...r.players.values()].filter(p => p.sid).length;
const hostaGonder = (r, ev, d) => r.host && io.to(r.host).emit(ev, d);

function soruPaketi(r) {
  const s = r.sorular[r.index];
  const kalan = Math.max(0, r.sure - (Date.now() - r.baslangic) / 1000);
  return { no: r.index + 1, toplam: r.sorular.length, q: s.q, o: s.o, sure: r.sure, kalan };
}

function soruGonder(r) {
  r.cevaplar = new Map();
  r.baslangic = Date.now();
  r.durum = 'soru';
  io.to(r.kod).emit('soru', soruPaketi(r));
  clearTimeout(r.timer);
  r.timer = setTimeout(() => sonucGoster(r), r.sure * 1000 + 300);
}

function oyuncuSonucu(r, tok) {
  const p = r.players.get(tok), s = r.sorular[r.index], c = r.cevaplar.get(tok);
  const sira = siralama(r).findIndex(x => x.isim === p.isim) + 1;
  return { dogru: c?.secim === s.a, cevapladi: !!c, kazanilan: p.kazanilan, puan: p.puan, sira, seri: p.seri };
}

function sonucGoster(r) {
  if (r.durum !== 'soru') return;
  clearTimeout(r.timer);
  r.durum = 'sonuc';
  const s = r.sorular[r.index];
  const dagilim = s.o.map(() => 0);
  for (const [tok, p] of r.players) {
    const c = r.cevaplar.get(tok);
    if (c) dagilim[c.secim]++;
    if (c && c.secim === s.a) { p.kazanilan = Math.round(1000 * (1 - (c.ms / (r.sure * 1000)) / 2)); p.puan += p.kazanilan; p.seri++; }
    else { p.kazanilan = 0; p.seri = 0; }
  }
  r.sonSonuc = { dogru: s.a, dagilim, siralama: siralama(r).slice(0, 5), son: r.index === r.sorular.length - 1 };
  for (const [tok, p] of r.players) if (p.sid) io.to(p.sid).emit('benimSonucum', oyuncuSonucu(r, tok));
  hostaGonder(r, 'sonuc', r.sonSonuc);
}

// Yeniden bağlanan birine odanın o anki halini gönder
function durumuGonder(r, sid, tok) {
  if (r.durum === 'soru') {
    io.to(sid).emit('soru', soruPaketi(r));
    if (tok && r.cevaplar.has(tok)) io.to(sid).emit('cevapAlindi');
    if (!tok) io.to(sid).emit('cevapSayisi', { cevap: r.cevaplar.size, toplam: bagliSayisi(r) });
  } else if (r.durum === 'sonuc') {
    if (tok) io.to(sid).emit('benimSonucum', oyuncuSonucu(r, tok));
    else { io.to(sid).emit('soru', { ...soruPaketi(r), kalan: 0 }); io.to(sid).emit('sonuc', r.sonSonuc); }
  } else if (r.durum === 'bitti') io.to(sid).emit('bitti', { siralama: siralama(r) });
  else io.to(sid).emit('lobi');
}

io.on('connection', socket => {
  socket.on('odaKur', () => {
    const kod = yeniKod(), hostJeton = jeton();
    rooms.set(kod, { kod, host: socket.id, hostJeton, players: new Map(), durum: 'lobi', index: -1, sorular: [] });
    socket.join(kod); socket.data = { kod, host: true };
    socket.emit('odaKuruldu', { kod, hostJeton });
  });

  socket.on('hostDon', ({ kod, hostJeton } = {}, cb) => {
    const r = rooms.get(String(kod));
    if (!r || r.hostJeton !== hostJeton) return cb?.({ hata: 'Oda artık yok' });
    clearTimeout(r.silTimer); r.host = socket.id;
    socket.join(r.kod); socket.data = { kod: r.kod, host: true };
    cb?.({ ok: true });
    socket.emit('odaKuruldu', { kod: r.kod, hostJeton });
    socket.emit('oyuncular', oyuncuListesi(r));
    durumuGonder(r, socket.id, null);
  });

  socket.on('katil', ({ kod, isim, jeton: tok } = {}, cb) => {
    const r = rooms.get(String(kod || '').trim());
    if (!r) return cb?.({ hata: 'Oda bulunamadı' });
    // Daha önce katılmış oyuncu geri dönüyor
    if (tok && r.players.has(tok)) {
      const p = r.players.get(tok); p.sid = socket.id;
      socket.join(r.kod); socket.data = { kod: r.kod, host: false, jeton: tok };
      cb?.({ ok: true, isim: p.isim, jeton: tok });
      hostaGonder(r, 'oyuncular', oyuncuListesi(r));
      return durumuGonder(r, socket.id, tok);
    }
    isim = String(isim || '').trim().slice(0, 16);
    if (!isim) return cb?.({ hata: 'İsim gerekli' });
    if (r.durum !== 'lobi') return cb?.({ hata: 'Oyun başladı, sonraki oyunu bekle' });
    if ([...r.players.values()].some(p => p.isim.toLowerCase() === isim.toLowerCase())) return cb?.({ hata: 'Bu isim alınmış' });
    const yeni = jeton();
    r.players.set(yeni, { isim, puan: 0, seri: 0, kazanilan: 0, sid: socket.id });
    socket.join(r.kod); socket.data = { kod: r.kod, host: false, jeton: yeni };
    cb?.({ ok: true, isim, jeton: yeni });
    hostaGonder(r, 'oyuncular', oyuncuListesi(r));
  });

  socket.on('basla', (ayar = {}, cb) => {
    const r = rooms.get(socket.data?.kod);
    if (!r || r.host !== socket.id) return;
    if (bagliSayisi(r) === 0) return cb?.({ hata: 'Önce en az 1 oyuncu katılmalı' });
    r.sure = [10, 20, 30, 60].includes(+ayar.sure) ? +ayar.sure : SURE;
    let set = BANK, adet = SORU_SAYISI;
    if (ayar.ozel != null) {
      const { sorular, hata } = ozelSet(ayar.ozel);
      if (hata) return cb?.({ hata });
      set = sorular; adet = sorular.length;
    }
    cb?.({ ok: true });
    r.sorular = (ayar.ozel != null && ayar.sirali ? set : karistir(set)).slice(0, adet).map(s => {
      const sira = karistir([...s.o.keys()]);
      return { q: s.q, o: sira.map(i => s.o[i]), a: sira.indexOf(s.a) };
    });
    for (const p of r.players.values()) { p.puan = 0; p.seri = 0; }
    r.index = 0; soruGonder(r);
  });

  socket.on('cevap', secim => {
    const r = rooms.get(socket.data?.kod), tok = socket.data?.jeton;
    if (!r || r.durum !== 'soru' || !r.players.has(tok) || r.cevaplar.has(tok)) return;
    if (!Number.isInteger(secim) || secim < 0 || secim >= r.sorular[r.index].o.length) return;
    r.cevaplar.set(tok, { secim, ms: Math.min(Date.now() - r.baslangic, r.sure * 1000) });
    hostaGonder(r, 'cevapSayisi', { cevap: r.cevaplar.size, toplam: bagliSayisi(r) });
    socket.emit('cevapAlindi');
    if (r.cevaplar.size >= bagliSayisi(r)) sonucGoster(r);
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
    for (const [tok, p] of r.players) { if (!p.sid) r.players.delete(tok); else { p.puan = 0; p.seri = 0; } }
    io.to(r.kod).emit('lobi'); hostaGonder(r, 'oyuncular', oyuncuListesi(r));
  });

  socket.on('odaKapat', () => {
    const r = rooms.get(socket.data?.kod);
    if (!r || r.host !== socket.id) return;
    clearTimeout(r.timer); io.to(r.kod).emit('odaKapandi'); rooms.delete(r.kod);
  });

  socket.on('disconnect', () => {
    const { kod, host, jeton: tok } = socket.data || {};
    const r = rooms.get(kod); if (!r) return;
    if (host) {
      if (r.host !== socket.id) return;
      r.host = null;
      clearTimeout(r.silTimer);
      r.silTimer = setTimeout(() => { clearTimeout(r.timer); io.to(kod).emit('odaKapandi'); rooms.delete(kod); }, BEKLEME);
      return;
    }
    const p = r.players.get(tok);
    if (!p || p.sid !== socket.id) return;
    if (r.durum === 'lobi') r.players.delete(tok); else p.sid = null;
    hostaGonder(r, 'oyuncular', oyuncuListesi(r));
    if (r.durum === 'soru' && bagliSayisi(r) && r.cevaplar.size >= bagliSayisi(r)) sonucGoster(r);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Canlı Quiz çalışıyor: ' + PORT));
