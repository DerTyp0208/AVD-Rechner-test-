/*
 * AVD-Förderrechner – Rechenkern
 * Reine Rechenfunktionen ohne DOM-Zugriff. Wird in index.html als klassisches
 * Script eingebunden und von test.js per require() geladen.
 *
 * Alle Förder- und Steuerwerte stehen zentral in CONFIG.
 * Beträge intern in € (Gleitkomma), Raten/Prozentsätze als Dezimalzahl (0,05 = 5 %).
 */
'use strict';

const CONFIG = {
  rechtsstand:
    'Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156), Förderung ab Beitragsjahr 2027; ' +
    'Steuertarif § 32a EStG 2026; Stand Dezember 2026',

  // Neue Förderung: Altersvorsorgedepot (AVD) und umgestellte Verträge
  neu: {
    abBeitragsjahr: 2027,
    mindestbeitrag: 120,          // EB darunter: alle Zulagen 0 (harte Grenze, nichts anteilig)
    grundzulageStufen: [          // Zulage je € Eigenbeitrag innerhalb der Stufe
      { bis: 360, satz: 0.5 },
      { bis: 1800, satz: 0.25 },
    ],
    grundzulageMax: 540,
    kinderzulageMax: 300,         // je Kind min(EB; 300)
    bonus: 200,                   // Berufseinsteigerbonus, einmalig im ersten Jahr
    bonusAlterUnter: 25,          // Alter am 1.1. (vereinfacht: Jahr − Geburtsjahr − 1)
    mittelbarGrundzulageMax: 175,
    selbststaendigAlterUnter: 67, // Alter am 1.1. (vereinfacht wie oben)
    foerderfaehigMax: 1800,       // Eigenbeitrag darüber wird nicht gefördert
    einzahlungMax: 6840,          // maximale Einzahlung pro Jahr
  },

  // Alte Riester-Förderung (Bestandsschutz)
  alt: {
    grundzulage: 175,
    kinderzulage: 300,            // Kind ab Stichjahr geboren
    kinderzulageVorStichjahr: 185,
    kinderStichjahr: 2008,
    sockelbetrag: 60,
    mebSatz: 0.04,                // 4 % des rentenversicherungspflichtigen Vorjahresbruttos
    hoechstbetrag: 2100,          // Sonderausgaben-Höchstbetrag inkl. Zulagen
  },

  kindergeld: { bisAlter: 18, bisAlterAusbildung: 25 },

  // Einkommensteuertarif § 32a EStG – hier pflegen (z. B. 2027er-Werte nachtragen)
  steuer: {
    tarifjahr: 2026,
    grundfreibetrag: 12348,
    zone2: { bis: 17799, a: 914.51, b: 1400 },
    zone3: { bis: 69878, a: 173.1, b: 2397, c: 1034.87 },
    zone4: { bis: 277825, satz: 0.42, abzug: 11135.63 },
    zone5: { satz: 0.45, abzug: 19470.38 },
    zveSchaetzungAnteil: 0.8,     // zvE ≈ 80 % vom Brutto, wenn nicht angegeben
  },

  auszahlung: {
    planBisAlter: 85,
    avdFruehestensAlter: 65,
  },

  grenzen: {
    rentenbeginnMin: 65,
    rentenbeginnMax: 70,
    wechselkostenMax: 150,
    teilkapitalMax: 0.3,
    grenzsteuersatzMax: 0.45,
    renditeMax: 0.15,
    kostenMax: 0.05,
    inflationMax: 0.1,
    auszahlZinsMax: 0.1,
    geburtsjahrMin: 1940,
    kindGeburtsjahrMin: 1960,
    startjahrMax: 2100,
  },

  defaults: {
    rentenbeginnAlter: 67,
    avdRendite: 0.05,
    avdKosten: 0.01,
    renditeSzenarien: { pessimistisch: 0.03, neutral: 0.05, optimistisch: 0.07 },
    riesterRendite: 0.03,
    riesterKosten: 0.015,
    wechselkostenAlt: 150,
    wechselkostenNeu: 150,
    auszahlZins: 0.03,
    teilkapital: 0,
    inflation: 0.02,
  },

  szenarien: {
    A: 'Riester behalten',
    B: 'Riester umstellen',
    C: 'Wechsel ins AVD',
    D: 'Ruhen + neues AVD',
    AVD: 'Altersvorsorgedepot',
  },
};

