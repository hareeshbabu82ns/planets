// Star figures for Hindu sky lore: the 27 Nakshatra asterisms (with their yogatara / junction star),
// the 12 zodiacal (Rashi) constellations, and other notable stars of Indian tradition.
// Coordinates are J2000 RA / Dec in degrees.

export type Star = [number, number]; // [ra, dec]

export interface Figure {
  name: string;
  deva: string;
  stars: Record<string, Star>;
  lines: string[][]; // polylines through star keys
  yoga?: string; // yogatara (junction star) key
  yogaName?: string;
}

const S = {
  // Aries
  gAri: [28.383, 19.294], bAri: [28.660, 20.808], aAri: [31.793, 23.462], a41Ari: [42.496, 27.260], a35Ari: [40.863, 27.707], a39Ari: [41.977, 29.247],
  // Taurus
  alcyone: [56.871, 24.105], electra: [56.219, 24.113], atlas: [57.290, 24.053], maia: [56.457, 24.368], merope: [56.581, 23.948], taygeta: [56.302, 24.467],
  aTau: [68.980, 16.509], th2Tau: [67.166, 15.871], gTau: [64.948, 15.628], d1Tau: [65.734, 17.543], eTau: [67.154, 19.180], bTau: [81.573, 28.608],
  zTau: [84.411, 21.143], lTau: [60.170, 12.490], oTau: [51.203, 9.029],
  // Orion
  lOri: [83.784, 9.934], phi1Ori: [83.705, 9.489], phi2Ori: [84.227, 9.290], aOri: [88.793, 7.407],
  // Gemini
  aGem: [113.650, 31.888], bGem: [116.329, 28.026], tGem: [107.785, 30.245], eGem: [100.983, 25.131], muGem: [95.740, 22.514], etaGem: [93.719, 22.507],
  dGem: [110.031, 21.982], zGem: [106.027, 20.570], gGem: [99.428, 16.399],
  // Cancer
  dCnc: [131.171, 18.154], gCnc: [130.821, 21.469], thCnc: [127.898, 18.094], iCnc: [131.674, 28.760], bCnc: [124.129, 9.186], aCnc: [134.622, 11.858],
  // Hydra head
  eHya: [131.694, 6.419], dHya: [129.414, 5.704], sHya: [129.689, 3.341], etaHya: [130.806, 3.399], rhoHya: [132.108, 5.838], zHya: [133.848, 5.946],
  // Leo
  aLeo: [152.093, 11.967], etaLeo: [151.833, 16.763], gLeo: [154.993, 19.842], zLeo: [154.173, 23.417], muLeo: [148.191, 26.007], eLeo: [146.463, 23.774],
  dLeo: [168.527, 20.524], thLeo: [168.560, 15.430], bLeo: [177.265, 14.572], a93Leo: [179.004, 20.219],
  // Virgo
  bVir: [177.674, 1.765], etaVir: [184.976, -0.667], gVir: [190.415, -1.449], dVir: [193.901, 3.397], eVir: [195.544, 10.959], thVir: [197.487, -5.539],
  aVir: [201.298, -11.161], zVir: [203.673, -0.596],
  // Corvus
  gCrv: [183.952, -17.542], dCrv: [187.466, -16.515], bCrv: [188.597, -23.397], eCrv: [182.531, -22.620], aCrv: [182.103, -24.729],
  // Bootes
  aBoo: [213.915, 19.182],
  // Libra
  a2Lib: [222.720, -16.042], bLib: [229.252, -9.383], gLib: [233.882, -14.790], sLib: [226.018, -25.282], iLib: [228.055, -19.792],
  // Scorpius
  b1Sco: [241.359, -19.806], dSco: [240.083, -22.622], piSco: [239.713, -26.114], sSco: [245.297, -25.593], aSco: [247.352, -26.432], tSco: [248.971, -28.216],
  eSco: [252.541, -34.293], mu1Sco: [252.968, -38.047], z2Sco: [254.655, -42.362], etaSco: [258.038, -43.239], thSco: [264.330, -42.998],
  i1Sco: [266.896, -40.127], kSco: [265.622, -39.030], lSco: [263.402, -37.104], uSco: [262.691, -37.296],
  // Sagittarius
  g2Sgr: [271.452, -30.424], dSgr: [275.249, -29.828], eSgr: [276.043, -34.385], lSgr: [276.993, -25.422], phiSgr: [281.414, -26.991],
  sSgr: [283.816, -26.297], tSgr: [286.735, -27.671], zSgr: [285.653, -29.880],
  // Aquila
  aAql: [297.696, 8.868], gAql: [296.565, 10.613], bAql: [298.828, 6.407],
  // Delphinus
  aDel: [309.910, 15.912], bDel: [309.387, 14.595], dDel: [310.865, 15.075], g2Del: [311.665, 16.124],
  // Capricornus
  a2Cap: [304.514, -12.545], bCap: [305.253, -14.781], psiCap: [311.524, -25.271], omCap: [312.955, -26.919], zCap: [321.667, -22.411],
  dCap: [326.760, -16.127], gCap: [325.023, -16.662], iCap: [320.562, -16.835], thCap: [316.487, -17.233],
  // Aquarius
  eAqr: [311.919, -9.496], bAqr: [322.890, -5.571], aAqr: [331.446, -0.320], gAqr: [335.414, -1.387], zAqr: [337.208, -0.020], etaAqr: [338.839, -0.117],
  thAqr: [334.208, -7.783], lAqr: [343.154, -7.580], dAqr: [343.663, -15.821],
  // Pegasus / Andromeda
  aPeg: [346.190, 15.205], bPeg: [345.944, 28.083], gPeg: [3.309, 15.184], aAnd: [2.097, 29.090],
  // Pisces
  gPsc: [349.291, 3.282], kPsc: [351.733, 1.256], lPsc: [355.512, 1.780], iPsc: [354.987, 5.626], thPsc: [351.992, 6.379], omPsc: [359.828, 6.863],
  dPsc: [12.171, 7.585], ePsc: [15.736, 7.890], zPsc: [18.433, 7.575], muPsc: [22.546, 6.144], nuPsc: [25.358, 5.488], aPsc: [30.512, 2.764],
  oPsc: [26.349, 9.158], etaPsc: [22.871, 15.346],
} satisfies Record<string, Star>;
type K = keyof typeof S;

