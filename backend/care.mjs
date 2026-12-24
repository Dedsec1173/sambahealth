'use strict';

export function publicMessage(item) {
  return {
    id: item.id,
    threadId: item.threadId,
    sender: item.sender,
    body: item.body,
    kind: item.kind || "chat",
    meta: item.meta || null,
    createdAt: item.createdAt,
    readAt: item.readAt || null,
  };
}

export const careFacilities = [
  {
    id: "fac-deido",
    lat: 4.0628,
    lng: 9.7068,
    name: "Deido Health Centre",
    kind: "clinic",
    specialty: "Primary care",
    city: "Douala",
    address: "Boulevard de la République, Deido",
    phone: "677000100",
    hours: "Mon-Sat 08:00-18:00",
    waitMinutes: 25,
    acceptsWalkIn: true,
  },
  {
    id: "fac-bonanjo-lab",
    lat: 4.0442,
    lng: 9.6912,
    // Reference list only; a laboratory with a Samba account publishes its own.
    exams: ["nfs", "glycemie", "malaria", "creatinine", "ionogram", "urine"],
    name: "Bonanjo Laboratory",
    kind: "lab",
    specialty: "Clinical laboratory",
    city: "Douala",
    address: "Rue Joss, Bonanjo",
    phone: "677000300",
    hours: "Mon-Fri 07:30-16:00",
    waitMinutes: 40,
    acceptsWalkIn: true,
  },
  {
    id: "fac-deido-pharm",
    lat: 4.0612,
    lng: 9.7094,
    name: "Deido Pharmacy",
    kind: "pharmacy",
    specialty: "Community pharmacy",
    city: "Douala",
    address: "Marché Deido",
    phone: "677000200",
    hours: "Daily 08:00-21:00",
    waitMinutes: 10,
    acceptsWalkIn: true,
    stock: [
      { name: "Amlodipine 5 mg", status: "in_stock", price: 1500 },
      { name: "Paracetamol 500 mg", status: "in_stock", price: 500 },
      { name: "Metformin 500 mg", status: "in_stock", price: 1800 },
      { name: "Coartem", status: "in_stock", price: 3500 },
    ],
  },
  {
    id: "fac-akwa-urgent",
    lat: 4.0497,
    lng: 9.6995,
    name: "Akwa Urgent Care",
    kind: "urgent",
    specialty: "Urgent care",
    city: "Douala",
    address: "Avenue de la Liberté, Akwa",
    phone: "677000500",
    hours: "Open 24 hours",
    waitMinutes: 55,
    acceptsWalkIn: true,
  },
  {
    id: "fac-laquintinie",
    lat: 4.0456,
    lng: 9.7101,
    name: "Laquintinie Hospital",
    kind: "hospital",
    specialty: "Hospital",
    city: "Douala",
    address: "Boulevard de la Réunification",
    phone: "677000600",
    hours: "Open 24 hours",
    waitMinutes: 90,
    acceptsWalkIn: true,
  },
  // Reference laboratories and pharmacies. They have no Samba account, so the
  // patient app shows them as "call to confirm": they cannot take bookings or
  // report stock. A laboratory or pharmacy that signs up publishes its own
  // profile, which then replaces the reference entry of the same name.
  {
    id: "fac-akwa-lab",
    name: "Akwa Medical Laboratory",
    kind: "lab",
    specialty: "Clinical laboratory",
    city: "Douala",
    address: "Rue Gallieni, Akwa",
    phone: "677000710",
    hours: "Mon-Sat 07:00-18:00",
    waitMinutes: 30,
    acceptsWalkIn: true,
    lat: 4.0521,
    lng: 9.6978,
    exams: ["nfs", "glycemie", "hba1c", "malaria", "widal", "lipids", "liver", "hiv", "hepb", "urine", "stool", "covid_pcr"],
  },
  {
    id: "fac-bonamoussadi-imaging",
    name: "Bonamoussadi Imaging Centre",
    kind: "lab",
    specialty: "Imaging",
    city: "Douala",
    address: "Carrefour Bonamoussadi",
    phone: "677000711",
    hours: "Mon-Fri 08:00-17:00",
    waitMinutes: 45,
    acceptsWalkIn: false,
    lat: 4.0912,
    lng: 9.7405,
    exams: ["ultrasound", "xray_chest", "ecg"],
  },
  {
    id: "fac-bastos-lab",
    name: "Bastos Laboratory",
    kind: "lab",
    specialty: "Clinical laboratory",
    city: "Yaoundé",
    address: "Rue 1.750, Bastos",
    phone: "677000712",
    hours: "Mon-Sat 07:00-17:00",
    waitMinutes: 35,
    acceptsWalkIn: true,
    lat: 3.8902,
    lng: 11.5108,
    exams: ["nfs", "glycemie", "hba1c", "malaria", "creatinine", "ionogram", "lipids", "tsh", "psa", "pregnancy", "hiv"],
  },
  {
    id: "fac-ndop-lab",
    name: "Ndop Community Laboratory",
    kind: "lab",
    specialty: "Clinical laboratory",
    city: "Ndop",
    address: "Main Market Road, Ndop",
    phone: "677000713",
    hours: "Mon-Sat 07:30-16:00",
    waitMinutes: 25,
    acceptsWalkIn: true,
    lat: 6.0008,
    lng: 10.4231,
    exams: ["nfs", "glycemie", "malaria", "widal", "urine", "stool", "pregnancy", "hiv", "blood_group"],
  },
  {
    id: "fac-commercial-ave-pharm",
    name: "Commercial Avenue Pharmacy",
    kind: "pharmacy",
    specialty: "Community pharmacy",
    city: "Bamenda",
    address: "Commercial Avenue, Bamenda",
    phone: "677000720",
    hours: "Mon-Sat 08:00-20:00",
    waitMinutes: 10,
    acceptsWalkIn: true,
    lat: 5.9631,
    lng: 10.1521,
    stock: [
      { name: "Amlodipine 5 mg", status: "in_stock", price: 1500 },
      { name: "Paracetamol 500 mg", status: "in_stock", price: 500 },
      { name: "Metformin 500 mg", status: "in_stock", price: 1800 },
      { name: "Coartem", status: "low", price: 3500 },
      { name: "Losartan 50 mg", status: "in_stock", price: 2500 },
    ],
  },
  {
    id: "fac-ndop-pharm",
    name: "Ndop Pharmacy",
    kind: "pharmacy",
    specialty: "Community pharmacy",
    city: "Ndop",
    address: "Bamunka Junction, Ndop",
    phone: "677000721",
    hours: "Daily 08:00-20:00",
    waitMinutes: 10,
    acceptsWalkIn: true,
    lat: 5.9989,
    lng: 10.4188,
    stock: [
      { name: "Amlodipine 5 mg", status: "low", price: 1600 },
      { name: "Paracetamol 500 mg", status: "in_stock", price: 500 },
      { name: "Metformin 500 mg", status: "in_stock", price: 1750 },
      { name: "Coartem", status: "in_stock", price: 3600 },
    ],
  },
  {
    id: "fac-akwa-pharm",
    name: "Akwa Central Pharmacy",
    kind: "pharmacy",
    specialty: "Community pharmacy",
    city: "Douala",
    address: "Boulevard de la Liberté, Akwa",
    phone: "677000722",
    hours: "Open 24 hours",
    waitMinutes: 15,
    acceptsWalkIn: true,
    lat: 4.0489,
    lng: 9.7012,
    stock: [
      { name: "Amlodipine 5 mg", status: "in_stock", price: 1500 },
      { name: "Paracetamol 500 mg", status: "in_stock", price: 500 },
      { name: "Metformin 500 mg", status: "in_stock", price: 1800 },
      { name: "Coartem", status: "in_stock", price: 3500 },
      { name: "Losartan 50 mg", status: "in_stock", price: 2500 },
    ],
  },
  {
    id: "fac-bastos-pharm",
    name: "Bastos Pharmacy",
    kind: "pharmacy",
    specialty: "Community pharmacy",
    city: "Yaoundé",
    address: "Avenue Rosa Parks, Bastos",
    phone: "677000723",
    hours: "Mon-Sat 08:00-21:00",
    waitMinutes: 10,
    acceptsWalkIn: true,
    lat: 3.8885,
    lng: 11.5131,
    stock: [
      { name: "Amlodipine 5 mg", status: "in_stock", price: 1550 },
      { name: "Paracetamol 500 mg", status: "in_stock", price: 550 },
      { name: "Metformin 500 mg", status: "low", price: 1850 },
      { name: "Losartan 50 mg", status: "in_stock", price: 2600 },
    ],
  },
];

