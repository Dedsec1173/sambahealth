/**
 * Medicine reference catalog, interaction rules and pharmacy stock helpers.
 *
 * Doctors prescribe in free text, so the catalog can never be complete. Its
 * job is to recognise common medicines (generic, brand or French name) so the
 * app can match pharmacy stock and flag well-known interactions. A medicine
 * the catalog does not know is NOT a dead end: `lookupMedication` says so
 * explicitly and suggests the nearest catalog entries, and the AI companion
 * answers from general pharmaceutical knowledge inside its safety rules.
 *
 * The dose lines are general adult reference ranges for patient education.
 * The prescription in the wallet always wins over this table.
 */
import { foldText } from "./lab-catalog.mjs";

export const MEDICATIONS = [
  { id: "paracetamol", generic: "Paracetamol (acetaminophen)", class: "Pain and fever reliever", brands: ["Doliprane", "Efferalgan", "Panadol", "Dafalgan"], aliases: ["paracetamol", "acetaminophen", "paracetamole"], rx: false, dose: "500 mg to 1 g every 4 to 6 hours; no more than 4 g in 24 hours (3 g with liver disease or regular alcohol use).", tags: [], warnings: ["Many cold and flu products also contain paracetamol: count them in the daily total."] },
  { id: "ibuprofen", generic: "Ibuprofen", class: "Anti-inflammatory pain reliever (NSAID)", brands: ["Advil", "Brufen", "Nurofen"], aliases: ["ibuprofene"], rx: false, dose: "200 to 400 mg every 6 to 8 hours with food; no more than 1.2 g a day without medical advice.", tags: ["nsaid"], warnings: ["Avoid with stomach ulcers, kidney disease or late pregnancy unless a clinician agrees."] },
  { id: "diclofenac", generic: "Diclofenac", class: "Anti-inflammatory pain reliever (NSAID)", brands: ["Voltarene", "Voltaren", "Cataflam"], aliases: [], rx: true, dose: "50 mg two or three times a day with food.", tags: ["nsaid"], warnings: ["Same stomach, kidney and heart cautions as other NSAIDs."] },
  { id: "aspirin_low", generic: "Low-dose aspirin", class: "Antiplatelet", brands: ["Kardegic", "Aspegic"], aliases: ["aspirin", "aspirine", "acide acetylsalicylique"], rx: false, dose: "75 to 100 mg once a day when used to protect the heart.", tags: ["antiplatelet"], warnings: ["Raises bleeding risk; tell any clinician before a procedure."] },
  { id: "amlodipine", generic: "Amlodipine", class: "Blood-pressure medicine (calcium-channel blocker)", brands: ["Amlor", "Norvasc"], aliases: ["amlodipin"], rx: true, dose: "5 to 10 mg once a day.", tags: ["antihypertensive"], warnings: ["Ankle swelling is a common side effect."] },
  { id: "nifedipine", generic: "Nifedipine", class: "Blood-pressure medicine (calcium-channel blocker)", brands: ["Adalat"], aliases: [], rx: true, dose: "Depends on the tablet type (slow-release LP/retard); follow the prescription exactly.", tags: ["antihypertensive"], warnings: [] },
  { id: "hydrochlorothiazide", generic: "Hydrochlorothiazide", class: "Water pill (thiazide diuretic)", brands: ["Esidrex"], aliases: ["hctz"], rx: true, dose: "12.5 to 25 mg once a day, in the morning.", tags: ["antihypertensive", "diuretic"], warnings: ["Can lower potassium; blood tests are checked from time to time."] },
  { id: "furosemide", generic: "Furosemide", class: "Water pill (loop diuretic)", brands: ["Lasilix", "Lasix"], aliases: ["furosemid"], rx: true, dose: "Usually 20 to 40 mg once a day; adjusted by the prescriber.", tags: ["diuretic"], warnings: ["Take in the morning so it does not wake you at night."] },
  { id: "spironolactone", generic: "Spironolactone", class: "Water pill (potassium-sparing)", brands: ["Aldactone"], aliases: [], rx: true, dose: "25 to 50 mg once a day.", tags: ["raises_potassium", "diuretic"], warnings: ["Avoid potassium salt substitutes unless your clinician agrees."] },
  { id: "enalapril", generic: "Enalapril", class: "Blood-pressure medicine (ACE inhibitor)", brands: ["Renitec"], aliases: [], rx: true, dose: "5 to 20 mg once or twice a day (maximum 40 mg a day).", tags: ["antihypertensive", "ace_arb", "raises_potassium"], warnings: ["A dry cough is a known side effect."] },
  { id: "lisinopril", generic: "Lisinopril", class: "Blood-pressure medicine (ACE inhibitor)", brands: ["Zestril", "Prinivil"], aliases: [], rx: true, dose: "10 to 40 mg once a day.", tags: ["antihypertensive", "ace_arb", "raises_potassium"], warnings: ["A dry cough is a known side effect."] },
  { id: "losartan", generic: "Losartan", class: "Blood-pressure medicine (ARB)", brands: ["Cozaar"], aliases: [], rx: true, dose: "50 to 100 mg once a day.", tags: ["antihypertensive", "ace_arb", "raises_potassium"], warnings: [] },
  { id: "atenolol", generic: "Atenolol", class: "Blood-pressure medicine (beta-blocker)", brands: ["Tenormine", "Tenormin"], aliases: [], rx: true, dose: "25 to 100 mg once a day.", tags: ["antihypertensive"], warnings: ["Do not stop suddenly; the prescriber lowers it step by step."] },
  { id: "methyldopa", generic: "Methyldopa", class: "Blood-pressure medicine (often in pregnancy)", brands: ["Aldomet"], aliases: [], rx: true, dose: "250 mg two or three times a day, adjusted by the prescriber.", tags: ["antihypertensive"], warnings: [] },
  { id: "metformin", generic: "Metformin", class: "Diabetes medicine (biguanide)", brands: ["Glucophage", "Stagid"], aliases: ["metformine"], rx: true, dose: "500 mg to 1 g two times a day with meals, started low and increased gradually.", tags: [], warnings: ["Take with food to limit stomach upset."] },
  { id: "glibenclamide", generic: "Glibenclamide (glyburide)", class: "Diabetes medicine (sulfonylurea)", brands: ["Daonil", "Euglucon"], aliases: ["glyburide"], rx: true, dose: "2.5 to 5 mg once a day with breakfast, adjusted (maximum 15 mg a day).", tags: ["sulfonylurea"], warnings: ["Can cause low blood sugar: never skip meals after taking it."] },
  { id: "gliclazide", generic: "Gliclazide", class: "Diabetes medicine (sulfonylurea)", brands: ["Diamicron"], aliases: [], rx: true, dose: "30 to 120 mg modified-release once a day with breakfast.", tags: ["sulfonylurea"], warnings: ["Can cause low blood sugar: never skip meals after taking it."] },
  { id: "insulin", generic: "Insulin", class: "Diabetes medicine (insulin)", brands: ["Mixtard", "Insulatard", "Actrapid", "Lantus", "NovoRapid"], aliases: ["insuline"], rx: true, dose: "Set individually by the prescriber from blood-sugar readings.", tags: ["insulin"], warnings: ["Know the signs of low sugar (sweating, shaking, confusion) and keep sugar nearby."] },
  { id: "atorvastatin", generic: "Atorvastatin", class: "Cholesterol medicine (statin)", brands: ["Tahor", "Lipitor"], aliases: ["atorvastatine"], rx: true, dose: "10 to 80 mg once a day.", tags: ["statin"], warnings: ["Report unexplained muscle pain."] },
  { id: "amoxicillin", generic: "Amoxicillin", class: "Antibiotic (penicillin)", brands: ["Clamoxyl", "Hiconcil"], aliases: ["amoxicilline", "amoxil"], rx: true, dose: "500 mg three times a day, or 1 g twice a day, usually for 5 to 7 days.", tags: ["penicillin"], warnings: ["Finish the course. Do not take if allergic to penicillin."] },
  { id: "amoxi_clav", generic: "Amoxicillin + clavulanic acid", class: "Antibiotic (penicillin)", brands: ["Augmentin", "Ciblor"], aliases: ["amoxicilline acide clavulanique", "co-amoxiclav"], rx: true, dose: "500/125 mg three times a day, or 875/125 mg twice a day, with food.", tags: ["penicillin"], warnings: ["Do not take if allergic to penicillin."] },
  { id: "ciprofloxacin", generic: "Ciprofloxacin", class: "Antibiotic (fluoroquinolone)", brands: ["Ciflox", "Cipro"], aliases: ["ciprofloxacine"], rx: true, dose: "250 to 750 mg twice a day depending on the infection.", tags: ["quinolone", "chelates", "qt"], warnings: ["Keep 2 hours away from iron, calcium, zinc or antacids."] },
  { id: "metronidazole", generic: "Metronidazole", class: "Antibiotic / antiparasitic", brands: ["Flagyl"], aliases: ["metronidazol"], rx: true, dose: "500 mg two or three times a day.", tags: ["metronidazole"], warnings: ["No alcohol during treatment and for 2 days after."] },
  { id: "cotrimoxazole", generic: "Cotrimoxazole (sulfamethoxazole + trimethoprim)", class: "Antibiotic (sulfonamide)", brands: ["Bactrim", "Septrin"], aliases: ["co-trimoxazole", "sulfamethoxazole"], rx: true, dose: "960 mg twice a day for treatment; 960 mg once a day when used as prevention in HIV care.", tags: ["sulfonamide", "raises_potassium"], warnings: ["Stop and seek care at once if a rash or mouth sores appear."] },
  { id: "azithromycin", generic: "Azithromycin", class: "Antibiotic (macrolide)", brands: ["Zithromax", "Azithro"], aliases: ["azithromycine"], rx: true, dose: "500 mg once a day for 3 days, or as prescribed.", tags: ["qt"], warnings: [] },
  { id: "doxycycline", generic: "Doxycycline", class: "Antibiotic (tetracycline)", brands: ["Vibramycine", "Doxy"], aliases: ["doxycyclin"], rx: true, dose: "100 mg twice a day (200 mg on the first day for some infections), with a full glass of water.", tags: ["chelates"], warnings: ["Not in pregnancy or for young children. Protect skin from strong sun."] },
  { id: "artemether_lumefantrine", generic: "Artemether + lumefantrine", class: "Malaria treatment (ACT)", brands: ["Coartem", "Lonart", "Artefan"], aliases: ["artemether", "lumefantrine"], rx: true, dose: "Adults over 35 kg: 4 tablets (20/120 mg) per dose, 6 doses over 3 days (0, 8, 24, 36, 48, 60 hours), with fatty food or milk.", tags: ["qt"], warnings: ["Complete all 6 doses even if you feel better."] },
  { id: "artesunate_amodiaquine", generic: "Artesunate + amodiaquine (ASAQ)", class: "Malaria treatment (ACT)", brands: ["ASAQ Winthrop", "Coarsucam"], aliases: ["asaq", "artesunate amodiaquine"], rx: true, dose: "Adults 36 kg and over: 2 tablets (100/270 mg) once a day for 3 days.", tags: [], warnings: ["Complete all 3 days even if you feel better."] },
  { id: "quinine", generic: "Quinine", class: "Malaria treatment", brands: ["Quinimax", "Arsiquinoforme"], aliases: [], rx: true, dose: "Dose is calculated from body weight; follow the prescription exactly.", tags: ["qt"], warnings: ["Ringing in the ears is common; report palpitations or fainting."] },
  { id: "omeprazole", generic: "Omeprazole", class: "Stomach acid reducer (PPI)", brands: ["Mopral", "Losec"], aliases: ["omeprazol"], rx: false, dose: "20 mg once a day before breakfast (20 to 40 mg).", tags: [], warnings: [] },
  { id: "salbutamol", generic: "Salbutamol (albuterol) inhaler", class: "Asthma reliever inhaler", brands: ["Ventoline", "Ventolin"], aliases: ["albuterol"], rx: true, dose: "1 to 2 puffs (100 to 200 micrograms) when short of breath.", tags: [], warnings: ["Needing it more than usual is a reason to see a clinician soon."] },
  { id: "prednisolone", generic: "Prednisolone", class: "Corticosteroid", brands: ["Solupred"], aliases: ["prednisone", "cortisone"], rx: true, dose: "Depends on the condition; follow the prescription and do not stop suddenly after long use.", tags: ["steroid"], warnings: ["Can raise blood sugar and blood pressure."] },
  { id: "iron_folic", generic: "Iron + folic acid", class: "Anaemia / pregnancy supplement", brands: ["Tardyferon B9", "Fefol"], aliases: ["fer", "fer acide folique", "ferrous sulfate", "sulfate ferreux", "iron"], rx: false, dose: "One tablet a day, often throughout pregnancy.", tags: ["iron"], warnings: ["Dark stools are normal. Keep away from tea at the same meal."] },
  { id: "ors", generic: "Oral rehydration salts (ORS)", class: "Rehydration", brands: ["SRO", "Hydrasec"], aliases: ["sro", "sels de rehydratation", "oral rehydration"], rx: false, dose: "Small sips after each loose stool; follow the sachet for the water volume.", tags: [], warnings: [] },
  { id: "zinc", generic: "Zinc", class: "Diarrhoea treatment (children)", brands: ["Zinc DT"], aliases: [], rx: false, dose: "Children: 20 mg once a day for 10 to 14 days (10 mg under 6 months).", tags: ["chelates_partner"], warnings: [] },
  { id: "albendazole", generic: "Albendazole", class: "Deworming", brands: ["Zentel"], aliases: [], rx: false, dose: "400 mg as a single dose.", tags: [], warnings: ["Not in the first trimester of pregnancy."] },
  { id: "mebendazole", generic: "Mebendazole", class: "Deworming", brands: ["Vermox"], aliases: [], rx: false, dose: "100 mg twice a day for 3 days, or 500 mg once.", tags: [], warnings: [] },
  { id: "cetirizine", generic: "Cetirizine", class: "Allergy medicine (antihistamine)", brands: ["Zyrtec", "Virlix"], aliases: ["cetirizin"], rx: false, dose: "10 mg once a day.", tags: [], warnings: ["Can cause drowsiness in some people."] },
  { id: "loratadine", generic: "Loratadine", class: "Allergy medicine (antihistamine)", brands: ["Clarityne", "Claritin"], aliases: [], rx: false, dose: "10 mg once a day.", tags: [], warnings: [] },
  { id: "warfarin", generic: "Warfarin", class: "Blood thinner (anticoagulant)", brands: ["Coumadine", "Coumadin"], aliases: [], rx: true, dose: "Adjusted to INR blood tests; never change it without the prescriber.", tags: ["anticoagulant"], warnings: ["Many medicines change its effect; always mention it to a pharmacist."] },
  { id: "tld", generic: "Tenofovir + lamivudine + dolutegravir (TLD)", class: "HIV treatment", brands: ["TLD", "Acriptega"], aliases: ["dolutegravir", "tenofovir lamivudine dolutegravir"], rx: true, dose: "One tablet once a day, every day.", tags: ["dolutegravir"], warnings: ["Never stop or skip without talking to your HIV clinic."] },
];

