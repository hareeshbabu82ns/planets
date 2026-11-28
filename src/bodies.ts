// Catalog of bodies: physical data, display info, Hindu (Jyotish / Sanskrit) names,
// and the parameters each ephemeris model needs.

export type BodyKind = 'star' | 'planet' | 'dwarf' | 'moon';

/** JPL mean orbital elements (https://ssd.jpl.nasa.gov/sats/elem/), epoch J2000 unless stated. */
export interface MeanElements {
  frame: 'laplace' | 'equatorial' | 'ecliptic';
  epochJd: number; // TDB
  a: number; // km (or AU for heliocentric bodies, see `au`)
  e: number;
  w: number; // argument of periapsis, deg
  M: number; // mean anomaly at epoch, deg
  i: number; // deg
  node: number; // deg
  P: number; // period, days (moons) — mean motion is 360/P
  Papsis?: number; // years
  Pnode?: number; // years
  poleRa?: number; // Laplace pole (deg, ICRF)
  poleDec?: number;
  au?: boolean; // a is in AU (heliocentric dwarf planets)
}

export interface BodyDef {
  id: string;
  name: string;
  kind: BodyKind;
  parent: string | null; // null for the Sun
  radius: number; // equatorial radius, km
  /** Tri-axial shape [x, y(polar), z] relative to radius; default sphere with flattening */
  shape?: [number, number, number];
  flattening?: number;
  color: string; // marker / fallback colour
  texture?: string; // file in /textures
  nightTexture?: string;
  cloudTexture?: string;
  hindu?: string; // transliterated Sanskrit/Hindi name
  hinduDeva?: string; // Devanagari
  hinduNote?: string;
  horizons: string; // JPL Horizons COMMAND id
  /** Which analytic model to use */
  model: 'planet' | 'moon' | 'jupiter-moon' | 'kepler' | 'sun';
  astroBody?: string; // astronomy-engine Body name
  jupIndex?: 'io' | 'europa' | 'ganymede' | 'callisto';
  elements?: MeanElements;
  rotationHours?: number; // for bodies astronomy-engine has no IAU model for (negative = retrograde)
  minor?: boolean; // small/irregular moon (toggle "minor moons")
  orbitPeriodDays: number;
  mass?: string;
  facts?: string;
}

const J2000 = 2451545.0;

const L = (ra: number, dec: number) => ({ poleRa: ra, poleDec: dec });