export const surveyTemplates = [
  {
    id: "symptom-intake",
    title: "Symptom intake",
    titleFr: "Bilan des symptômes",
    description: "Capture the main complaint, onset, and severity before the visit.",
    descriptionFr: "Recueille le motif principal, le début et la sévérité avant la visite.",
    questions: [
      {
        id: "main_problem",
        type: "text",
        label: "What is the main problem today?",
        labelFr: "Quel est le problème principal aujourd'hui ?",
        required: true,
      },
      {
        id: "onset",
        type: "single",
        label: "When did it start?",
        labelFr: "Quand cela a-t-il commencé ?",
        required: true,
        options: [
          { id: "today", label: "Today", labelFr: "Aujourd'hui" },
          { id: "1-3d", label: "1 to 3 days ago", labelFr: "Il y a 1 à 3 jours" },
          { id: "1w", label: "About a week", labelFr: "Environ une semaine" },
          { id: "longer", label: "Longer than a week", labelFr: "Plus d'une semaine" },
        ],
      },
      {
        id: "severity",
        type: "scale",
        label: "How severe is it right now? (0 = none, 10 = worst)",
        labelFr: "Quelle est la sévérité maintenant ? (0 = aucune, 10 = maximale)",
        required: true,
        min: 0,
        max: 10,
      },
      {
        id: "associated",
        type: "multi",
        label: "Any associated symptoms?",
        labelFr: "Y a-t-il des symptômes associés ?",
        required: false,
        options: [
          { id: "fever", label: "Fever", labelFr: "Fièvre" },
          { id: "nausea", label: "Nausea", labelFr: "Nausées" },
          { id: "fatigue", label: "Fatigue", labelFr: "Fatigue" },
          { id: "dizziness", label: "Dizziness", labelFr: "Vertiges" },
          { id: "none", label: "None of these", labelFr: "Aucun de ceux-ci" },
        ],
      },
    ],
  },
  {
    id: "pain-assessment",
    title: "Pain assessment",
    titleFr: "Évaluation de la douleur",
    description: "Locate and characterize pain to guide the clinical exam.",
    descriptionFr: "Localise et caractérise la douleur pour guider l'examen clinique.",
    questions: [
      {
        id: "location",
        type: "text",
        label: "Where is the pain located?",
        labelFr: "Où se situe la douleur ?",
        required: true,
      },
      {
        id: "character",
        type: "single",
        label: "How would you describe the pain?",
        labelFr: "Comment décririez-vous la douleur ?",
        required: true,
        options: [
          { id: "sharp", label: "Sharp / stabbing", labelFr: "Aiguë / en coup de poignard" },
          { id: "dull", label: "Dull / aching", labelFr: "Sourde / lancinante" },
          { id: "burning", label: "Burning", labelFr: "Brûlure" },
          { id: "pressure", label: "Pressure / squeezing", labelFr: "Pression / serrement" },
        ],
      },
      {
        id: "intensity",
        type: "scale",
        label: "Pain intensity (0 to 10)",
        labelFr: "Intensité de la douleur (0 à 10)",
        required: true,
        min: 0,
        max: 10,
      },
      {
        id: "worsens",
        type: "multi",
        label: "What makes it worse?",
        labelFr: "Qu'est-ce qui l'aggrave ?",
        required: false,
        options: [
          { id: "movement", label: "Movement", labelFr: "Le mouvement" },
          { id: "rest", label: "Rest", labelFr: "Le repos" },
          { id: "eating", label: "Eating", labelFr: "Manger" },
          { id: "breathing", label: "Breathing deeply", labelFr: "Respirer profondément" },
          { id: "unknown", label: "Not sure", labelFr: "Je ne sais pas" },
        ],
      },
    ],
  },
  {
    id: "respiratory-check",
    title: "Respiratory check",
    titleFr: "Bilan respiratoire",
    description: "Screen cough, breathing difficulty, and red-flag signs.",
    descriptionFr: "Évalue la toux, la gêne respiratoire et les signes d'alerte.",
    questions: [
      {
        id: "cough",
        type: "single",
        label: "Do you have a cough?",
        labelFr: "Avez-vous de la toux ?",
        required: true,
        options: [
          { id: "no", label: "No", labelFr: "Non" },
          { id: "dry", label: "Yes, dry", labelFr: "Oui, sèche" },
          { id: "productive", label: "Yes, with mucus", labelFr: "Oui, avec mucosités" },
        ],
      },
      {
        id: "breathing",
        type: "single",
        label: "Is breathing difficult?",
        labelFr: "La respiration est-elle difficile ?",
        required: true,
        options: [
          { id: "no", label: "No", labelFr: "Non" },
          { id: "mild", label: "Mild", labelFr: "Légère" },
          { id: "moderate", label: "Moderate", labelFr: "Modérée" },
          { id: "severe", label: "Severe", labelFr: "Sévère" },
        ],
      },
      {
        id: "flags",
        type: "multi",
        label: "Any of these symptoms?",
        labelFr: "Avez-vous l'un de ces symptômes ?",
        required: false,
        options: [
          { id: "chest_pain", label: "Chest pain", labelFr: "Douleur thoracique" },
          { id: "fever", label: "Fever", labelFr: "Fièvre" },
          { id: "wheeze", label: "Wheezing", labelFr: "Sifflements" },
          { id: "blood", label: "Blood in sputum", labelFr: "Sang dans les crachats" },
          { id: "none", label: "None", labelFr: "Aucun" },
        ],
      },
      {
        id: "duration_note",
        type: "text",
        label: "Anything else your doctor should know?",
        labelFr: "Autre chose que votre médecin devrait savoir ?",
        required: false,
      },
    ],
  },
  {
    id: "digestive-symptoms",
    title: "Digestive symptoms",
    titleFr: "Symptômes digestifs",
    description: "Clarify abdominal discomfort, appetite, and stool changes.",
    descriptionFr: "Précise les gênes abdominales, l'appétit et les changements de selles.",
    questions: [
      {
        id: "abdomen",
        type: "single",
        label: "Abdominal pain or discomfort?",
        labelFr: "Douleur ou gêne abdominale ?",
        required: true,
        options: [
          { id: "none", label: "None", labelFr: "Aucune" },
          { id: "upper", label: "Upper abdomen", labelFr: "Haut de l'abdomen" },
          { id: "lower", label: "Lower abdomen", labelFr: "Bas de l'abdomen" },
          { id: "general", label: "All over", labelFr: "Partout" },
        ],
      },
      {
        id: "appetite",
        type: "single",
        label: "How is your appetite?",
        labelFr: "Comment est votre appétit ?",
        required: true,
        options: [
          { id: "normal", label: "Normal", labelFr: "Normal" },
          { id: "reduced", label: "Reduced", labelFr: "Diminué" },
          { id: "none", label: "Almost none", labelFr: "Presque aucun" },
        ],
      },
      {
        id: "stool",
        type: "multi",
        label: "Any stool changes?",
        labelFr: "Changements de selles ?",
        required: false,
        options: [
          { id: "diarrhea", label: "Diarrhea", labelFr: "Diarrhée" },
          { id: "constipation", label: "Constipation", labelFr: "Constipation" },
          { id: "blood", label: "Blood in stool", labelFr: "Sang dans les selles" },
          { id: "none", label: "No change", labelFr: "Pas de changement" },
        ],
      },
      {
        id: "note",
        type: "text",
        label: "Describe what you notice most",
        labelFr: "Décrivez ce que vous remarquez le plus",
        required: false,
      },
    ],
  },
  {
    id: "med-side-effects",
    title: "Medication side effects",
    titleFr: "Effets indésirables des médicaments",
    description: "Check how current medicines are tolerated.",
    descriptionFr: "Vérifie comment les médicaments actuels sont tolérés.",
    questions: [
      {
        id: "taking_as_prescribed",
        type: "single",
        label: "Are you taking medicines as prescribed?",
        labelFr: "Prenez-vous les médicaments comme prescrit ?",
        required: true,
        options: [
          { id: "yes", label: "Yes", labelFr: "Oui" },
          { id: "mostly", label: "Mostly", labelFr: "Presque" },
          { id: "no", label: "No", labelFr: "Non" },
        ],
      },
      {
        id: "effects",
        type: "multi",
        label: "Any side effects?",
        labelFr: "Y a-t-il des effets indésirables ?",
        required: false,
        options: [
          { id: "nausea", label: "Nausea", labelFr: "Nausées" },
          { id: "rash", label: "Rash / itch", labelFr: "Éruption / démangeaisons" },
          { id: "drowsiness", label: "Drowsiness", labelFr: "Somnolence" },
          { id: "stomach", label: "Stomach upset", labelFr: "Maux d'estomac" },
          { id: "none", label: "None", labelFr: "Aucun" },
        ],
      },
      {
        id: "details",
        type: "text",
        label: "Describe the side effect or missed doses",
        labelFr: "Décrivez l'effet indésirable ou les doses manquées",
        required: false,
      },
    ],
  },
  {
    id: "visit-followup",
    title: "Visit follow-up",
    titleFr: "Suivi après consultation",
    description: "See how the patient feels after the last visit or treatment.",
    descriptionFr: "Voir comment le patient se sent après la dernière visite ou le traitement.",
    questions: [
      {
        id: "improvement",
        type: "single",
        label: "Compared with your last visit, how do you feel?",
        labelFr: "Par rapport à votre dernière visite, comment vous sentez-vous ?",
        required: true,
        options: [
          { id: "better", label: "Better", labelFr: "Mieux" },
          { id: "same", label: "About the same", labelFr: "À peu près pareil" },
          { id: "worse", label: "Worse", labelFr: "Moins bien" },
        ],
      },
      {
        id: "plan_followed",
        type: "single",
        label: "Were you able to follow the care plan?",
        labelFr: "Avez-vous pu suivre le plan de soins ?",
        required: true,
        options: [
          { id: "yes", label: "Yes", labelFr: "Oui" },
          { id: "partial", label: "Partly", labelFr: "En partie" },
          { id: "no", label: "No", labelFr: "Non" },
        ],
      },
      {
        id: "concern",
        type: "text",
        label: "What still concerns you most?",
        labelFr: "Qu'est-ce qui vous préoccupe encore le plus ?",
        required: false,
      },
    ],
  },
];

