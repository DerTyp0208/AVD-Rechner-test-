/*
 * Selbsttests für calc.js – ausführen mit: node test.js
 */
'use strict';

const C = require('./calc.js');

let ok = 0;
let fail = 0;

function fmt(x) {
  if (typeof x !== 'number') return String(x);
  return x.toLocaleString('de-DE', { maximumFractionDigits: 4 });
}

function pruefe(name, ist, soll, toleranz) {
  const tol = toleranz === undefined ? 0.005 : toleranz;
  const gut = typeof ist === 'number' && Math.abs(ist - soll) <= tol;
  if (gut) ok++; else fail++;
  console.log(`${gut ? '✓' : '✗'} ${name}: ${fmt(ist)}${gut ? '' : ` (erwartet ${fmt(soll)} ± ${fmt(tol)})`}`);
}

function abschnitt(titel) {
  console.log(`\n${titel}`);
}

const neu = (p) => C.foerderungNeu(Object.assign({ status: 'unmittelbar', zve: 0, kinder: 0 }, p));
const alt = (p) => C.foerderungAlt(Object.assign({ status: 'unmittelbar', zve: 0, kinderJahrgaenge: [] }, p));

/* ---------- Neue Zulagen ---------- */
abschnitt('Neue Zulagen (Grundzulage)');
for (const [eb, soll] of [[119, 0], [120, 60], [600, 240], [1200, 390], [1800, 540]]) {
  pruefe(`EB ${fmt(eb)} € → Zulage`, neu({ eb }).zulagen, soll);
}

abschnitt('Mutter, 2 Kinder, EB 300 €');
{
  const r = neu({ eb: 300, kinder: 2, zve: 30000 });
  pruefe('Grundzulage', r.grund, 150);
  pruefe('Kinderzulage', r.kind, 600);
  pruefe('Förderung gesamt', r.gesamt, 750);
  pruefe('Förderquote', r.gesamt / 300, 2.5, 0.00005);
}

abschnitt('Unter 25, EB 1.800 €, Bonus offen');
{
  const r = neu({ eb: 1800, bonus: true, zve: 0 });
  pruefe('Zulagen inkl. Berufseinsteigerbonus', r.zulagen, 740);
  const e = C.berechne({
    geburtsjahr: 2004, status: 'unmittelbar', brutto: 24000, zve: 0, ebMonat: 150, startjahr: 2027,
  }, 2026);
  pruefe('über berechne(): Zulagen im ersten Jahr', e.erstes.neu.zulagen, 740);
}

abschnitt('Mittelbar: Partner 1.800 €, eigen 120 €, 2 Kinder');
{
  const r = neu({ status: 'mittelbar', eb: 120, ebPartner: 1800, kinder: 2 });
  pruefe('Zulagen', r.zulagen, 775);
  pruefe('kein eigener Steuervorteil', r.mehrerstattung, 0);
}

abschnitt('EB 1.800 €, keine Kinder, Grenzsteuersatz 42 %');
{
  const r = neu({ eb: 1800, grenzsteuersatz: 0.42 });
  pruefe('Sonderausgabenabzug', r.abzug, 2340);
  pruefe('Steuerersparnis', r.ersparnis, 982.8);
  pruefe('Steuer-Mehrerstattung', r.mehrerstattung, 442.8);
  pruefe('Förderquote in %', (r.gesamt / 1800) * 100, 54.6, 0.005);
}

/* ---------- Alte Riester-Förderung ---------- */
abschnitt('Alt: Brutto 18.000 €, 2 Kinder ab 2008, EB 60 €');
{
  const r = alt({ eb: 60, brutto: 18000, kinderJahrgaenge: [2010, 2012] });
  pruefe('Mindesteigenbeitrag', r.meb, 60);
  pruefe('Zulagen', r.zulagen, 775);
  pruefe('neu mit EB 60 €: Zulagen', neu({ eb: 60, kinder: 2 }).zulagen, 0);
}

abschnitt('Alt: Brutto 50.000 €, keine Kinder, EB 1.000 €');
{
  const r = alt({ eb: 1000, brutto: 50000 });
  pruefe('Mindesteigenbeitrag', r.meb, 1825);
  pruefe('Zulage (gerundet)', C.runde2(r.zulagen), 95.89, 0.0001);
}

/* ---------- Einkommensteuer 2026 ---------- */
abschnitt('ESt 2026 (§ 32a EStG)');
pruefe('zvE 35.000 €', C.einkommensteuer(35000, false), 5670, 0);
pruefe('zvE 50.000 €', C.einkommensteuer(50000, false), 10548, 0);
pruefe('Splitting zvE 100.000 €', C.einkommensteuer(100000, true), 21096, 0);