const EPS = 1e-9;

/* ---------- Hilfsfunktionen ---------- */

function zahl(x, ersatz) {
  return typeof x === 'number' && isFinite(x) ? x : ersatz;
}

function begrenze(x, min, max) {
  return Math.min(max, Math.max(min, x));
}

function runde2(x) {
  return Math.round((x + (x >= 0 ? EPS : -EPS)) * 100) / 100;
}

function summe(arr, fn) {
  return arr.reduce((s, x) => s + (fn ? fn(x) : x), 0);
}

/* ---------- Einkommensteuer ---------- */

/** Grundtarif § 32a EStG; zvE und Steuer werden auf volle Euro abgerundet. */
function estGrundtarif(zve, tarif) {
  const t = tarif || CONFIG.steuer;
  const x = Math.floor(zahl(zve, 0) + EPS);
  if (x <= t.grundfreibetrag) return 0;
  let st;
  if (x <= t.zone2.bis) {
    const y = (x - t.grundfreibetrag) / 10000;
    st = (t.zone2.a * y + t.zone2.b) * y;
  } else if (x <= t.zone3.bis) {
    const z = (x - t.zone2.bis) / 10000;
    st = (t.zone3.a * z + t.zone3.b) * z + t.zone3.c;
  } else if (x <= t.zone4.bis) {
    st = t.zone4.satz * x - t.zone4.abzug;
  } else {
    st = t.zone5.satz * x - t.zone5.abzug;
  }
  return Math.floor(st + EPS);
}

/** Einkommensteuer; Splitting = 2 × ESt(zvE / 2). */
function einkommensteuer(zve, splitting, tarif) {
  const x = Math.floor(zahl(zve, 0) + EPS);
  if (x <= 0) return 0;
  return splitting ? 2 * estGrundtarif(x / 2, tarif) : estGrundtarif(x, tarif);
}

/**
 * Steuerersparnis durch einen Sonderausgabenabzug.
 * Mit manuellem Grenzsteuersatz: Abzug × Satz, sonst ESt(zvE) − ESt(zvE − Abzug).
 */
function steuerersparnis(zve, abzug, opt) {
  const o = opt || {};
  if (!(abzug > 0)) return 0;
  if (typeof o.grenzsteuersatz === 'number' && isFinite(o.grenzsteuersatz)) {
    return abzug * o.grenzsteuersatz;
  }
  const z = Math.max(0, Math.floor(zahl(zve, 0) + EPS));
  const rest = Math.max(0, Math.floor(z - abzug + EPS));
  return einkommensteuer(z, !!o.splitting, o.tarif) - einkommensteuer(rest, !!o.splitting, o.tarif);
}

/* ---------- Neue Förderung (ab Beitragsjahr 2027) ---------- */

/** Grundzulage neu; EB < 120 € → 0. */
function grundzulageNeu(eb) {
  const c = CONFIG.neu;
  if (!(eb >= c.mindestbeitrag)) return 0;
  let z = 0;
  let unten = 0;
  for (const s of c.grundzulageStufen) {
    z += s.satz * Math.max(0, Math.min(eb, s.bis) - unten);
    unten = s.bis;
  }
  return Math.min(z, c.grundzulageMax);
}

/** Kinderzulage neu je Kind = min(EB; 300); EB < 120 € → 0. */
function kinderzulageNeu(eb) {
  const c = CONFIG.neu;
  if (!(eb >= c.mindestbeitrag)) return 0;
  return Math.min(eb, c.kinderzulageMax);
}

/**
 * Förderung eines Beitragsjahres nach neuem Recht.
 * p: { eb, status, ebPartner, kinder (Anzahl), bonus (Anspruch ja/nein), alter (am 1.1.),
 *      zve, splitting, grenzsteuersatz }
 */
