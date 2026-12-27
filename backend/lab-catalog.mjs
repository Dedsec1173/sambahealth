/**
 * Laboratory network rules: the exam catalog, a laboratory's public profile,
 * sample-collection slots and the booking life cycle.
 *
 * A patient leaves the clinic with "NFS, glycémie, goutte épaisse" written on
 * a slip. This module turns that free text into catalog exams, so the patient
 * app can list the laboratories that actually do those exams, nearest first.
 *
 * Pure functions only — persistence and HTTP live in `care-network.mjs`.
 */

/** Cameroon has no daylight saving: Africa/Douala is always UTC+01:00. */
export const LAB_UTC_OFFSET = "+01:00";
const LAB_OFFSET_MINUTES = 60;

/**
 * The exams Samba Health can route. `aliases` are matched on accent-folded,
 * lower-case text at word boundaries, so "NFS", "numération" and "CBC" all
 * resolve to the same exam.
 */
export const LAB_EXAMS = [
  {
    code: "nfs",
    name: "Full blood count (CBC)",
    nameFr: "Numération formule sanguine (NFS)",
    sample: "blood",
    fasting: false,
    aliases: ["nfs", "numeration", "hemogramme", "cbc", "fbc", "full blood count", "complete blood count", "blood count", "formule sanguine"],
  },
  {
    code: "glycemie",
    name: "Fasting blood glucose",
    nameFr: "Glycémie à jeun",
    sample: "blood",
    fasting: true,
    aliases: ["glycemie", "glucose", "blood sugar", "sucre", "sugar test", "glycaemia"],
  },
  {
    code: "hba1c",
    name: "HbA1c (3-month sugar average)",
    nameFr: "Hémoglobine glyquée (HbA1c)",
    sample: "blood",
    fasting: false,
    aliases: ["hba1c", "a1c", "hemoglobine glyquee", "glycated"],
  },
  {
    code: "malaria",
    name: "Malaria test (thick smear or rapid test)",
    nameFr: "Paludisme (goutte épaisse ou TDR)",
    sample: "blood",
    fasting: false,
    aliases: ["malaria", "paludisme", "palu", "goutte epaisse", "tdr", "rdt", "plasmodium"],
  },
  {
    code: "widal",
    name: "Typhoid serology (Widal)",
    nameFr: "Sérodiagnostic de Widal (typhoïde)",
    sample: "blood",
    fasting: false,
    aliases: ["widal", "typhoid", "typhoide", "fievre typhoide"],
  },
  {
    code: "creatinine",
    name: "Creatinine (kidney function)",
    nameFr: "Créatininémie (fonction rénale)",
    sample: "blood",
    fasting: false,
    aliases: ["creatinine", "creatininemie", "kidney function", "fonction renale", "renal panel", "bilan renal", "uree", "urea"],
  },
  {
    code: "ionogram",
    name: "Electrolytes (sodium, potassium)",
    nameFr: "Ionogramme sanguin",
    sample: "blood",
    fasting: false,
    aliases: ["ionogramme", "electrolytes", "sodium", "potassium", "kaliemie", "natremie", "renal panel", "bilan renal"],
  },
  {
    code: "lipids",
    name: "Lipid profile (cholesterol)",
    nameFr: "Bilan lipidique (cholestérol)",
    sample: "blood",
    fasting: true,
    aliases: ["lipid", "lipids", "lipidique", "cholesterol", "triglycerides", "hdl", "ldl"],
  },
  {
    code: "liver",
    name: "Liver function (ALT/AST)",
    nameFr: "Bilan hépatique (transaminases)",
    sample: "blood",
    fasting: false,
    aliases: ["liver", "hepatique", "transaminases", "asat", "alat", "alt", "ast", "sgot", "sgpt"],
  },
  {
    code: "crp",
    name: "C-reactive protein (CRP)",
    nameFr: "Protéine C réactive (CRP)",
    sample: "blood",
    fasting: false,
    aliases: ["crp", "proteine c reactive", "c-reactive", "c reactive"],
  },
  {
    code: "hiv",
    name: "HIV test",
    nameFr: "Sérologie VIH",
    sample: "blood",
    fasting: false,
    aliases: ["hiv", "vih", "sida", "aids", "serologie vih"],
  },
  {
    code: "hepb",
    name: "Hepatitis B (HBsAg)",
    nameFr: "Hépatite B (Ag HBs)",
    sample: "blood",
    fasting: false,
    aliases: ["hbs", "hbsag", "ag hbs", "hepatite b", "hepatitis b"],
  },
  {
    code: "blood_group",
    name: "Blood group (ABO / Rhesus)",
    nameFr: "Groupe sanguin (ABO / Rhésus)",
    sample: "blood",
    fasting: false,
    aliases: ["groupe sanguin", "blood group", "blood type", "rhesus", "abo"],
  },
  {
    code: "tsh",
    name: "Thyroid (TSH)",
    nameFr: "Thyroïde (TSH)",
    sample: "blood",
    fasting: false,
    aliases: ["tsh", "thyroid", "thyroide"],
  },
  {
    code: "psa",
    name: "Prostate (PSA)",
    nameFr: "Prostate (PSA)",
    sample: "blood",
    fasting: false,
    aliases: ["psa", "prostate"],
  },
  {
    code: "pregnancy",
    name: "Pregnancy test (beta-hCG)",
    nameFr: "Test de grossesse (bêta-hCG)",
    sample: "blood",
    fasting: false,
    aliases: ["pregnancy", "grossesse", "hcg", "beta hcg", "beta-hcg"],
  },
  {
    code: "urine",
    name: "Urine culture and analysis (ECBU)",
    nameFr: "Examen cytobactériologique des urines (ECBU)",
    sample: "urine",
    fasting: false,
    aliases: ["ecbu", "urine", "urines", "urinalysis", "urinaire", "uti"],
  },
  {
    code: "stool",
    name: "Stool parasites",
    nameFr: "Examen parasitologique des selles (KAOP)",
    sample: "stool",
    fasting: false,
    aliases: ["selles", "stool", "kaop", "parasitologique", "parasites"],
  },
  {
    code: "covid_pcr",
    name: "COVID-19 PCR",
    nameFr: "PCR COVID-19",
    sample: "swab",
    fasting: false,
    aliases: ["pcr", "covid", "sars-cov-2", "sars cov 2"],
  },
  {
    code: "ultrasound",
    name: "Ultrasound scan",
    nameFr: "Échographie",
    sample: "imaging",
    fasting: false,
    aliases: ["ultrasound", "echographie", "echo", "scan", "sonography"],
  },
  {
    code: "xray_chest",
    name: "Chest X-ray",
    nameFr: "Radiographie thoracique",
    sample: "imaging",
    fasting: false,
    aliases: ["x-ray", "xray", "radiographie", "radio thoracique", "chest x"],
  },
  {
    code: "ecg",
    name: "Electrocardiogram (ECG)",
    nameFr: "Électrocardiogramme (ECG)",
    sample: "none",
    fasting: false,
    aliases: ["ecg", "ekg", "electrocardiogramme", "electrocardiogram"],
  },
  {
    code: "ferritin",
    name: "Ferritin (iron stores)",
    nameFr: "Ferritine (réserves de fer)",
    sample: "blood",
    fasting: false,
    aliases: ["ferritin", "ferritine", "iron", "fer", "fer serique", "serum iron"],
  },
  {
    code: "vitd",
    name: "Vitamin D (25-OH)",
    nameFr: "Vitamine D (25-OH)",
    sample: "blood",
    fasting: false,
    aliases: ["vitamin d", "vitamine d", "25-oh", "cholecalciferol", "vit d"],
  },
  {
    code: "uric_acid",
    name: "Uric acid (gout screen)",
    nameFr: "Acide urique (dépistage goutte)",
    sample: "blood",
    fasting: true,
    aliases: ["uric acid", "acide urique", "urate", "gout", "goutte"],
  },
  {
    code: "calcium",
    name: "Calcium (total)",
    nameFr: "Calcémie (calcium total)",
    sample: "blood",
    fasting: false,
    aliases: ["calcium", "calcemie", "ca2+", "calcique"],
  },
  {
    code: "magnesium",
    name: "Magnesium",
    nameFr: "Magnésémie",
    sample: "blood",
    fasting: false,
    aliases: ["magnesium", "magnesemie", "mg2+"],
  },
  {
    code: "hepc",
    name: "Hepatitis C (anti-HCV)",
    nameFr: "Hépatite C (anti-VHC)",
    sample: "blood",
    fasting: false,
    aliases: ["hepatite c", "hepatitis c", "hcv", "vhc", "anti-hcv"],
  },
  {
    code: "syphilis",
    name: "Syphilis test (VDRL / TPHA)",
    nameFr: "Sérologie syphilis (VDRL / TPHA)",
    sample: "blood",
    fasting: false,
    aliases: ["syphilis", "vdrl", "tpha", "treponema"],
  },
  {
    code: "blood_culture",
    name: "Blood culture (sepsis)",
    nameFr: "Hémoculture (septicémie)",
    sample: "blood",
    fasting: false,
    aliases: ["hemoculture", "blood culture", "sepsis", "bacteremia", "septicemie"],
  },
  {
    code: "coagulation",
    name: "Coagulation panel (PT / INR)",
    nameFr: "Bilan de coagulation (TP / INR)",
    sample: "blood",
    fasting: false,
    aliases: ["coagulation", "tp", "inr", "pt", "prothrombin", "prothrombine", "tca", "aptt"],
  },
  {
    code: "amylase",
    name: "Amylase / Lipase (pancreas)",
    nameFr: "Amylase / Lipase (pancréas)",
    sample: "blood",
    fasting: false,
    aliases: ["amylase", "lipase", "pancreas", "pancreatite", "pancreatitis"],
  },
  {
    code: "esr",
    name: "Erythrocyte sedimentation rate (ESR)",
    nameFr: "Vitesse de sédimentation (VS)",
    sample: "blood",
    fasting: false,
    aliases: ["esr", "vs", "vitesse de sedimentation", "sed rate", "sedimentation"],
  },
  {
    code: "hba",
    name: "Haemoglobin electrophoresis",
    nameFr: "Électrophorèse de l'hémoglobine",
    sample: "blood",
    fasting: false,
    aliases: ["electrophorese", "hemoglobin electrophoresis", "sickle cell", "drepanocytose", "hbs", "hba"],
  },
  {
    code: "prolactin",
    name: "Prolactin",
    nameFr: "Prolactine",
    sample: "blood",
    fasting: false,
    aliases: ["prolactin", "prolactine", "prl"],
  },
  {
    code: "ft4",
    name: "Free T4 (thyroxine)",
    nameFr: "T4 libre (thyroxine)",
    sample: "blood",
    fasting: false,
    aliases: ["t4", "ft4", "thyroxine", "t4 libre", "free t4"],
  },
  {
    code: "dengue",
    name: "Dengue test (NS1 / IgM)",
    nameFr: "Test dengue (NS1 / IgM)",
    sample: "blood",
    fasting: false,
    aliases: ["dengue", "ns1", "dengue fever"],
  },
  {
    code: "spermogram",
    name: "Spermogram (semen analysis)",
    nameFr: "Spermogramme",
    sample: "semen",
    fasting: false,
    aliases: ["spermogram", "spermogramme", "semen analysis", "sperm count", "fertilite"],
  },
  {
    code: "pap_smear",
    name: "Pap smear (cervical screening)",
    nameFr: "Frottis cervico-vaginal (dépistage col)",
    sample: "swab",
    fasting: false,
    aliases: ["pap smear", "frottis", "cervical", "frottis cervical", "papanicolaou"],
  },
];

