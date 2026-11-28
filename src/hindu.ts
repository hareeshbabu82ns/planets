// Jyotish (Hindu astronomy) helpers: sidereal zodiac (Rashi), Nakshatra, Tithi, Vara,
// Lahiri ayanamsa and the lunar nodes Rahu & Ketu.

export const RASHIS = [
  ['Mesha', 'मेष', 'Aries'], ['Vrishabha', 'वृषभ', 'Taurus'], ['Mithuna', 'मिथुन', 'Gemini'], ['Karka', 'कर्क', 'Cancer'],
  ['Simha', 'सिंह', 'Leo'], ['Kanya', 'कन्या', 'Virgo'], ['Tula', 'तुला', 'Libra'], ['Vrishchika', 'वृश्चिक', 'Scorpio'],
  ['Dhanu', 'धनु', 'Sagittarius'], ['Makara', 'मकर', 'Capricorn'], ['Kumbha', 'कुम्भ', 'Aquarius'], ['Meena', 'मीन', 'Pisces'],
];

export const NAKSHATRAS = [
  ['Ashwini', 'अश्विनी'], ['Bharani', 'भरणी'], ['Krittika', 'कृत्तिका'], ['Rohini', 'रोहिणी'], ['Mrigashira', 'मृगशिरा'],
  ['Ardra', 'आर्द्रा'], ['Punarvasu', 'पुनर्वसु'], ['Pushya', 'पुष्य'], ['Ashlesha', 'आश्लेषा'], ['Magha', 'मघा'],
  ['Purva Phalguni', 'पूर्व फाल्गुनी'], ['Uttara Phalguni', 'उत्तर फाल्गुनी'], ['Hasta', 'हस्त'], ['Chitra', 'चित्रा'],
  ['Swati', 'स्वाति'], ['Vishakha', 'विशाखा'], ['Anuradha', 'अनुराधा'], ['Jyeshtha', 'ज्येष्ठा'], ['Mula', 'मूल'],
  ['Purva Ashadha', 'पूर्वाषाढ़ा'], ['Uttara Ashadha', 'उत्तराषाढ़ा'], ['Shravana', 'श्रवण'], ['Dhanishta', 'धनिष्ठा'],
  ['Shatabhisha', 'शतभिषा'], ['Purva Bhadrapada', 'पूर्व भाद्रपद'], ['Uttara Bhadrapada', 'उत्तर भाद्रपद'], ['Revati', 'रेवती'],
];

const TITHIS = [
  'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
  'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi',
];

export const VARAS = [
  ['Ravivara', 'रविवार'], ['Somavara', 'सोमवार'], ['Mangalavara', 'मंगलवार'], ['Budhavara', 'बुधवार'],
  ['Guruvara', 'गुरुवार'], ['Shukravara', 'शुक्रवार'], ['Shanivara', 'शनिवार'],
];

/** Lahiri (Chitrapaksha) ayanamsa in degrees. tt = days since J2000 */
export function lahiriAyanamsa(tt: number): number {
  const T = tt / 36525; // centuries
  return 23.857092 + (5028.796195 * T + 1.1054348 * T * T) / 3600;
}

/** General precession in longitude since J2000 (deg) – converts J2000 ecliptic longitude to "of date" */
export function precessionLongitude(tt: number): number {
  const T = tt / 36525;
  return (5028.796195 * T + 1.1054348 * T * T) / 3600;
}

/** Mean longitude of the Moon's ascending node (Rahu), ecliptic of date, degrees */
export function meanRahu(tt: number): number {
  const T = tt / 36525;
  const om = 125.0445479 - 1934.1362891 * T + 0.0020754 * T * T + (T * T * T) / 467441;
  return ((om % 360) + 360) % 360;
}

export const norm360 = (x: number) => ((x % 360) + 360) % 360;

export interface SiderealInfo {
  lon: number; // sidereal longitude
  rashi: number;
  degInRashi: number;
  nakshatra: number;
  pada: number;
}

export function sidereal(tropicalOfDate: number, tt: number): SiderealInfo {
  const lon = norm360(tropicalOfDate - lahiriAyanamsa(tt));
  const nakLen = 360 / 27;
  return {
    lon,
    rashi: Math.floor(lon / 30),
    degInRashi: lon % 30,
    nakshatra: Math.floor(lon / nakLen),
    pada: Math.floor((lon % nakLen) / (nakLen / 4)) + 1,
  };
}

export function tithi(moonLon: number, sunLon: number) {
  const d = norm360(moonLon - sunLon);
  const n = Math.floor(d / 12); // 0..29
  const shukla = n < 15;
  const idx = n % 15;
  let name: string;
  if (idx === 14) name = shukla ? 'Purnima' : 'Amavasya';
  else name = TITHIS[idx];
  return { n: n + 1, name, paksha: shukla ? 'Shukla' : 'Krishna', progress: (d % 12) / 12, elongation: d };
}

export function fmtDeg(d: number): string {
  const deg = Math.floor(d);
  const mf = (d - deg) * 60;
  const m = Math.floor(mf);
  const s = Math.floor((mf - m) * 60);
  return `${deg}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″`;
}