/* ---------- Referenzfall ---------- */
abschnitt('Referenzfall (Jg. 1992, Start 2027, Rente mit 67, 1 Kind Jg. 2020)');
{
  const e = C.berechne({
    geburtsjahr: 1992,
    status: 'unmittelbar',
    verheiratet: false,
    kinder: [{ geburtsjahr: 2020, zugeordnet: true, bis25: false }],
    brutto: 42000,
    zve: 35000,
    ebMonat: 150,
    riester: true,
    riesterGuthaben: 12000,
    rentenbeginnAlter: 67,
    startjahr: 2027,
    riesterRendite: 0.03,
    riesterKosten: 0.015,
    avdRendite: 0.05,
    avdKosten: 0.01,
    wechselAlt: 150,
    wechselNeu: 150,
    auszahlZins: 0.03,
    teilkapital: 0,
  }, 2026);
  const s = Object.fromEntries(e.szenarien.map((x) => [x.id, x]));

  pruefe('Laufzeit in Jahren', e.laufzeit, 32, 0);
  pruefe('Kapital A', s.A.kapital, 105595, 1);
  pruefe('Kapital B', s.B.kapital, 120557, 1);
  pruefe('Kapital C', s.C.kapital, 200775, 1);
  pruefe('Kapital D', s.D.kapital, 179054, 1);

  pruefe('Rate bis 85 A', Math.round(s.A.rate), 633, 0);
  pruefe('Rate bis 85 B', Math.round(s.B.rate), 723, 0);
  pruefe('Rate bis 85 C', Math.round(s.C.rate), 1204, 0);
  pruefe('Rate bis 85 D', Math.round(s.D.rate), 1074, 0);

  pruefe('Förderquote Jahr 1 A in %', s.A.quoteJahr1 * 100, 34.5, 0.005);
  for (const id of ['B', 'C', 'D']) pruefe(`Förderquote Jahr 1 ${id} in %`, s[id].quoteJahr1 * 100, 46.67, 0.005);
  pruefe('Förderquote Laufzeit A in %', s.A.quoteLaufzeit * 100, 33.25, 0.005);
  for (const id of ['B', 'C', 'D']) pruefe(`Förderquote Laufzeit ${id} in %`, s[id].quoteLaufzeit * 100, 41.49, 0.005);

  pruefe('Break-even AVD-Rendite vor Kosten in %', e.breakEven.rendite * 100, 1.84, 0.005);
}

/* ---------- Zusatzprüfungen (Randfälle) ---------- */
abschnitt('Zusatz: Randfälle');
{
  const basis = { geburtsjahr: 1992, brutto: 42000, zve: 35000, ebMonat: 150, startjahr: 2027 };
  const ohne = C.berechne(basis, 2026);
  pruefe('ohne Riester: nur AVD-Szenario', ohne.szenarien.length, 1, 0);
  const avd = C.kapitalVerlauf(0, 0.04, ohne.jahre.map((j) => 1800 + j.neu.zulagen));
  pruefe('ohne Riester: Kapital = C mit Start 0 €', ohne.szenarien[0].kapital, avd[avd.length - 1], 0.001);

  const selbst = C.berechne({ geburtsjahr: 1960, status: 'selbststaendig', brutto: 50000, ebMonat: 150, rentenbeginnAlter: 70, startjahr: 2027 }, 2026);
  pruefe('Selbstständig, 66 am 1.1.: Grundzulage', selbst.jahre[0].neu.grund, 540);
  pruefe('Selbstständig, 67 am 1.1.: keine Förderung', selbst.jahre[1].neu.gesamt, 0);
  pruefe('Selbstständig: keine alte Riester-Förderung', selbst.jahre[0].alt.gesamt, 0);

  const v = C.pruefeEingaben({ geburtsjahr: 1990, brutto: -1, ebMonat: 600 }, 2026);
  pruefe('Validierung: negatives Brutto → 0 und Meldung', v.werte.brutto + (v.fehler.brutto ? 0 : 1), 0, 0);
  pruefe('Validierung: Einzahlung auf 6.840 €/Jahr begrenzt', v.werte.ebMonat * 12, 6840, 0.001);

  const tk = C.berechne(Object.assign({ teilkapital: 0.3 }, basis), 2026).szenarien[0];
  pruefe('Teilkapital 30 %: Rate = 70 % der vollen Rate', tk.rate / ohne.szenarien[0].rate, 0.7, 1e-9);
}

console.log(`\n${fail === 0 ? '✓' : '✗'} ${ok} von ${ok + fail} Tests bestanden.`);
if (fail > 0) process.exitCode = 1;