function foerderungNeu(p) {
  const c = CONFIG.neu;
  const eb = Math.max(0, zahl(p.eb, 0));
  const r = {
    berechtigt: true, grund: 0, kind: 0, bonus: 0, zulagen: 0,
    abzug: 0, ersparnis: 0, mehrerstattung: 0, gesamt: 0, steuervorteil: true,
  };
  const status = p.status || 'unmittelbar';
  if (status === 'selbststaendig' && zahl(p.alter, 0) >= c.selbststaendigAlterUnter) {
    r.berechtigt = false;
    return r;
  }
  if (eb < c.mindestbeitrag) return r;
  const kinder = Math.max(0, Math.floor(zahl(p.kinder, 0)));

  if (status === 'mittelbar') {
    const ebP = Math.max(0, zahl(p.ebPartner, 0));
    r.grund = Math.min(c.mittelbarGrundzulageMax, grundzulageNeu(ebP));
    r.kind = kinder * kinderzulageNeu(ebP);
    r.steuervorteil = false;
  } else {
    r.grund = grundzulageNeu(eb);
    r.kind = kinder * kinderzulageNeu(eb);
    if (status === 'unmittelbar' && p.bonus) r.bonus = c.bonus;
    r.abzug = Math.min(eb, c.foerderfaehigMax) + r.grund + r.kind;
    r.ersparnis = steuerersparnis(p.zve, r.abzug, p);
    r.mehrerstattung = Math.max(0, r.ersparnis - r.grund - r.kind);
  }
  r.zulagen = r.grund + r.kind + r.bonus;
  r.gesamt = r.zulagen + r.mehrerstattung;
  return r;
}

/* ---------- Alte Riester-Förderung (Bestandsschutz) ---------- */

/**
 * Förderung eines Beitragsjahres nach altem Riester-Recht.
 * p: { eb, status, brutto, kinderJahrgaenge: [Geburtsjahre der zulageberechtigten Kinder],
 *      zve, splitting, grenzsteuersatz }
 */
function foerderungAlt(p) {
  const c = CONFIG.alt;
  const eb = Math.max(0, zahl(p.eb, 0));
  const jg = p.kinderJahrgaenge || [];
  const r = {
    berechtigt: true, grund: 0, kind: 0, zulagen: 0, grundVoll: 0, kindVoll: 0,
    meb: c.sockelbetrag, faktor: 0, abzug: 0, ersparnis: 0, mehrerstattung: 0, gesamt: 0,
    steuervorteil: true,
  };
  const status = p.status || 'unmittelbar';
  if (status === 'selbststaendig') {
    r.berechtigt = false;
    r.meb = 0;
    return r;
  }
  r.grundVoll = c.grundzulage;
  r.kindVoll = summe(jg, (j) => (j >= c.kinderStichjahr ? c.kinderzulage : c.kinderzulageVorStichjahr));
  const voll = r.grundVoll + r.kindVoll;

  if (status === 'mittelbar') {
    r.steuervorteil = false;
    r.meb = c.sockelbetrag;
    r.faktor = eb >= c.sockelbetrag ? 1 : 0;
  } else {
    const brutto = Math.max(0, zahl(p.brutto, 0));
    r.meb = Math.max(c.sockelbetrag, Math.min(c.mebSatz * brutto, c.hoechstbetrag) - voll);
    r.faktor = eb >= r.meb ? 1 : eb / r.meb;
  }
  r.grund = r.grundVoll * r.faktor;
  r.kind = r.kindVoll * r.faktor;
  r.zulagen = r.grund + r.kind;
  if (r.steuervorteil) {
    r.abzug = Math.min(eb + r.zulagen, c.hoechstbetrag);
    r.ersparnis = steuerersparnis(p.zve, r.abzug, p);
    r.mehrerstattung = Math.max(0, r.ersparnis - r.zulagen);
  }
  r.gesamt = r.zulagen + r.mehrerstattung;
  return r;
}

/* ---------- Projektion & Auszahlung ---------- */

/** Kinder mit Kindergeld im Jahr t, die diesem Vertrag zugeordnet sind. */
function aktiveKinder(kinder, t) {
  return (kinder || []).filter((k) => {
    if (!k || !k.zugeordnet) return false;
    const gj = zahl(k.geburtsjahr, NaN);
    if (!isFinite(gj)) return false;
    const bis = k.bis25 ? CONFIG.kindergeld.bisAlterAusbildung : CONFIG.kindergeld.bisAlter;
    return gj <= t && t <= gj + bis;
  });
}