function fig(name: string, deva: string, lines: K[][], yoga?: K, yogaName?: string): Figure {
  const stars: Record<string, Star> = {};
  for (const l of lines) for (const k of l) stars[k] = S[k];
  if (yoga) stars[yoga] = S[yoga];
  return { name, deva, stars, lines: lines as string[][], yoga, yogaName };
}

/** The 27 Nakshatras, in order from Ashwini. */
export const NAKSHATRA_FIGURES: Figure[] = [
  fig('Ashwini', 'अश्विनी', [['gAri', 'bAri', 'aAri']], 'bAri', 'β Arietis (Sheratan)'),
  fig('Bharani', 'भरणी', [['a35Ari', 'a39Ari', 'a41Ari', 'a35Ari']], 'a41Ari', '41 Arietis'),
  fig('Krittika', 'कृत्तिका', [['taygeta', 'maia', 'electra', 'merope', 'alcyone', 'atlas']], 'alcyone', 'η Tauri (Alcyone)'),
  fig('Rohini', 'रोहिणी', [['eTau', 'd1Tau', 'gTau', 'th2Tau', 'aTau']], 'aTau', 'α Tauri (Aldebaran)'),
  fig('Mrigashira', 'मृगशिरा', [['lOri', 'phi1Ori', 'phi2Ori', 'lOri']], 'lOri', 'λ Orionis (Meissa)'),
  fig('Ardra', 'आर्द्रा', [], 'aOri', 'α Orionis (Betelgeuse)'),
  fig('Punarvasu', 'पुनर्वसु', [['aGem', 'bGem']], 'bGem', 'β Geminorum (Pollux)'),
  fig('Pushya', 'पुष्य', [['gCnc', 'dCnc', 'thCnc', 'gCnc']], 'dCnc', 'δ Cancri (Asellus Australis)'),
  fig('Ashlesha', 'आश्लेषा', [['dHya', 'eHya', 'rhoHya', 'zHya', 'etaHya', 'sHya', 'dHya']], 'eHya', 'ε Hydrae'),
  fig('Magha', 'मघा', [['aLeo', 'etaLeo', 'gLeo', 'zLeo', 'muLeo', 'eLeo']], 'aLeo', 'α Leonis (Regulus)'),
  fig('Purva Phalguni', 'पूर्व फाल्गुनी', [['dLeo', 'thLeo']], 'dLeo', 'δ Leonis (Zosma)'),
  fig('Uttara Phalguni', 'उत्तर फाल्गुनी', [['bLeo', 'a93Leo']], 'bLeo', 'β Leonis (Denebola)'),
  fig('Hasta', 'हस्त', [['gCrv', 'dCrv', 'bCrv', 'eCrv', 'gCrv'], ['eCrv', 'aCrv']], 'dCrv', 'δ Corvi (Algorab)'),
  fig('Chitra', 'चित्रा', [], 'aVir', 'α Virginis (Spica)'),
  fig('Swati', 'स्वाति', [], 'aBoo', 'α Boötis (Arcturus)'),
  fig('Vishakha', 'विशाखा', [['a2Lib', 'bLib', 'gLib', 'iLib', 'a2Lib']], 'a2Lib', 'α Librae (Zubenelgenubi)'),
  fig('Anuradha', 'अनुराधा', [['b1Sco', 'dSco', 'piSco']], 'dSco', 'δ Scorpii (Dschubba)'),
  fig('Jyeshtha', 'ज्येष्ठा', [['sSco', 'aSco', 'tSco']], 'aSco', 'α Scorpii (Antares)'),
  fig('Mula', 'मूल', [['eSco', 'mu1Sco', 'z2Sco', 'etaSco', 'thSco', 'i1Sco', 'kSco', 'lSco', 'uSco']], 'lSco', 'λ Scorpii (Shaula)'),
  fig('Purva Ashadha', 'पूर्वाषाढ़ा', [['dSgr', 'eSgr']], 'dSgr', 'δ Sagittarii (Kaus Media)'),
  fig('Uttara Ashadha', 'उत्तराषाढ़ा', [['phiSgr', 'sSgr', 'tSgr', 'zSgr', 'phiSgr']], 'sSgr', 'σ Sagittarii (Nunki)'),
  fig('Shravana', 'श्रवण', [['gAql', 'aAql', 'bAql']], 'aAql', 'α Aquilae (Altair)'),
  fig('Dhanishta', 'धनिष्ठा', [['bDel', 'aDel', 'g2Del', 'dDel', 'bDel']], 'bDel', 'β Delphini (Rotanev)'),
  fig('Shatabhisha', 'शतभिषा', [], 'lAqr', 'λ Aquarii'),
  fig('Purva Bhadrapada', 'पूर्व भाद्रपद', [['aPeg', 'bPeg']], 'aPeg', 'α Pegasi (Markab)'),
  fig('Uttara Bhadrapada', 'उत्तर भाद्रपद', [['gPeg', 'aAnd']], 'gPeg', 'γ Pegasi (Algenib)'),
  fig('Revati', 'रेवती', [], 'zPsc', 'ζ Piscium'),
];