/** Well-established interaction pairs between catalog tags. Not exhaustive. */
export const INTERACTION_RULES = [
  { a: "nsaid", b: "anticoagulant", severity: "major", note: "Together they raise the risk of serious bleeding." },
  { a: "nsaid", b: "antiplatelet", severity: "moderate", note: "More stomach bleeding risk; ibuprofen can also blunt aspirin's heart protection." },
  { a: "nsaid", b: "ace_arb", severity: "moderate", note: "NSAIDs can weaken blood-pressure control and, with these medicines, strain the kidneys." },
  { a: "nsaid", b: "diuretic", severity: "moderate", note: "NSAIDs can weaken water pills and strain the kidneys, especially when dehydrated." },
  { a: "nsaid", b: "steroid", severity: "moderate", note: "Higher risk of stomach ulcers and bleeding." },
  { a: "anticoagulant", b: "metronidazole", severity: "major", note: "Metronidazole strongly increases the blood-thinning effect; INR needs close checks." },
  { a: "anticoagulant", b: "sulfonamide", severity: "major", note: "Cotrimoxazole increases the blood-thinning effect; INR needs close checks." },
  { a: "anticoagulant", b: "quinolone", severity: "moderate", note: "Can increase the blood-thinning effect; INR may need checking." },
  { a: "raises_potassium", b: "raises_potassium", severity: "moderate", note: "Both can raise blood potassium; a blood test is usually checked." },
  { a: "sulfonylurea", b: "sulfonamide", severity: "moderate", note: "Cotrimoxazole can push blood sugar too low with this diabetes medicine." },
  { a: "insulin", b: "sulfonylurea", severity: "minor", note: "Often used together on purpose, but low sugar becomes more likely." },
  { a: "chelates", b: "iron", severity: "moderate", note: "Iron stops the antibiotic being absorbed: take them at least 2 hours apart." },
  { a: "chelates", b: "chelates_partner", severity: "moderate", note: "Zinc stops the antibiotic being absorbed: take them at least 2 hours apart." },
  { a: "dolutegravir", b: "iron", severity: "moderate", note: "Take dolutegravir 2 hours before or 6 hours after iron, unless taken together with food." },
  { a: "qt", b: "qt", severity: "moderate", note: "Both can affect heart rhythm (QT); a clinician should know they are combined." },
];

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(
        prev[j] + 1,
        next[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = next;
  }
  return prev[b.length];
}