/** K(t) = K(t−1) × (1 + n) + Einzahlung(t) × (1 + n / 2); liefert [K0, K1, …, KN]. */
function kapitalVerlauf(start, netto, einzahlungen) {
  const v = [start];
  let k = start;
  for (const e of einzahlungen) {
    k = k * (1 + netto) + e * (1 + netto / 2);
    v.push(k);
  }
  return v;
}

/** Monatsrate eines Auszahlplans: K × i / (1 − (1 + i)^−m). */
function monatsrate(kapital, zinsJahr, rentenbeginnAlter, bisAlter) {
  const ende = bisAlter || CONFIG.auszahlung.planBisAlter;
  const m = Math.round((ende - rentenbeginnAlter) * 12);
  if (!(kapital > 0) || m <= 0) return 0;
  const i = zinsJahr / 12;
  if (Math.abs(i) < EPS) return kapital / m;
  return (kapital * i) / (1 - Math.pow(1 + i, -m));
}

/* ---------- Eingaben prüfen ---------- */

/**
 * Prüft und bereinigt Rohdaten (Zahlen oder null). Ungültige Werte werden begrenzt
 * bzw. durch Standardwerte ersetzt; die Meldungen kommen in `fehler` (je Feld).
 */
function pruefeEingaben(roh, heuteJahr) {
  const d = CONFIG.defaults;
  const g = CONFIG.grenzen;
  const jahr = zahl(heuteJahr, new Date().getFullYear());
  const e = roh || {};
  const fehler = {};
  const w = {};

  const nichtNegativ = (feld, wert, ersatz) => {
    const v = zahl(wert, null);
    if (v === null) return ersatz;
    if (v < 0) { fehler[feld] = 'Keine negativen Werte.'; return 0; }
    return v;
  };
  const bereich = (feld, wert, ersatz, min, max, text) => {
    const v = zahl(wert, null);
    if (v === null) return ersatz;
    if (v < min || v > max) { fehler[feld] = text; return begrenze(v, min, max); }
    return v;
  };

  // Geburtsjahr
  w.geburtsjahr = zahl(e.geburtsjahr, null);
  if (w.geburtsjahr === null) {
    fehler.geburtsjahr = 'Bitte Geburtsjahr angeben.';
    w.geburtsjahr = jahr - 35;
  } else if (w.geburtsjahr !== Math.floor(w.geburtsjahr) || w.geburtsjahr < g.geburtsjahrMin || w.geburtsjahr > jahr) {
    fehler.geburtsjahr = `Geburtsjahr zwischen ${g.geburtsjahrMin} und ${jahr}.`;
    w.geburtsjahr = begrenze(Math.round(w.geburtsjahr), g.geburtsjahrMin, jahr);
  }

  w.status = ['unmittelbar', 'mittelbar', 'selbststaendig'].includes(e.status) ? e.status : 'unmittelbar';
  w.verheiratet = !!e.verheiratet;
  if (w.status === 'mittelbar' && !w.verheiratet) {
    fehler.status = 'Mittelbar förderberechtigt nur über den Ehepartner – Familienstand prüfen.';
  }

  // Kinder
  w.kinder = (Array.isArray(e.kinder) ? e.kinder : []).map((k, i) => {
    let gj = zahl(k && k.geburtsjahr, null);
    if (gj === null || gj !== Math.floor(gj) || gj < g.kindGeburtsjahrMin || gj > g.startjahrMax) {
      fehler['kind' + i] = 'Geburtsjahr des Kindes prüfen.';
      gj = gj === null ? null : begrenze(Math.round(gj), g.kindGeburtsjahrMin, g.startjahrMax);
    }
    return { geburtsjahr: gj, zugeordnet: !!(k && k.zugeordnet), bis25: !!(k && k.bis25) };
  });

  w.brutto = nichtNegativ('brutto', e.brutto, 0);
  w.zveEingabe = zahl(e.zve, null) === null ? null : nichtNegativ('zve', e.zve, 0);

  // Eigenbeitrag
  const ebMax = CONFIG.neu.einzahlungMax;
  let ebM = nichtNegativ('ebMonat', e.ebMonat, 0);
  if (ebM * 12 > ebMax + EPS) {
    fehler.ebMonat = `Maximal ${ebMax.toLocaleString('de-DE')} € pro Jahr (${ebMax / 12} € im Monat).`;
    ebM = ebMax / 12;
  }
  w.ebMonat = ebM;

  w.riester = !!e.riester;
  w.riesterGuthaben = nichtNegativ('riesterGuthaben', e.riesterGuthaben, 0);

  // Erweitert
  w.rentenbeginnAlter = bereich('rentenbeginnAlter', e.rentenbeginnAlter, d.rentenbeginnAlter,
    g.rentenbeginnMin, g.rentenbeginnMax, `Rentenbeginn zwischen ${g.rentenbeginnMin} und ${g.rentenbeginnMax}.`);
  w.rentenbeginnAlter = Math.round(w.rentenbeginnAlter);
  const startMin = Math.max(CONFIG.neu.abBeitragsjahr, jahr);
  w.startjahr = bereich('startjahr', e.startjahr, startMin, CONFIG.neu.abBeitragsjahr, g.startjahrMax,
    `Startjahr ab ${CONFIG.neu.abBeitragsjahr}.`);
  w.startjahr = Math.round(w.startjahr);

  let ebP = nichtNegativ('ebPartner', e.ebPartner, 0);
  if (ebP > ebMax) { fehler.ebPartner = `Maximal ${ebMax.toLocaleString('de-DE')} € pro Jahr.`; ebP = ebMax; }
  w.ebPartner = ebP;
  w.bonusErhalten = !!e.bonusErhalten;
  w.grenzsteuersatz = zahl(e.grenzsteuersatz, null) === null ? null
    : bereich('grenzsteuersatz', e.grenzsteuersatz, null, 0, g.grenzsteuersatzMax, 'Grenzsteuersatz zwischen 0 und 45 %.');

  w.avdRendite = bereich('avdRendite', e.avdRendite, d.avdRendite, 0, g.renditeMax, 'Rendite zwischen 0 und 15 %.');
  w.avdKosten = bereich('avdKosten', e.avdKosten, d.avdKosten, 0, g.kostenMax, 'Kosten zwischen 0 und 5 %.');
  w.riesterRendite = bereich('riesterRendite', e.riesterRendite, d.riesterRendite, 0, g.renditeMax, 'Rendite zwischen 0 und 15 %.');
  w.riesterKosten = bereich('riesterKosten', e.riesterKosten, d.riesterKosten, 0, g.kostenMax, 'Kosten zwischen 0 und 5 %.');
  w.riesterGarantie = zahl(e.riesterGarantie, null) === null ? null : nichtNegativ('riesterGarantie', e.riesterGarantie, 0);
  w.rentenfaktor = zahl(e.rentenfaktor, null) === null ? null : nichtNegativ('rentenfaktor', e.rentenfaktor, 0);

  const wkText = `Je max. ${g.wechselkostenMax} €.`;
  w.wechselAlt = bereich('wechselAlt', e.wechselAlt, d.wechselkostenAlt, 0, g.wechselkostenMax, wkText);
  w.wechselNeu = bereich('wechselNeu', e.wechselNeu, d.wechselkostenNeu, 0, g.wechselkostenMax, wkText);

  w.auszahlZins = bereich('auszahlZins', e.auszahlZins, d.auszahlZins, 0, g.auszahlZinsMax, 'Zins zwischen 0 und 10 %.');
  w.teilkapital = bereich('teilkapital', e.teilkapital, d.teilkapital, 0, g.teilkapitalMax, 'Teilkapital 0 bis 30 %.');
  w.inflation = bereich('inflation', e.inflation, d.inflation, 0, g.inflationMax, 'Inflation zwischen 0 und 10 %.');
  w.kaufkraft = !!e.kaufkraft;

  return { werte: w, fehler };
}