export function findSurveyTemplate(formId) {
  return surveyTemplates.find((item) => item.id === formId) || null;
}

export function publicSurveyTemplate(item) {
  return {
    id: item.id,
    title: item.title,
    titleFr: item.titleFr,
    description: item.description,
    descriptionFr: item.descriptionFr,
    questions: item.questions.map((question) => ({
      id: question.id,
      type: question.type,
      label: question.label,
      labelFr: question.labelFr,
      required: Boolean(question.required),
      min: question.min ?? null,
      max: question.max ?? null,
      options: Array.isArray(question.options)
        ? question.options.map((option) => ({
            id: option.id,
            label: option.label,
            labelFr: option.labelFr,
          }))
        : null,
    })),
  };
}

export function normalizeSurveyAnswers(template, rawAnswers) {
  const answers = rawAnswers && typeof rawAnswers === "object" ? rawAnswers : {};
  const normalized = {};
  for (const question of template.questions) {
    const value = answers[question.id];
    if (question.type === "multi") {
      const list = Array.isArray(value)
        ? value.map((item) => String(item)).filter(Boolean)
        : [];
      const allowed = new Set((question.options || []).map((item) => item.id));
      normalized[question.id] = list.filter((item) => allowed.has(item));
      if (question.required && normalized[question.id].length === 0) {
        return { error: `Answer required: ${question.label}` };
      }
      continue;
    }
    if (question.type === "scale") {
      const num = Number(value);
      const min = Number(question.min ?? 0);
      const max = Number(question.max ?? 10);
      if (question.required && (value === undefined || value === null || value === "")) {
        return { error: `Answer required: ${question.label}` };
      }
      if (value !== undefined && value !== null && value !== "") {
        if (!Number.isFinite(num) || num < min || num > max) {
          return { error: `Use a number from ${min} to ${max} for: ${question.label}` };
        }
        normalized[question.id] = num;
      } else {
        normalized[question.id] = null;
      }
      continue;
    }
    if (question.type === "single") {
      const choice = value == null ? "" : String(value);
      const allowed = new Set((question.options || []).map((item) => item.id));
      if (question.required && !choice) {
        return { error: `Answer required: ${question.label}` };
      }
      if (choice && !allowed.has(choice)) {
        return { error: `Invalid choice for: ${question.label}` };
      }
      normalized[question.id] = choice || null;
      continue;
    }
    const text = value == null ? "" : String(value).trim();
    if (question.required && !text) {
      return { error: `Answer required: ${question.label}` };
    }
    if (text.length > 1000) {
      return { error: `Keep answers under 1000 characters: ${question.label}` };
    }
    normalized[question.id] = text || null;
  }
  return { answers: normalized };
}

export function formatSurveyAnswerSummary(template, answers) {
  const lines = [];
  for (const question of template.questions) {
    const value = answers[question.id];
    let display = "Not answered";
    if (question.type === "multi" && Array.isArray(value)) {
      const labels = (question.options || [])
        .filter((option) => value.includes(option.id))
        .map((option) => option.label);
      display = labels.length ? labels.join(", ") : "None selected";
    } else if (question.type === "single") {
      const match = (question.options || []).find((option) => option.id === value);
      display = match?.label || (value ? String(value) : "Not answered");
    } else if (question.type === "scale") {
      display = value == null ? "Not answered" : String(value);
    } else if (value) {
      display = String(value);
    }
    lines.push(`${question.label}: ${display}`);
  }
  return lines.join("\n");
}


export function threadIdFor(patientPhone, clinicianId) {
  return `th-${patientPhone}-${clinicianId}`;
}