const NAMES = MEDICATIONS.map((med) => ({
  med,
  names: [med.id.replace(/_/g, " "), med.generic, ...med.brands, ...med.aliases]
    .map(foldText)
    .filter(Boolean),
}));

export function medicationById(id) {
  return MEDICATIONS.find((med) => med.id === id) || null;
}

/** Public, JSON-safe view of a catalog medicine. */
export function publicMedication(med) {
  if (!med) return null;
  return {
    id: med.id,
    generic: med.generic,
    class: med.class,
    brands: med.brands,
    prescriptionOnly: med.rx,
    usualAdultDose: med.dose,
    warnings: med.warnings,
  };
}

/**
 * Find the catalog medicine named in free text ("Amlor 5mg", "coartem").
 * Exact word match first, then one-or-two-letter typos on a single word.
 * @returns {object|null} catalog entry
 */
export function findMedication(text) {
  const folded = foldText(text);
  if (!folded) return null;
  const padded = ` ${folded} `;
  let best = null;
  for (const { med, names } of NAMES) {
    for (const name of names) {
      if (padded.includes(` ${name} `) && (!best || name.length > best.length)) {
        best = { med, length: name.length };
      }
    }
  }
  if (best) return best.med;
  const words = folded.split(" ").filter((word) => word.length >= 5);
  for (const word of words) {
    for (const { med, names } of NAMES) {
      for (const name of names) {
        if (!name.includes(" ") && Math.abs(name.length - word.length) <= 2) {
          const limit = name.length >= 8 ? 2 : 1;
          if (levenshtein(word, name) <= limit) return med;
        }
      }
    }
  }
  return null;
}