/* ---------- Hauptberechnung ---------- */

/** Förderung (alt und neu) für jedes Jahr der Ansparphase. */
function foerderjahre(w, zve) {
  const ende = w.geburtsjahr + w.rentenbeginnAlter - 1;
  const eb = w.ebMonat * 12;
  const bonusMoeglich = w.status === 'unmittelbar' && !w.bonusErhalten &&
    w.startjahr - w.geburtsjahr - 1 < CONFIG.neu.bonusAlterUnter;
  const jahre = [];
  // Mindestens das Startjahr berechnen (für die Karte „erstes Jahr“), auch wenn die Ansparphase leer ist.
  const letztes = Math.max(ende, w.startjahr);
  for (let t = w.startjahr; t <= letztes; t++) {
    const kinder = aktiveKinder(w.kinder, t);
    const steuer = { zve, splitting: w.verheiratet, grenzsteuersatz: w.grenzsteuersatz };
    const neu = foerderungNeu(Object.assign({
      eb, status: w.status, ebPartner: w.ebPartner, kinder: kinder.length,
      bonus: bonusMoeglich && t === w.startjahr, alter: t - w.geburtsjahr - 1,
    }, steuer));
    const alt = foerderungAlt(Object.assign({
      eb, status: w.status, brutto: w.brutto, kinderJahrgaenge: kinder.map((k) => k.geburtsjahr),
    }, steuer));
    jahre.push({ jahr: t, eb, kinder: kinder.length, neu, alt, inAnsparphase: t <= ende });
  }
  return { jahre: jahre.filter((j) => j.inAnsparphase), erstesJahr: jahre[0], ende };
}