/** The 12 zodiacal constellations corresponding to the Rashis (Mesha … Meena). */
export const RASHI_FIGURES: Figure[] = [
  fig('Mesha', 'मेष', [['gAri', 'bAri', 'aAri', 'a41Ari']]),
  fig('Vrishabha', 'वृषभ', [['zTau', 'aTau', 'th2Tau', 'gTau', 'd1Tau', 'eTau', 'bTau'], ['gTau', 'lTau', 'oTau']]),
  fig('Mithuna', 'मिथुन', [['aGem', 'tGem', 'eGem', 'muGem', 'etaGem'], ['bGem', 'dGem', 'zGem', 'gGem'], ['aGem', 'bGem']]),
  fig('Karka', 'कर्क', [['iCnc', 'gCnc', 'dCnc', 'bCnc'], ['dCnc', 'aCnc']]),
  fig('Simha', 'सिंह', [['aLeo', 'etaLeo', 'gLeo', 'zLeo', 'muLeo', 'eLeo'], ['gLeo', 'dLeo', 'bLeo', 'thLeo', 'aLeo'], ['thLeo', 'dLeo']]),
  fig('Kanya', 'कन्या', [['bVir', 'etaVir', 'gVir', 'dVir', 'eVir'], ['gVir', 'thVir', 'aVir'], ['dVir', 'zVir', 'aVir']]),
  fig('Tula', 'तुला', [['a2Lib', 'bLib', 'gLib', 'sLib', 'a2Lib']]),
  fig('Vrishchika', 'वृश्चिक', [['b1Sco', 'dSco', 'piSco'], ['dSco', 'sSco', 'aSco', 'tSco', 'eSco', 'mu1Sco', 'z2Sco', 'etaSco', 'thSco', 'i1Sco', 'kSco', 'lSco']]),
  fig('Dhanu', 'धनु', [['g2Sgr', 'dSgr', 'eSgr', 'g2Sgr'], ['dSgr', 'lSgr', 'phiSgr', 'dSgr'], ['phiSgr', 'sSgr', 'tSgr', 'zSgr', 'phiSgr'], ['zSgr', 'eSgr']]),
  fig('Makara', 'मकर', [['a2Cap', 'bCap', 'psiCap', 'omCap', 'zCap', 'dCap', 'gCap', 'iCap', 'thCap', 'bCap']]),
  fig('Kumbha', 'कुम्भ', [['eAqr', 'bAqr', 'aAqr', 'gAqr', 'zAqr', 'etaAqr'], ['aAqr', 'thAqr', 'lAqr', 'dAqr']]),
  fig('Meena', 'मीन', [['gPsc', 'kPsc', 'lPsc', 'iPsc', 'thPsc', 'gPsc'], ['iPsc', 'omPsc', 'dPsc', 'ePsc', 'zPsc', 'muPsc', 'nuPsc', 'aPsc', 'oPsc', 'etaPsc']]),
];