/**
 * The out-of-catalog contract: always an answer, never an error.
 * In catalog: the entry. Out of catalog: `inCatalog:false` plus up to three
 * catalog medicines that share a word with the query (a class, a brand stem),
 * so the assistant can say "the closest we know is…".
 */
export function lookupMedication(text) {
  const query = String(text || "").trim();
  const med = findMedication(query);
  if (med) return { query, inCatalog: true, medication: publicMedication(med) };
  const foldedQuery = foldText(query);
  const words = foldedQuery.split(" ").filter((word) => word.length >= 4);
  // Class stems that name the same family under another molecule or brand
  // (e.g. sitagliptine is a DPP-4 inhibitor). The catalog has no gliptin, so
  // offer the closest catalog options it does hold.
  const FAMILY_HINTS = [
    { pattern: /gliptin|sitagliptin|linagliptin|saxagliptin|vildagliptin|alogliptin/, ids: ["metformin", "gliclazide", "glibenclamide"] },
    { pattern: /gliflozin|gliflozine|dapagliflozin|empagliflozin|canagliflozin/, ids: ["metformin", "gliclazide", "glibenclamide"] },
    { pattern: /statin|statine|atorvastatine|simvastatin|rosuvastatin/, ids: ["atorvastatin"] },
    { pattern: /sartan|losartan|candesartan|valsartan|irbesartan/, ids: ["losartan", "enalapril"] },
    { pattern: /pril|ramipril|perindopril|captopril/, ids: ["enalapril", "lisinopril"] },
    { pattern: /prazole|omeprazole|pantoprazole|esomeprazole/, ids: ["omeprazole"] },
    { pattern: /cortisone|prednisone|hydrocortisone|dexamethasone/, ids: ["prednisolone"] },
    { pattern: /penicillin|ampicillin|amoxicillin|augmentin/, ids: ["amoxicillin", "amoxi_clav"] },
  ];
  const hintedIds = FAMILY_HINTS.find((item) => item.pattern.test(foldedQuery))?.ids || [];
  const hinted = hintedIds
    .map((id) => MEDICATIONS.find((item) => item.id === id))
    .filter(Boolean);
  const wordMatches = words.length
    ? MEDICATIONS.filter((item) =>
        words.some((word) => foldText(`${item.class} ${item.generic}`).includes(word)),
      )
    : [];
  const related = [...new Set([...hinted, ...wordMatches])].slice(0, 3);
  return {
    query,
    inCatalog: false,
    medication: null,
    closestCatalogMatches: related.map(publicMedication),
    guidance:
      "Not in the Samba Health catalog. Explain it from general pharmaceutical knowledge (what it is, its usual generic name, typical adult use) without changing the prescribed dose, still search pharmacies by its name, and suggest confirming with the prescriber or pharmacist.",
  };
}