const EXAMS_BY_CODE = new Map(LAB_EXAMS.map((exam) => [exam.code, exam]));

export function foldText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ALIAS_PATTERNS = LAB_EXAMS.map((exam) => ({
  code: exam.code,
  patterns: [exam.code.replace(/_/g, " "), ...exam.aliases].map(
    (alias) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(foldText(alias))}([^a-z0-9]|$)`),
  ),
}));

export function examByCode(code) {
  return EXAMS_BY_CODE.get(String(code || "").trim().toLowerCase()) || null;
}

/** Public, language-aware view of one exam. */
export function publicExam(exam) {
  if (!exam) return null;
  return {
    code: exam.code,
    name: exam.name,
    nameFr: exam.nameFr,
    sample: exam.sample,
    fasting: exam.fasting,
  };
}

/**
 * Every catalog exam named in a free-text order ("NFS + glycémie à jeun").
 * Returns codes in catalog order, without duplicates.
 */
export function matchExams(text) {
  const folded = foldText(text);
  if (!folded) return [];
  return ALIAS_PATTERNS.filter((entry) => entry.patterns.some((re) => re.test(folded))).map(
    (entry) => entry.code,
  );
}

/** Type-ahead search over names and aliases (substring, accent-insensitive). */
export function searchExams(query) {
  const folded = foldText(query);
  if (!folded) return LAB_EXAMS.map(publicExam);
  return LAB_EXAMS.filter((exam) =>
    [exam.code, exam.name, exam.nameFr, ...exam.aliases].some((item) =>
      foldText(item).includes(folded),
    ),
  ).map(publicExam);
}

/**
 * Normalise the exam codes a caller sends (codes or free text).
 * @returns {string[]}
 */
export function resolveExamCodes(input) {
  const values = Array.isArray(input) ? input : String(input ?? "").split(/[,;\n]/);
  const codes = new Set();
  for (const value of values) {
    const direct = examByCode(value);
    if (direct) {
      codes.add(direct.code);
      continue;
    }
    for (const code of matchExams(value)) codes.add(code);
  }
  return LAB_EXAMS.map((exam) => exam.code).filter((code) => codes.has(code));
}

// ---------------------------------------------------------------------------
// Laboratory profile (what the lab publishes)
// ---------------------------------------------------------------------------

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
// New laboratories are open every day until the owner changes the opening days:
// a display default must not silently hide Sunday slots from patients.
export const DEFAULT_LAB_HOURS = { open: "07:30", close: "16:30", days: [0, 1, 2, 3, 4, 5, 6] };
export const LAB_SLOT_MINUTES = 30;
export const DEFAULT_SLOT_CAPACITY = 4;

function clockMinutes(value) {
  const match = HHMM.exec(String(value || ""));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function cleanText(value, max) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, max);
}

/**
 * Validate a laboratory's profile update. Unknown exam codes are rejected so a
 * typo never publishes an exam no patient can search for.
 * @returns {{ok:true, profile:object} | {ok:false, error:string}}
 */
export function normalizeLabProfile(body, current = {}) {
  const raw = body && typeof body === "object" ? body : {};
  const base = current && typeof current === "object" ? current : {};
  const pick = (key) => (key in raw ? raw[key] : base[key]);

  const lat = Number(pick("lat"));
  const lng = Number(pick("lng"));
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  if ((("lat" in raw) || ("lng" in raw)) && !hasPoint) {
    return { ok: false, error: "Pin the laboratory on the map (latitude and longitude)." };
  }
  if (hasPoint && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
    return { ok: false, error: "Those coordinates are outside the map." };
  }

  const hoursRaw = pick("hours") && typeof pick("hours") === "object" ? pick("hours") : DEFAULT_LAB_HOURS;
  const open = HHMM.test(String(hoursRaw.open || "")) ? String(hoursRaw.open) : DEFAULT_LAB_HOURS.open;
  const close = HHMM.test(String(hoursRaw.close || "")) ? String(hoursRaw.close) : DEFAULT_LAB_HOURS.close;
  if (clockMinutes(close) <= clockMinutes(open)) {
    return { ok: false, error: "Closing time must be after opening time." };
  }
  const days = [...new Set((Array.isArray(hoursRaw.days) ? hoursRaw.days : DEFAULT_LAB_HOURS.days)
    .map(Number)
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
  if (!days.length) return { ok: false, error: "Choose at least one opening day." };

  const examsRaw = Array.isArray(pick("exams")) ? pick("exams") : [];
  const exams = [];
  const seen = new Set();
  for (const item of examsRaw) {
    const code = String(item?.code || "").trim().toLowerCase();
    const exam = examByCode(code);
    if (!exam) return { ok: false, error: `Unknown exam code: ${code || "(empty)"}.` };
    if (seen.has(code)) continue;
    seen.add(code);
    // A price must be typed in: a blank, negative, decimal or non-numeric
    // value is refused rather than saved as 0 or turned positive.
    const rawPrice = typeof item?.price === "string" ? item.price.trim() : item?.price;
    const price = rawPrice === "" || rawPrice == null ? NaN : Number(rawPrice);
    if (!Number.isInteger(price) || price <= 0 || price > 5_000_000) {
      return {
        ok: false,
        error: `Enter a price in FCFA (a whole number above 0) for ${exam.name}.`,
        field: `price:${code}`,
      };
    }
    const turnaround = Math.round(Number(item?.turnaroundHours ?? 24));
    exams.push({
      code,
      price,
      turnaroundHours: Number.isFinite(turnaround) ? Math.min(Math.max(turnaround, 1), 720) : 24,
    });
  }

  const capacity = Math.round(Number(pick("slotCapacity") ?? DEFAULT_SLOT_CAPACITY));
  const published = pick("published") === true;
  if (published && !hasPoint) {
    return { ok: false, error: "Pin the laboratory on the map before publishing it." };
  }
  if (published && !exams.length) {
    return { ok: false, error: "List at least one exam before publishing the laboratory." };
  }

  return {
    ok: true,
    profile: {
      lat: hasPoint ? lat : null,
      lng: hasPoint ? lng : null,
      address: cleanText(pick("address"), 160),
      city: cleanText(pick("city"), 60),
      phone: cleanText(pick("phone"), 30),
      hours: { open, close, days },
      exams,
      homeCollection: pick("homeCollection") === true,
      slotCapacity: Number.isFinite(capacity) ? Math.min(Math.max(capacity, 1), 50) : DEFAULT_SLOT_CAPACITY,
      published,
      updatedAt: new Date().toISOString(),
    },
  };
}

/** Human label for opening hours, e.g. "Mon–Sat 07:30–16:30". */
export function hoursLabel(hours, language = "en") {
  const h = hours && typeof hours === "object" ? hours : DEFAULT_LAB_HOURS;
  const names =
    language === "fr"
      ? ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"]
      : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days = Array.isArray(h.days) ? [...h.days].sort() : [];
  let dayText = days.map((d) => names[d]).join(", ");
  const contiguous = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (contiguous) dayText = `${names[days[0]]}–${names[days[days.length - 1]]}`;
  if (days.length === 7) dayText = language === "fr" ? "Tous les jours" : "Daily";
  return `${dayText} ${h.open}–${h.close}`;
}

/**
 * Translate a free-text opening-hours line written in English (pharmacy
 * profiles and reference facilities store text such as "Daily 08:00-20:00",
 * "Mon-Sat 07:00-18:00" or "Open 24 hours"). Other text is returned unchanged.
 */
export function localizeHoursText(text, language = "en") {
  const raw = cleanText(text, 120);
  if (!raw || language !== "fr") return raw;
  const normal = raw.replace(/[\u2013\u2014]/g, "-");
  if (/open\s*24|24\s*h(?:ours)?|24\s*\/\s*7/i.test(normal)) return "Ouvert 24 h sur 24";
  const dayFr = { sun: "Dim", mon: "Lun", tue: "Mar", wed: "Mer", thu: "Jeu", fri: "Ven", sat: "Sam" };
  let out = normal.replace(/\b(?:daily|every\s*day)\b/gi, "Tous les jours");
  out = out.replace(
    /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s*-\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]*/gi,
    (match, start, end) => {
      const a = dayFr[String(start).toLowerCase()];
      const b = dayFr[String(end).toLowerCase()];
      return a && b ? `${a}–${b}` : match;
    },
  );
  out = out.replace(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*/gi, (match) => {
    const id = match.slice(0, 3).toLowerCase();
    return dayFr[id] || match;
  });
  return out.replace(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/g, "$1–$2");
}

// ---------------------------------------------------------------------------
// Sample-collection slots (Douala wall clock)
// ---------------------------------------------------------------------------

/** Day of week (0=Sun) of a YYYY-MM-DD date. */
function weekday(dayYmd) {
  return new Date(`${dayYmd}T12:00:00Z`).getUTCDay();
}

function slotIso(dayYmd, minutes) {
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return new Date(`${dayYmd}T${hh}:${mm}:00${LAB_UTC_OFFSET}`).toISOString();
}

/** Wall-clock (Douala) day and minute of an instant. */
export function labWallClock(at) {
  const shifted = new Date(new Date(at).getTime() + LAB_OFFSET_MINUTES * 60_000);
  return {
    day: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/**
 * Open collection slots on one day. A slot is full once `slotCapacity` active
 * bookings hold it; past slots (and the next 30 minutes) are never offered.
 * @returns {string[]} ISO instants
 */
export function labSlotsFor(profile, dayYmd, takenWhens = [], now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayYmd || ""))) return [];
  const hours = profile?.hours || DEFAULT_LAB_HOURS;
  if (!hours.days?.includes(weekday(dayYmd))) return [];
  const open = clockMinutes(hours.open);
  const close = clockMinutes(hours.close);
  if (open == null || close == null) return [];
  const capacity = Number(profile?.slotCapacity) || DEFAULT_SLOT_CAPACITY;
  const counts = new Map();
  for (const when of takenWhens) {
    const key = new Date(when).toISOString();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const slots = [];
  for (let minute = open; minute + LAB_SLOT_MINUTES <= close; minute += LAB_SLOT_MINUTES) {
    const iso = slotIso(dayYmd, minute);
    if (Date.parse(iso) < now + 30 * 60_000) continue;
    if ((counts.get(iso) || 0) >= capacity) continue;
    slots.push(iso);
  }
  return slots;
}

/** True when `when` is exactly one of the lab's slot starts inside its hours. */
export function isLabSlot(profile, when) {
  const at = Date.parse(String(when || ""));
  if (!Number.isFinite(at)) return false;
  const { day, minutes } = labWallClock(at);
  const hours = profile?.hours || DEFAULT_LAB_HOURS;
  if (!hours.days?.includes(weekday(day))) return false;
  const open = clockMinutes(hours.open);
  const close = clockMinutes(hours.close);
  return (
    minutes >= open &&
    minutes + LAB_SLOT_MINUTES <= close &&
    (minutes - open) % LAB_SLOT_MINUTES === 0
  );
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

export const LAB_BOOKING_STATUSES = [
  "requested",
  "confirmed",
  "sample_received",
  "completed",
  "declined",
  "cancelled",
];
export const ACTIVE_LAB_BOOKING = ["requested", "confirmed", "sample_received"];

/** What a laboratory may do to a booking, and from which states. */
export const LAB_ACTIONS = {
  confirm: { from: ["requested"], to: "confirmed" },
  decline: { from: ["requested", "confirmed"], to: "declined" },
  sample: { from: ["requested", "confirmed"], to: "sample_received" },
  result: { from: ["confirmed", "sample_received"], to: "completed" },
};

/** @returns {{ok:true,to:string}|{ok:false,status:number,error:string}} */
export function labTransition(booking, action) {
  const rule = LAB_ACTIONS[String(action || "")];
  if (!rule) return { ok: false, status: 400, error: "Unknown action." };
  if (!rule.from.includes(booking?.status)) {
    return {
      ok: false,
      status: 409,
      error: `This booking is ${String(booking?.status || "unknown").replace("_", " ")}; it cannot be moved that way.`,
    };
  }
  return { ok: true, to: rule.to };
}

/** Exams of a lab's catalog that cover the requested codes, priced. */
export function pricedExams(profile, codes) {
  const offered = new Map((profile?.exams || []).map((item) => [item.code, item]));
  return codes
    .filter((code) => offered.has(code))
    .map((code) => {
      const exam = examByCode(code);
      const offer = offered.get(code);
      return {
        code,
        name: exam?.name || code,
        nameFr: exam?.nameFr || code,
        price: offer.price,
        turnaroundHours: offer.turnaroundHours,
        fasting: Boolean(exam?.fasting),
      };
    });
}

/**
 * Validate a structured lab result. At least a summary or one value is needed.
 * @returns {{ok:true, value:{summary:string, values:object[]}}|{ok:false,error:string}}
 */
export function normalizeLabResult(body) {
  const raw = body && typeof body === "object" ? body : {};
  const summary = cleanText(raw.summary, 1200);
  const values = [];
  for (const item of Array.isArray(raw.values) ? raw.values.slice(0, 40) : []) {
    const name = cleanText(item?.name, 60);
    const value = cleanText(item?.value, 40);
    if (!name || !value) continue;
    const flag = ["low", "high", "normal", "abnormal"].includes(String(item?.flag || "").toLowerCase())
      ? String(item.flag).toLowerCase()
      : "";
    values.push({ name, value, unit: cleanText(item?.unit, 20), range: cleanText(item?.range, 40), flag });
  }
  if (!summary && !values.length) {
    return { ok: false, error: "Enter the result values or a written summary." };
  }
  return { ok: true, value: { summary, values } };
}

const LAB_DETAIL_META_KEYS = new Set(["report", "rapport", "status", "statut", "note"]);

function stripLabDetailSuffixes(raw) {
  return String(raw || "")
    .replace(/\s*\[(?:normal|low|high|abnormal|bas|élevé|eleve|anormal)\]\s*$/i, "")
    .replace(/\s*\(ref\.?\s*[^)]*\)\s*$/i, "")
    .trim();
}

function labRecordValues(record) {
  const saved = (Array.isArray(record?.values) ? record.values : [])
    .map((item) => ({
      name: String(item?.name || "").trim(),
      value: String(item?.value || "").trim(),
      unit: String(item?.unit || "").trim(),
    }))
    .filter((item) => item.value);
  if (saved.length) return saved;
  const details =
    record?.details && typeof record.details === "object" ? record.details : {};
  return Object.entries(details)
    .filter(([name]) => !LAB_DETAIL_META_KEYS.has(String(name).trim().toLowerCase()))
    .map(([name, raw]) => ({
      name: String(name).trim(),
      value: stripLabDetailSuffixes(raw),
    }))
    .filter((item) => item.value);
}

/** The measured value line, e.g. "Haemoglobin 10.9 g/dL, Fasting glucose 0.92 g/L". */
export function labValueSummary(values) {
  return (Array.isArray(values) ? values : [])
    .map((item) => {
      const value = `${String(item?.value || "").trim()}${
        item?.unit ? ` ${String(item.unit).trim()}` : ""
      }`.trim();
      if (!value) return "";
      return [String(item?.name || "").trim(), value].filter(Boolean).join(" ");
    })
    .filter(Boolean)
    .join(", ");
}

/**
 * The list subtitle carries the measured value first, then the lab's note.
 * A note that already states every value is kept as it is.
 */
export function composeLabResultSummary(values, summary, fallback = "") {
  const entries = (Array.isArray(values) ? values : []).filter(
    (item) => String(item?.value || "").trim(),
  );
  const valueSummary = labValueSummary(entries);
  const note = String(summary || "").trim();
  if (!valueSummary) return note || fallback;
  if (!note) return valueSummary;
  const showsValue = entries.every((item) => {
    const target = String(item?.value || "").trim().toLowerCase();
    if (!target) return true;
    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(
      `(?<![\\p{L}\\p{N}.])${escaped}(?![\\p{L}\\p{N}.])`,
      "u",
    ).test(note.toLowerCase());
  });
  return showsValue ? note : `${valueSummary} — ${note}`;
}

/**
 * Older lab records saved only the lab's note in `summary`. Rebuild those
 * subtitles from the structured values (or details) already on the record.
 */
export function repairLabResultSummaries(wallet) {
  if (!Array.isArray(wallet?.records)) return false;
  let changed = false;
  for (const record of wallet.records) {
    if (!record || record.kind !== "lab") continue;
    const values = labRecordValues(record);
    if (!values.length) continue;
    const next = composeLabResultSummary(values, record.summary, "");
    if (next && next !== record.summary) {
      record.summary = next;
      changed = true;
    }
  }
  return changed;
}

/** Max decoded size of a PDF report attached to a result. */
export const LAB_REPORT_MAX_BYTES = 3 * 1024 * 1024;

/**
 * Decode an optional `data:application/pdf;base64,...` attachment.
 * @returns {{ok:true, file:null|{name:string,mime:string,data:string,bytes:number}}|{ok:false,error:string}}
 */
export function decodeLabReport(attachment) {
  if (attachment == null || attachment === "") return { ok: true, file: null };
  const raw = typeof attachment === "object" ? attachment : { dataUrl: attachment };
  const match = String(raw.dataUrl || "").match(/^data:application\/pdf;base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return { ok: false, error: "Attach the report as a PDF file." };
  const data = match[1].replace(/\s+/g, "");
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length) return { ok: false, error: "That PDF looks empty." };
  if (bytes.length > LAB_REPORT_MAX_BYTES) return { ok: false, error: "Attach a PDF under 3 MB." };
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return { ok: false, error: "That file is not a PDF." };
  }
  const name = cleanText(raw.name, 80).replace(/[^\w .()-]/g, "") || "lab-report.pdf";
  return { ok: true, file: { name, mime: "application/pdf", data, bytes: bytes.length } };
}

// ---------------------------------------------------------------------------
// Reference laboratories (walk-in facilities from the care directory)
// ---------------------------------------------------------------------------

/** Indicative FCFA prices so a reference lab can be booked online too. */
export const REFERENCE_LAB_PRICES = {
  nfs: 5000,
  glycemie: 2500,
  hba1c: 9000,
  malaria: 2500,
  widal: 4000,
  creatinine: 3500,
  ionogram: 6000,
  lipids: 8000,
  liver: 8000,
  crp: 5000,
  hiv: 4000,
  hepb: 5000,
  blood_group: 3000,
  tsh: 12000,
  psa: 10000,
  pregnancy: 2500,
  urine: 2500,
  stool: 3000,
  covid_pcr: 15000,
  ultrasound: 15000,
  xray_chest: 12000,
  ecg: 8000,
  ferritin: 8000,
  vitd: 15000,
  uric_acid: 3500,
  calcium: 3500,
  magnesium: 4000,
  hepc: 6000,
  syphilis: 4000,
  blood_culture: 10000,
  coagulation: 6000,
  amylase: 5000,
  esr: 2500,
  hba: 12000,
  prolactin: 10000,
  ft4: 12000,
  dengue: 8000,
  spermogram: 15000,
  pap_smear: 10000,
};

export const REFERENCE_LAB_HOURS = { open: "07:30", close: "16:30", days: [0, 1, 2, 3, 4, 5, 6] };

const WEEKDAY_NAMES = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

/**
 * Read a human hours line ("Mon-Sat 07:00-18:00", "Mon-Fri 08:00-17:00",
 * "Daily 08:00-21:00", "Open 24 hours") into the structured lab hours shape,
 * so a reference lab's real opening days drive the slots patients see.
 */
export function parseFacilityHours(text) {
  const fallback = { open: REFERENCE_LAB_HOURS.open, close: REFERENCE_LAB_HOURS.close, days: [...REFERENCE_LAB_HOURS.days] };
  const raw = cleanText(text, 120).toLowerCase().replace(/[\u2013\u2014]/g, "-");
  if (!raw) return fallback;

  let days = [];
  if (/\b(daily|every\s*day|tous\s*les\s*jours|7\s*\/\s*7|24\s*\/\s*7|open\s*24|24\s*h(ours)?)\b/.test(raw)) {
    days = [0, 1, 2, 3, 4, 5, 6];
  } else {
    const pattern = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s*(?:-\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]*)?/g;
    for (const match of raw.matchAll(pattern)) {
      const start = WEEKDAY_NAMES[match[1]];
      const end = match[2] ? WEEKDAY_NAMES[match[2]] : start;
      if (start == null || end == null) continue;
      for (let day = start; ; day = (day + 1) % 7) {
        days.push(day);
        if (day === end) break;
      }
    }
  }
  days = [...new Set(days)].sort((a, b) => a - b);
  if (!days.length) days = [...fallback.days];

  const times = [...raw.matchAll(/(\d{1,2})\s*[:h]\s*(\d{2})/g)]
    .map((match) => `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`)
    .filter((value) => HHMM.test(value));
  let open = times[0] || fallback.open;
  let close = times[1] || fallback.close;
  if (clockMinutes(close) <= clockMinutes(open)) {
    open = fallback.open;
    close = fallback.close;
  }
  return { open, close, days };
}

/** Build a bookable profile for a reference facility so patients can book it. */
export function referenceLabProfile(facility = {}) {
  const lat = Number(facility.lat);
  const lng = Number(facility.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const codes = (Array.isArray(facility.exams) ? facility.exams : []).filter((code) => examByCode(code));
  if (!codes.length) return null;
  return {
    lat,
    lng,
    address: cleanText(facility.address, 160),
    city: cleanText(facility.city, 60),
    phone: cleanText(facility.phone, 30),
    hours: parseFacilityHours(facility.hours),
    exams: codes.map((code) => ({
      code,
      price: REFERENCE_LAB_PRICES[code] || 5000,
      turnaroundHours: 24,
    })),
    homeCollection: false,
    slotCapacity: 5,
    published: true,
    updatedAt: null,
    reference: true,
  };
}