/** Kapitalwerte eines Szenarios aus Verlauf und Auszahlungsparametern. */
function auszahlung(kapital, w) {
  const teil = kapital * w.teilkapital;
  const rest = kapital - teil;
  return {
    kapital,
    teilkapital: teil,
    verrentung: rest,
    rate: monatsrate(rest, w.auszahlZins, w.rentenbeginnAlter),
  };
}

function szenarioAufbauen(id, w, jahre, cfg) {
  const eb = w.ebMonat * 12;
  const foerd = jahre.map((j) => j[cfg.recht]);
  const einzahlungen = foerd.map((f) => eb + f.zulagen);
  let verlauf = kapitalVerlauf(cfg.start, cfg.netto, einzahlungen);
  if (cfg.ruhend) {
    const ruhend = kapitalVerlauf(cfg.ruhend.start, cfg.ruhend.netto, jahre.map(() => 0));
    verlauf = verlauf.map((k, i) => k + ruhend[i]);
  }
  const summeEB = eb * jahre.length;
  const summeZulagen = summe(foerd, (f) => f.zulagen);
  const summeSteuer = summe(foerd, (f) => f.mehrerstattung);
  const erstes = foerd[0] || null;
  const s = Object.assign({
    id,
    name: CONFIG.szenarien[id],
    recht: cfg.recht,
    start: cfg.start + (cfg.ruhend ? cfg.ruhend.start : 0),
    verlauf,
    foerderungJahr1: erstes ? erstes.gesamt : 0,
    quoteJahr1: erstes && eb > 0 ? erstes.gesamt / eb : null,
    foerderungLaufzeit: summeZulagen + summeSteuer,
    quoteLaufzeit: summeEB > 0 ? (summeZulagen + summeSteuer) / summeEB : null,
    summeEB,
    summeZulagen,
    summeSteuer,
    garantie: cfg.garantie,
    rente: null,
  }, auszahlung(verlauf[verlauf.length - 1], w));
  if (cfg.rentenfaktor) s.rente = (s.verrentung / 10000) * cfg.rentenfaktor;
  return s;
}

/** Kapital von Szenario C bzw. AVD für eine gegebene AVD-Rendite vor Kosten. */
function kapitalC(w, jahre, startC, rendite) {
  const eb = w.ebMonat * 12;
  const v = kapitalVerlauf(startC, rendite - w.avdKosten, jahre.map((j) => eb + j.neu.zulagen));
  return v[v.length - 1];
}