/**
 * Known interactions among the patient's medicines (free-text names).
 * Unrecognised names are returned so the assistant can check them itself.
 */
export function checkInteractions(names) {
  const resolved = [];
  const unrecognised = [];
  for (const name of Array.isArray(names) ? names : []) {
    const med = findMedication(name);
    if (med) {
      if (!resolved.some((item) => item.med.id === med.id)) resolved.push({ name: String(name), med });
    } else if (String(name || "").trim()) {
      unrecognised.push(String(name).trim());
    }
  }
  const findings = [];
  for (let i = 0; i < resolved.length; i += 1) {
    for (let j = i + 1; j < resolved.length; j += 1) {
      const x = resolved[i].med;
      const y = resolved[j].med;
      for (const rule of INTERACTION_RULES) {
        const hit =
          (x.tags.includes(rule.a) && y.tags.includes(rule.b)) ||
          (x.tags.includes(rule.b) && y.tags.includes(rule.a));
        if (hit) {
          findings.push({
            between: [x.generic, y.generic],
            severity: rule.severity,
            note: rule.note,
          });
          break;
        }
      }
    }
  }
  return {
    checked: resolved.map((item) => item.med.generic),
    unrecognised,
    interactions: findings,
    disclaimer:
      "This table lists well-known interactions only. No finding does not prove a combination is safe; a pharmacist or prescriber confirms.",
  };
}