export const BODIES: BodyDef[] = [
  {
    id: 'sun', name: 'Sun', kind: 'star', parent: null, radius: 695700, color: '#ffcc55',
    texture: '2k_sun.jpg', hindu: 'Surya', hinduDeva: 'सूर्य', horizons: '10', model: 'sun', astroBody: 'Sun',
    orbitPeriodDays: 0, mass: '1.989×10³⁰ kg', facts: 'G2V main-sequence star; 99.86% of the Solar System mass.',
  },
  {
    id: 'mercury', name: 'Mercury', kind: 'planet', parent: 'sun', radius: 2440.5, color: '#a6a19b',
    texture: '2k_mercury.jpg', hindu: 'Budha', hinduDeva: 'बुध', horizons: '199', model: 'planet', astroBody: 'Mercury',
    orbitPeriodDays: 87.969, mass: '3.30×10²³ kg', facts: '3:2 spin–orbit resonance; largest temperature swing of any planet.',
  },
  {
    id: 'venus', name: 'Venus', kind: 'planet', parent: 'sun', radius: 6051.8, color: '#e8cda2',
    texture: '2k_venus_atmosphere.jpg', hindu: 'Shukra', hinduDeva: 'शुक्र', horizons: '299', model: 'planet', astroBody: 'Venus',
    orbitPeriodDays: 224.701, mass: '4.87×10²⁴ kg', facts: 'Retrograde rotation (243 d); hottest planet due to CO₂ greenhouse.',
  },
  {
    id: 'earth', name: 'Earth', kind: 'planet', parent: 'sun', radius: 6378.137, flattening: 0.0033528, color: '#4f8fe6',
    texture: '2k_earth_daymap.jpg', nightTexture: '2k_earth_nightmap.jpg', cloudTexture: '2k_earth_clouds.jpg',
    hindu: 'Prithvi (Bhumi)', hinduDeva: 'पृथ्वी', horizons: '399', model: 'planet', astroBody: 'Earth',
    orbitPeriodDays: 365.256, mass: '5.97×10²⁴ kg', facts: 'Axial tilt 23.44°.',
  },
  {
    id: 'mars', name: 'Mars', kind: 'planet', parent: 'sun', radius: 3396.2, flattening: 0.00589, color: '#d0603a',
    texture: '2k_mars.jpg', hindu: 'Mangala', hinduDeva: 'मङ्गल', horizons: '499', model: 'planet', astroBody: 'Mars',
    orbitPeriodDays: 686.98, mass: '6.42×10²³ kg', facts: 'Olympus Mons, the tallest volcano known.',
  },
  {
    id: 'jupiter', name: 'Jupiter', kind: 'planet', parent: 'sun', radius: 71492, flattening: 0.06487, color: '#d8b48a',
    texture: '2k_jupiter.jpg', hindu: 'Guru (Brihaspati)', hinduDeva: 'बृहस्पति', horizons: '599', model: 'planet', astroBody: 'Jupiter',
    orbitPeriodDays: 4332.59, mass: '1.90×10²⁷ kg', facts: '95 known moons; Great Red Spot storm.',
  },
  {
    id: 'saturn', name: 'Saturn', kind: 'planet', parent: 'sun', radius: 60268, flattening: 0.09796, color: '#e3cf9a',
    texture: '2k_saturn.jpg', hindu: 'Shani', hinduDeva: 'शनि', horizons: '699', model: 'planet', astroBody: 'Saturn',
    orbitPeriodDays: 10759.22, mass: '5.68×10²⁶ kg', facts: 'Main rings span ~74,500–140,200 km from its centre.',
  },
  {
    id: 'uranus', name: 'Uranus', kind: 'planet', parent: 'sun', radius: 25559, flattening: 0.02293, color: '#9fd8e0',
    texture: '2k_uranus.jpg', hindu: 'Arun', hinduDeva: 'अरुण', hinduNote: 'modern Hindi name', horizons: '799', model: 'planet', astroBody: 'Uranus',
    orbitPeriodDays: 30688.5, mass: '8.68×10²⁵ kg', facts: 'Axial tilt 97.8° — it rolls around the Sun.',
  },
  {
    id: 'neptune', name: 'Neptune', kind: 'planet', parent: 'sun', radius: 24764, flattening: 0.01708, color: '#4a6fe3',
    texture: '2k_neptune.jpg', hindu: 'Varun', hinduDeva: 'वरुण', hinduNote: 'modern Hindi name', horizons: '899', model: 'planet', astroBody: 'Neptune',
    orbitPeriodDays: 60182, mass: '1.02×10²⁶ kg', facts: 'Strongest winds in the Solar System (~2,100 km/h).',
  },

  // ---- Dwarf planets ----
  {
    id: 'pluto', name: 'Pluto', kind: 'dwarf', parent: 'sun', radius: 1188.3, color: '#cbb193',
    hindu: 'Yama', hinduDeva: 'यम', hinduNote: 'modern Hindi name', horizons: '999', model: 'planet', astroBody: 'Pluto',
    orbitPeriodDays: 90560, mass: '1.30×10²² kg', facts: 'Tidally locked with Charon; 3:2 resonance with Neptune.',
  },
  {
    id: 'ceres', name: 'Ceres', kind: 'dwarf', parent: 'sun', radius: 482.1, shape: [1, 0.925, 1], color: '#9c9a96',
    texture: '2k_ceres_fictional.jpg', horizons: '1;', model: 'kepler', rotationHours: 9.07417, orbitPeriodDays: 1680,
    elements: { frame: 'ecliptic', epochJd: 2461200.5, a: 2.765552595034094, e: 0.07969229514816586, i: 10.58802780183462, node: 80.24862682043221, w: 73.29421453021587, M: 274.4193463761342, P: 360 / 0.21430445064843, au: true },
    facts: 'Largest object in the asteroid belt.',
  },
  {
    id: 'haumea', name: 'Haumea', kind: 'dwarf', parent: 'sun', radius: 1161, shape: [1, 0.442, 0.734], color: '#d9d4cc',
    texture: '2k_haumea_fictional.jpg', horizons: '136108;', model: 'kepler', rotationHours: 3.9154, orbitPeriodDays: 103200,
    elements: { frame: 'ecliptic', epochJd: 2461200.5, a: 43.06029023650952, e: 0.1944430148898797, i: 28.20847393040364, node: 121.7860561329425, w: 240.6905472508661, M: 223.2104118812299, P: 360 / 0.003488097731816818, au: true },
    facts: 'Elongated ellipsoid spinning every 3.9 h; has a ring.',
  },
  {
    id: 'makemake', name: 'Makemake', kind: 'dwarf', parent: 'sun', radius: 715, color: '#c9a184',
    texture: '2k_makemake_fictional.jpg', horizons: '136472;', model: 'kepler', rotationHours: 22.8266, orbitPeriodDays: 111800,
    elements: { frame: 'ecliptic', epochJd: 2461200.5, a: 45.57093317300052, e: 0.1588889953992523, i: 29.02785603743067, node: 79.2948338209406, w: 297.0922733397207, M: 169.9379962048232, P: 360 / 0.003203850120050116, au: true },
  },
  {
    id: 'eris', name: 'Eris', kind: 'dwarf', parent: 'sun', radius: 1163, color: '#e5e5e5',
    texture: '2k_eris_fictional.jpg', horizons: '136199;', model: 'kepler', rotationHours: 378.9, orbitPeriodDays: 204500,
    elements: { frame: 'ecliptic', epochJd: 2461200.5, a: 67.93394687853566, e: 0.4382385347971672, i: 43.9258279471791, node: 36.00477044417249, w: 150.7949235840312, M: 211.774434275007, P: 360 / 0.001760247770619088, au: true },
    facts: 'Most massive known dwarf planet.',
  },

  // ---- Moons ----
  {
    id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', radius: 1737.4, color: '#c8c6c2', texture: '2k_moon.jpg',
    hindu: 'Chandra (Soma)', hinduDeva: 'चन्द्र', horizons: '301', model: 'moon', astroBody: 'Moon', orbitPeriodDays: 27.321661,
    facts: 'Synchronous rotation; receding ~3.8 cm/year.',
  },
  {
    id: 'phobos', name: 'Phobos', kind: 'moon', parent: 'mars', radius: 13.0, shape: [1, 0.7, 0.877], color: '#8a7f72', horizons: '401', model: 'kepler',
    orbitPeriodDays: 0.31891,
    elements: { frame: 'laplace', epochJd: J2000, a: 9375, e: 0.015, w: 216.3, M: 189.7, i: 1.1, node: 169.2, P: 0.3187, Papsis: 1.1, Pnode: 2.3, ...L(317.7, 52.9) },
  },
  {
    id: 'deimos', name: 'Deimos', kind: 'moon', parent: 'mars', radius: 7.8, shape: [1, 0.654, 0.769], color: '#9a8f82', horizons: '402', model: 'kepler',
    orbitPeriodDays: 1.26244,
    elements: { frame: 'laplace', epochJd: J2000, a: 23457, e: 0.0, w: 0, M: 205.0, i: 1.8, node: 54.3, P: 1.2625, Papsis: 0, Pnode: 56.2, ...L(316.6, 53.5) },
  },
  { id: 'io', name: 'Io', kind: 'moon', parent: 'jupiter', radius: 1821.6, color: '#e6cf5c', horizons: '501', model: 'jupiter-moon', jupIndex: 'io', orbitPeriodDays: 1.769138, facts: 'Most volcanically active body known.',
    elements: { frame: 'laplace', epochJd: J2000, a: 421800, e: 0.004, w: 49.1, M: 330.9, i: 0.0, node: 0.0, P: 1.762732, Papsis: 1.333, Pnode: 0, ...L(268.1, 64.5) } },
  { id: 'europa', name: 'Europa', kind: 'moon', parent: 'jupiter', radius: 1560.8, color: '#d8c9a8', horizons: '502', model: 'jupiter-moon', jupIndex: 'europa', orbitPeriodDays: 3.551181, facts: 'Subsurface salt-water ocean beneath an icy crust.',
    elements: { frame: 'laplace', epochJd: J2000, a: 671100, e: 0.009, w: 45.0, M: 345.4, i: 0.5, node: 184.0, P: 3.525463, Papsis: 1.394, Pnode: 30.202, ...L(268.1, 64.5) } },
  { id: 'ganymede', name: 'Ganymede', kind: 'moon', parent: 'jupiter', radius: 2634.1, color: '#9b8f80', horizons: '503', model: 'jupiter-moon', jupIndex: 'ganymede', orbitPeriodDays: 7.154553, facts: 'Largest moon in the Solar System; has its own magnetic field.',
    elements: { frame: 'laplace', epochJd: J2000, a: 1070400, e: 0.001, w: 198.3, M: 324.8, i: 0.2, node: 58.5, P: 7.155588, Papsis: 68.301, Pnode: 137.812, ...L(268.2, 64.6) } },
  { id: 'callisto', name: 'Callisto', kind: 'moon', parent: 'jupiter', radius: 2410.3, color: '#6b5f55', horizons: '504', model: 'jupiter-moon', jupIndex: 'callisto', orbitPeriodDays: 16.689018, facts: 'Most heavily cratered surface known.',
    elements: { frame: 'laplace', epochJd: J2000, a: 1882700, e: 0.007, w: 43.8, M: 87.4, i: 0.3, node: 309.1, P: 16.690440, Papsis: 277.921, Pnode: 577.264, ...L(268.7, 64.8) } },
  { id: 'amalthea', name: 'Amalthea', kind: 'moon', parent: 'jupiter', radius: 125, shape: [1, 0.512, 0.584], color: '#a0522d', horizons: '505', model: 'kepler', minor: true, orbitPeriodDays: 0.498179,
    elements: { frame: 'laplace', epochJd: J2000, a: 181400, e: 0.003, w: 180.1, M: 310.6, i: 0.4, node: 282.9, P: 0.499918, Papsis: 0.196, Pnode: 0.393, ...L(268.1, 64.5) } },

  { id: 'mimas', name: 'Mimas', kind: 'moon', parent: 'saturn', radius: 207.8, shape: [1, 0.914, 0.946], color: '#bfbfbf', horizons: '601', model: 'kepler', orbitPeriodDays: 0.942422,
    elements: { frame: 'laplace', epochJd: J2000, a: 186000, e: 0.020, w: 160.4, M: 275.3, i: 1.6, node: 66.2, P: 0.942422, Papsis: 0.493, Pnode: 0.986, ...L(40.6, 83.5) } },
  { id: 'enceladus', name: 'Enceladus', kind: 'moon', parent: 'saturn', radius: 256.6, shape: [1, 0.968, 0.98], color: '#f4f6f8', horizons: '602', model: 'kepler', orbitPeriodDays: 1.370218, facts: 'Water-ice geysers erupt from its south pole.',
    elements: { frame: 'laplace', epochJd: J2000, a: 238400, e: 0.005, w: 119.5, M: 57.0, i: 0.0, node: 0.0, P: 1.370218, Papsis: 2.916, Pnode: 0, ...L(40.6, 83.5) } },
  { id: 'tethys', name: 'Tethys', kind: 'moon', parent: 'saturn', radius: 538.4, color: '#dcdcdc', horizons: '603', model: 'kepler', orbitPeriodDays: 1.887802,
    elements: { frame: 'laplace', epochJd: J2000, a: 295000, e: 0.001, w: 335.3, M: 0.0, i: 1.1, node: 273.0, P: 1.887802, Papsis: 0.005, Pnode: 4.982, ...L(40.6, 83.5) } },
  { id: 'dione', name: 'Dione', kind: 'moon', parent: 'saturn', radius: 563.4, color: '#cfcfcf', horizons: '604', model: 'kepler', orbitPeriodDays: 2.736916,
    elements: { frame: 'laplace', epochJd: J2000, a: 377700, e: 0.002, w: 116.0, M: 212.0, i: 0.0, node: 0.0, P: 2.736916, Papsis: 11.698, Pnode: 0, ...L(40.6, 83.5) } },
  { id: 'rhea', name: 'Rhea', kind: 'moon', parent: 'saturn', radius: 765.0, color: '#c8c2bb', horizons: '605', model: 'kepler', orbitPeriodDays: 4.517503,
    elements: { frame: 'laplace', epochJd: J2000, a: 527200, e: 0.001, w: 44.3, M: 31.5, i: 0.3, node: 133.7, P: 4.517503, Papsis: 33.939, Pnode: 35.775, ...L(40.6, 83.5) } },
  { id: 'titan', name: 'Titan', kind: 'moon', parent: 'saturn', radius: 2574.7, color: '#d4a04a', horizons: '606', model: 'kepler', orbitPeriodDays: 15.945448, facts: 'Thick nitrogen atmosphere; methane lakes and seas.',
    elements: { frame: 'laplace', epochJd: J2000, a: 1221900, e: 0.029, w: 78.3, M: 11.7, i: 0.3, node: 78.6, P: 15.945448, Papsis: 346.680, Pnode: 687.370, ...L(36.4, 84.0) } },
  { id: 'hyperion', name: 'Hyperion', kind: 'moon', parent: 'saturn', radius: 180, shape: [1, 0.572, 0.739], color: '#b49a7a', horizons: '607', model: 'kepler', minor: true, orbitPeriodDays: 21.276658, rotationHours: 13 * 24,
    elements: { frame: 'laplace', epochJd: J2000, a: 1481500, e: 0.105, w: 214.0, M: 122.9, i: 0.6, node: 87.1, P: 21.276658, Papsis: 20.843, Pnode: 257.625, ...L(40.2, 83.6) } },
  { id: 'iapetus', name: 'Iapetus', kind: 'moon', parent: 'saturn', radius: 745.7, shape: [1, 0.958, 1], color: '#a59a8c', horizons: '608', model: 'kepler', orbitPeriodDays: 79.331002, facts: 'Two-tone surface: one hemisphere dark as coal, the other bright as snow.',
    elements: { frame: 'laplace', epochJd: J2000, a: 3561700, e: 0.028, w: 254.5, M: 74.8, i: 7.6, node: 86.5, P: 79.331002, Papsis: 1662.900, Pnode: 3130.302, ...L(288.7, 78.9) } },
  { id: 'phoebe', name: 'Phoebe', kind: 'moon', parent: 'saturn', radius: 109.4, shape: [1, 0.93, 0.96], color: '#4a4440', horizons: '609', model: 'kepler', minor: true, orbitPeriodDays: 550.303910, rotationHours: 9.27,
    elements: { frame: 'laplace', epochJd: J2000, a: 12929400, e: 0.164, w: 240.3, M: 308.0, i: 175.2, node: 192.7, P: 550.303910, Papsis: 468.321, Pnode: 741.483, ...L(276.0, 67.5) } },

  { id: 'miranda', name: 'Miranda', kind: 'moon', parent: 'uranus', radius: 240.4, shape: [1, 0.965, 0.977], color: '#a9a9a9', horizons: '705', model: 'kepler', orbitPeriodDays: 1.413479,
    elements: { frame: 'equatorial', epochJd: J2000, a: 129846, e: 0.001, w: 154.8, M: 73.0, i: 4.4, node: 100.9, P: 1.413479, Papsis: 8.939, Pnode: 17.787 } },
  { id: 'ariel', name: 'Ariel', kind: 'moon', parent: 'uranus', radius: 581.1, color: '#bdb6ae', horizons: '701', model: 'kepler', orbitPeriodDays: 2.520379,
    elements: { frame: 'equatorial', epochJd: J2000, a: 190929, e: 0.001, w: 9.6, M: 193.5, i: 0.0, node: 0.0, P: 2.520379, Papsis: 28.901, Pnode: 0 } },
  { id: 'umbriel', name: 'Umbriel', kind: 'moon', parent: 'uranus', radius: 584.7, color: '#6e6a66', horizons: '702', model: 'kepler', orbitPeriodDays: 4.144177,
    elements: { frame: 'equatorial', epochJd: J2000, a: 265986, e: 0.004, w: 183.4, M: 253.0, i: 0.1, node: 174.8, P: 4.144177, Papsis: 64.126, Pnode: 129.945 } },
  { id: 'titania', name: 'Titania', kind: 'moon', parent: 'uranus', radius: 788.9, color: '#b0a69b', horizons: '703', model: 'kepler', orbitPeriodDays: 8.705869,
    elements: { frame: 'equatorial', epochJd: J2000, a: 436298, e: 0.002, w: 184.0, M: 68.1, i: 0.1, node: 29.5, P: 8.705869, Papsis: 579.928, Pnode: 1644.649 } },
  { id: 'oberon', name: 'Oberon', kind: 'moon', parent: 'uranus', radius: 761.4, color: '#9e8f84', horizons: '704', model: 'kepler', orbitPeriodDays: 13.463237,
    elements: { frame: 'equatorial', epochJd: J2000, a: 583511, e: 0.002, w: 132.2, M: 143.6, i: 0.1, node: 76.8, P: 13.463237, Papsis: 158.604, Pnode: 192.798 } },

  { id: 'triton', name: 'Triton', kind: 'moon', parent: 'neptune', radius: 1353.4, color: '#d8c6c0', horizons: '801', model: 'kepler', orbitPeriodDays: 5.876854, facts: 'Retrograde orbit — likely a captured Kuiper-belt object.',
    elements: { frame: 'equatorial', epochJd: J2000, a: 354800, e: 0.0, w: 0.0, M: 63.0, i: 157.3, node: 177.7, P: 5.8792, Papsis: 675.2, Pnode: 299.4 } },
  { id: 'proteus', name: 'Proteus', kind: 'moon', parent: 'neptune', radius: 210, shape: [1, 0.9, 0.95], color: '#5d5a58', horizons: '808', model: 'kepler', minor: true, orbitPeriodDays: 1.122315,
    elements: { frame: 'equatorial', epochJd: J2000, a: 117700, e: 0.001, w: 357.2, M: 297.4, i: 0.6, node: 355.5, P: 1.1229, Papsis: 6.5, Pnode: 13.1 } },
  { id: 'nereid', name: 'Nereid', kind: 'moon', parent: 'neptune', radius: 170, color: '#8c8c8c', horizons: '802', model: 'kepler', minor: true, orbitPeriodDays: 360.133039, rotationHours: 11.59,
    elements: { frame: 'ecliptic', epochJd: 2458849.5, a: 5513900, e: 0.751, w: 296.8, M: 318.5, i: 5.1, node: 319.5, P: 360.133039, Papsis: 7990.433, Pnode: 9426.334 } },

  { id: 'charon', name: 'Charon', kind: 'moon', parent: 'pluto', radius: 606, color: '#8f8a85', horizons: '901', model: 'kepler', orbitPeriodDays: 6.387222,
    elements: { frame: 'equatorial', epochJd: J2000, a: 19600, e: 0.0, w: 0.0, M: 304.1, i: 0.0, node: 0.0, P: 6.387222 } },
];

export const BODY_MAP: Record<string, BodyDef> = Object.fromEntries(BODIES.map((b) => [b.id, b]));

export const KM_PER_AU = 149597870.7;
export const J2000_JD = J2000;