/** Bisektion: ab welcher AVD-Rendite vor Kosten liegt C vor A? */
function breakEven(w, jahre, kapitalA, startC) {
  const f = (r) => kapitalC(w, jahre, startC, r) - kapitalA;
  let lo = -0.1;
  let hi = 0.3;
  if (f(lo) > 0) return { status: 'immer', rendite: lo };
  if (f(hi) <= 0) return { status: 'nie', rendite: hi };
  for (let i = 0; i < 200 && hi - lo > 1e-10; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return { status: 'ok', rendite: (lo + hi) / 2 };
}

/** Tipps, die nur bei Relevanz erscheinen. */
function tippsErmitteln(w, erstes) {
  const c = CONFIG.neu;
  const eb = w.ebMonat * 12;
  const tipps = [];
  const fmt = (x) => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const neuBerechtigt = erstes && erstes.neu.berechtigt;
  const minMonat = c.mindestbeitrag / 12;
  const grundVollMonat = c.foerderfaehigMax / 12;
  const kindVollMonat = c.kinderzulageMax / 12;

  if (neuBerechtigt && eb > 0 && eb < c.mindestbeitrag) {
    tipps.push(`Unter ${c.mindestbeitrag} € im Jahr (${fmt(minMonat)} €/Monat) gibt es keine Zulage.`);
  }
  if (neuBerechtigt && w.status !== 'mittelbar' && eb < c.foerderfaehigMax) {
    tipps.push(`Volle Grundzulage (${c.grundzulageMax} €) ab ${fmt(grundVollMonat)} €/Monat.`);
  }
  if (neuBerechtigt && erstes.kinder > 0) {
    const basis = w.status === 'mittelbar' ? w.ebPartner : eb;
    if (basis < c.kinderzulageMax) {
      tipps.push(w.status === 'mittelbar'
        ? `Volle Kinderzulage (${c.kinderzulageMax} € je Kind) ab ${fmt(kindVollMonat)} €/Monat Eigenbeitrag des Partners.`
        : `Volle Kinderzulage (${c.kinderzulageMax} € je Kind) ab ${fmt(kindVollMonat)} €/Monat.`);
    }
  }
  if (eb > c.foerderfaehigMax) {
    tipps.push(`Über ${c.foerderfaehigMax.toLocaleString('de-DE')} € im Jahr (${fmt(grundVollMonat)} €/Monat) gibt es keine zusätzliche Förderung.`);
  }
  if (w.riester && erstes && erstes.alt.berechtigt && w.status === 'unmittelbar' && eb < erstes.alt.meb - EPS) {
    tipps.push(`Riester: Für die volle Zulage mind. ${fmt(Math.ceil(erstes.alt.meb / 12 * 100) / 100)} €/Monat.`);
  }
  return tipps;
}

/** Hinweise für Berater (kurz). */
function hinweiseErmitteln(w) {
  const h = [];
  if (w.riester) h.push('Umstellung bzw. Wechsel ist unwiderruflich und gilt für alle Riester-Verträge.');
  h.push('AVD ohne Beitragsgarantie gerechnet.');
  h.push(`AVD-Auszahlung frühestens mit ${CONFIG.auszahlung.avdFruehestensAlter}.`);
  if (w.status === 'mittelbar') {
    h.push('Mittelbar: Behält der Partner die alte Riester-Förderung, gibt es für ein neues AVD keine Zulage.');
  }
  h.push(w.riester
    ? 'Auszahlungen bei A–D voll nachgelagert steuerpflichtig (Brutto-Vergleich).'
    : 'Auszahlungen voll nachgelagert steuerpflichtig (Brutto-Betrachtung).');
  h.push('Steuerersparnis ohne Solidaritätszuschlag und Kirchensteuer.');
  h.push('Modellrechnung mit konstanten Beiträgen, Einkommen und Renditen; keine Garantie.');
  h.push('Rechtsstand: ' + CONFIG.rechtsstand + '.');
  return h;
}

/**
 * Vollständige Berechnung.
 * input: Rohdaten (siehe pruefeEingaben), heuteJahr: aktuelles Kalenderjahr.
 */
function berechne(input, heuteJahr) {
  const { werte: w, fehler } = pruefeEingaben(input, heuteJahr);
  const zveGeschaetzt = w.zveEingabe === null;
  const zve = zveGeschaetzt ? Math.floor(w.brutto * CONFIG.steuer.zveSchaetzungAnteil) : w.zveEingabe;
  const eb = w.ebMonat * 12;
  const { jahre, erstesJahr, ende } = foerderjahre(w, zve);
  const laufzeit = jahre.length;
  const rentenbeginnJahr = w.geburtsjahr + w.rentenbeginnAlter;

  const warnungen = [];
  if (laufzeit === 0) {
    warnungen.push('Der Rentenbeginn liegt vor dem Startjahr – keine Ansparphase.');
  }
  if (w.status === 'selbststaendig' && erstesJahr && !erstesJahr.neu.berechtigt) {
    warnungen.push(`Selbstständige sind nur bis unter ${CONFIG.neu.selbststaendigAlterUnter} förderberechtigt.`);
  }

  const nettoR = w.riesterRendite - w.riesterKosten;
  const nettoA = w.avdRendite - w.avdKosten;
  const szenarien = [];
  let be = null;

  if (w.riester) {
    const g = w.riesterGuthaben;
    const startC = Math.max(0, g - w.wechselAlt - w.wechselNeu);
    const garantieAB = w.riesterGarantie !== null && w.riesterGarantie > 0
      ? { text: null, betrag: w.riesterGarantie }
      : { text: 'laut Vertrag', betrag: null };
    szenarien.push(szenarioAufbauen('A', w, jahre, { recht: 'alt', start: g, netto: nettoR, garantie: garantieAB, rentenfaktor: w.rentenfaktor }));
    szenarien.push(szenarioAufbauen('B', w, jahre, { recht: 'neu', start: g, netto: nettoR, garantie: garantieAB, rentenfaktor: w.rentenfaktor }));
    szenarien.push(szenarioAufbauen('C', w, jahre, { recht: 'neu', start: startC, netto: nettoA, garantie: { text: 'keine', betrag: null } }));
    szenarien.push(szenarioAufbauen('D', w, jahre, {
      recht: 'neu', start: 0, netto: nettoA, ruhend: { start: g, netto: nettoR },
      garantie: { text: 'nur aufs Altguthaben', betrag: null },
    }));
    szenarien.find((s) => s.id === 'C').wechselkosten = Math.min(g, w.wechselAlt + w.wechselNeu);
    if (laufzeit > 0) be = breakEven(w, jahre, szenarien[0].kapital, startC);
  } else {
    szenarien.push(szenarioAufbauen('AVD', w, jahre, { recht: 'neu', start: 0, netto: nettoA, garantie: { text: 'keine', betrag: null } }));
  }

  // Kaufkraft: Kapitalgrößen auf heutige Kaufkraft (Beginn der Ansparphase) abzinsen.
  const defl = (k) => (w.kaufkraft ? Math.pow(1 + w.inflation, k) : 1);
  const faktorEnde = 1 / defl(laufzeit);
  for (const s of szenarien) {
    s.verlaufAnzeige = s.verlauf.map((k, i) => k / defl(i));
    for (const f of ['kapital', 'teilkapital', 'verrentung', 'rate', 'rente']) {
      s[f + 'Anzeige'] = s[f] === null ? null : s[f] * faktorEnde;
    }
    if (s.garantie.betrag !== null) s.garantie.betragAnzeige = s.garantie.betrag * faktorEnde;
  }
  const a = szenarien.find((s) => s.id === 'A');
  for (const s of szenarien) {
    s.diffA = a ? s.kapital - a.kapital : null;
    s.diffAAnzeige = a ? s.kapitalAnzeige - a.kapitalAnzeige : null;
    s.diffAProzent = a && a.kapital > 0 ? s.kapital / a.kapital - 1 : null;
  }

  // Erstes Jahr (AVD / neue Förderung)
  const n1 = erstesJahr.neu;
  const erstes = {
    jahr: erstesJahr.jahr,
    eb,
    kinder: erstesJahr.kinder,
    neu: n1,
    alt: erstesJahr.alt,
    quote: eb > 0 ? n1.gesamt / eb : null,
    staatsanteil: eb + n1.gesamt > 0 ? n1.gesamt / (eb + n1.gesamt) : null,
    nettoMonat: (eb - n1.mehrerstattung) / 12,
    quoteAlt: eb > 0 ? erstesJahr.alt.gesamt / eb : null,
  };

  return {
    werte: w,
    fehler,
    warnungen,
    zve,
    zveGeschaetzt,
    eb,
    startjahr: w.startjahr,
    endjahr: ende,
    rentenbeginnJahr,
    laufzeit,
    jahre,
    erstes,
    szenarien,
    breakEven: be,
    kaufkraft: w.kaufkraft,
    tipps: tippsErmitteln(w, erstesJahr),
    hinweise: hinweiseErmitteln(w),
    rechtsstand: CONFIG.rechtsstand,
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    CONFIG,
    estGrundtarif,
    einkommensteuer,
    steuerersparnis,
    grundzulageNeu,
    kinderzulageNeu,
    foerderungNeu,
    foerderungAlt,
    aktiveKinder,
    kapitalVerlauf,
    monatsrate,
    pruefeEingaben,
    berechne,
    runde2,
  };
}