// ---------------------------------------------------------------------------
// Pharmacy profile and stock
// ---------------------------------------------------------------------------

export const STOCK_STATUSES = ["in_stock", "low", "out"];

function cleanText(value, max) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

/**
 * Validate a pharmacy's profile update (location, hours, stock list).
 * @returns {{ok:true, profile:object}|{ok:false, error:string}}
 */
export function normalizePharmacyProfile(body, current = {}) {
  const raw = body && typeof body === "object" ? body : {};
  const base = current && typeof current === "object" ? current : {};
  const pick = (key) => (key in raw ? raw[key] : base[key]);

  const lat = Number(pick("lat"));
  const lng = Number(pick("lng"));
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  if ((("lat" in raw) || ("lng" in raw)) && !hasPoint) {
    return { ok: false, error: "Pin the pharmacy on the map (latitude and longitude)." };
  }
  if (hasPoint && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
    return { ok: false, error: "Those coordinates are outside the map." };
  }

  const stock = [];
  const seen = new Set();
  for (const item of Array.isArray(pick("stock")) ? pick("stock").slice(0, 500) : []) {
    const name = cleanText(item?.name, 80);
    if (name.length < 2) continue;
    const status = String(item?.status || "in_stock").toLowerCase();
    if (!STOCK_STATUSES.includes(status)) {
      return { ok: false, error: `Stock status for ${name} must be in_stock, low or out.` };
    }
    const med = findMedication(name);
    const key = med ? med.id : foldText(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const price = item?.price == null || item?.price === "" ? null : Math.round(Number(item.price));
    stock.push({
      name,
      medicationId: med ? med.id : null,
      status,
      price: Number.isFinite(price) && price >= 0 ? price : null,
    });
  }

  const published = pick("published") === true;
  if (published && !hasPoint) {
    return { ok: false, error: "Pin the pharmacy on the map before publishing it." };
  }
  const stockChanged = "stock" in raw;
  return {
    ok: true,
    profile: {
      lat: hasPoint ? lat : null,
      lng: hasPoint ? lng : null,
      address: cleanText(pick("address"), 160),
      city: cleanText(pick("city"), 60),
      phone: cleanText(pick("phone"), 30),
      hours: cleanText(pick("hours"), 80) || "Mon–Sat 08:00–20:00",
      onDuty: pick("onDuty") === true,
      delivery: pick("delivery") === true,
      stock,
      published,
      stockUpdatedAt: stockChanged ? new Date().toISOString() : base.stockUpdatedAt || null,
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Stock status of one medicine at one pharmacy.
 * @returns {{status:"in_stock"|"low"|"out"|"unknown", price:number|null, matched:string|null}}
 */
export function stockFor(profile, medicationText) {
  const stock = Array.isArray(profile?.stock) ? profile.stock : [];
  const med = findMedication(medicationText);
  const folded = foldText(medicationText);
  const hit = stock.find((item) => {
    const id = item.medicationId || findMedication(item.name)?.id;
    if (med) return id === med.id;
    return Boolean(folded) && foldText(item.name).includes(folded);
  });
  if (!hit) return { status: "unknown", price: null, matched: null };
  return { status: hit.status, price: hit.price ?? null, matched: hit.name };
}

/** Sort key: in stock first, then low, then unknown, then out. */
export const STOCK_RANK = { in_stock: 0, low: 1, unknown: 2, out: 3 };