export interface HinduStar {
  name: string;
  deva: string;
  western: string;
  ra: number;
  dec: number;
}

/** Notable stars of Indian astronomy / tradition (other than the Nakshatra yogataras). */
export const HINDU_STARS: HinduStar[] = [
  { name: 'Dhruva', deva: 'ध्रुव', western: 'Polaris', ra: 37.955, dec: 89.264 },
  { name: 'Kratu', deva: 'क्रतु', western: 'Dubhe', ra: 165.932, dec: 61.751 },
  { name: 'Pulaha', deva: 'पुलह', western: 'Merak', ra: 165.460, dec: 56.382 },
  { name: 'Pulastya', deva: 'पुलस्त्य', western: 'Phecda', ra: 178.458, dec: 53.695 },
  { name: 'Atri', deva: 'अत्रि', western: 'Megrez', ra: 183.857, dec: 57.033 },
  { name: 'Angiras', deva: 'अङ्गिरस्', western: 'Alioth', ra: 193.507, dec: 55.960 },
  { name: 'Vasishtha', deva: 'वसिष्ठ', western: 'Mizar', ra: 200.981, dec: 54.925 },
  { name: 'Arundhati', deva: 'अरुन्धती', western: 'Alcor', ra: 201.306, dec: 54.988 },
  { name: 'Marichi', deva: 'मरीचि', western: 'Alkaid', ra: 206.885, dec: 49.313 },
  { name: 'Agastya', deva: 'अगस्त्य', western: 'Canopus', ra: 95.988, dec: -52.696 },
  { name: 'Lubdhaka', deva: 'लुब्धक', western: 'Sirius', ra: 101.287, dec: -16.716 },
  { name: 'Abhijit', deva: 'अभिजित्', western: 'Vega', ra: 279.235, dec: 38.784 },
  { name: 'Brahmahridaya', deva: 'ब्रह्महृदय', western: 'Capella', ra: 79.172, dec: 45.998 },
  { name: 'Agni', deva: 'अग्नि', western: 'Elnath', ra: 81.573, dec: 28.608 },
  { name: 'Prajapati', deva: 'प्रजापति', western: 'δ Aurigae', ra: 89.882, dec: 54.285 },
  { name: 'Trishanku', deva: 'त्रिशङ्कु', western: 'Acrux (Crux)', ra: 186.650, dec: -63.099 },
];

/** Saptarishi (Big Dipper) figure, indices into HINDU_STARS. */
export const SAPTARISHI_LINES: number[][] = [[1, 2, 3, 4, 1], [4, 5, 6, 8]];
