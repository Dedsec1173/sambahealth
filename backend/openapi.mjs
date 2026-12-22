const error = {
  type: "object",
  required: ["error"],
  properties: {
    error: { type: "string" },
    code: { type: "string" },
  },
};

const bearer = [{ bearerAuth: [] }];
const patient = [{ patientAuth: [] }];
const provider = [{ providerAuth: [] }];
const admin = [{ providerAuth: [] }];

const jsonBody = (schema) => ({
  required: true,
  content: { "application/json": { schema } },
});
const ok = (description = "Successful response", schema = { type: "object" }) => ({
  description,
  content: { "application/json": { schema } },
});
const errors = {
  400: { description: "Invalid request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  401: { description: "Authentication required", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  403: { description: "Not allowed", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  404: { description: "Not found", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  409: { description: "Conflict", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
  429: { description: "Rate limited", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
};

const idPath = (description) => ({
  get: {
    tags: ["Records"],
    summary: description,
    security: patient,
    parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
    responses: { 200: ok(), ...errors },
  },
});

export const OPENAPI_DOCUMENT = {
  openapi: "3.1.0",
  info: {
    title: "Samba Health API",
    version: "1.0.0",
    description:
      "Patient wallet, consent, care, billing, records and provider operations. " +
      "All patient data is scoped to the bearer session; responses are no-store unless explicitly marked otherwise.",
  },
  servers: [{ url: "/", description: "Same origin" }],
  tags: [
    { name: "Health" },
    { name: "Authentication" },
    { name: "Wallet" },
    { name: "Patient rights" },
    { name: "Consent" },
    { name: "Care" },
    { name: "Appointments" },
    { name: "Care network" },
    { name: "Messages" },
    { name: "Billing" },
    { name: "Records" },
    { name: "Providers" },
    { name: "Administration" },
    { name: "FHIR" },
  ],
  security: bearer,
  paths: {
    "/health": {
      get: { tags: ["Health"], summary: "Liveness probe", security: [], responses: { 200: ok() } },
    },
    "/health/ready": {
      get: { tags: ["Health"], summary: "Readiness probe", security: [], responses: { 200: ok(), 503: { description: "Store unavailable" } } },
    },
    "/health/details": {
      get: {
        tags: ["Health"],
        summary: "Operator diagnostics (requires HEALTH_TOKEN)",
        security: [{ healthToken: [] }],
        responses: { 200: ok(), 404: { description: "Hidden without a valid token" } },
      },
    },
    "/openapi.json": {
      get: { tags: ["Health"], summary: "This contract", security: [], responses: { 200: ok("OpenAPI 3.1 document") } },
    },
    "/v1/auth/register": {
      post: {
        tags: ["Authentication"],
        summary: "Register a patient",
        security: [],
        requestBody: jsonBody({ $ref: "#/components/schemas/RegisterRequest" }),
        responses: { 201: ok("Patient session"), ...errors },
      },
    },
    "/v1/auth/patient": {
      post: {
        tags: ["Authentication"],
        summary: "Sign in with phone/email/username and PIN",
        security: [],
        requestBody: jsonBody({ $ref: "#/components/schemas/LoginRequest" }),
        responses: { 200: ok("Patient session"), ...errors },
      },
    },
    "/v1/auth/provider/register": {
      post: {
        tags: ["Authentication"],
        summary: "Register a clinician",
        security: [],
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: { 201: ok("Provider session"), ...errors },
      },
    },
    "/v1/auth/provider": {
      post: {
        tags: ["Authentication"],
        summary: "Clinician sign in",
        security: [],
        requestBody: jsonBody({ $ref: "#/components/schemas/LoginRequest" }),
        responses: { 200: ok("Provider session"), ...errors },
      },
    },
    "/v1/auth/otp/request": {
      post: {
        tags: ["Authentication"],
        summary: "Send a one-time code",
        security: [],
        requestBody: jsonBody({ type: "object", properties: { identifier: { type: "string" }, channel: { type: "string" } } }),
        responses: { 200: ok("Code dispatched"), ...errors },
      },
    },
    "/v1/auth/otp/verify": {
      post: {
        tags: ["Authentication"],
        summary: "Verify a one-time code",
        security: [],
        requestBody: jsonBody({ type: "object", required: ["identifier", "code"], properties: { identifier: { type: "string" }, code: { type: "string" } } }),
        responses: { 200: ok("Session"), ...errors },
      },
    },
    "/v1/auth/logout": {
      post: { tags: ["Authentication"], summary: "Revoke the current session", security: bearer, responses: { 204: { description: "Signed out" }, ...errors } },
    },
    "/v1/auth/sessions/revoke-all": {
      post: { tags: ["Authentication"], summary: "Revoke every session for the account", security: bearer, responses: { 200: ok(), ...errors } },
    },
    "/v1/wallet": {
      get: { tags: ["Wallet"], summary: "Full patient wallet", security: patient, responses: { 200: ok("Wallet"), ...errors } },
    },
    "/v1/wallet/summary": {
      get: { tags: ["Wallet"], summary: "Dashboard-safe wallet summary", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/wallet/care-team": {
      get: { tags: ["Care"], summary: "Patient care team", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/patient/export": {
      get: {
        tags: ["Patient rights"],
        summary: "Machine- or human-readable patient export",
        security: patient,
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["json", "text"] } }],
        responses: { 200: ok("Export download"), ...errors },
      },
    },
    "/v1/patient/audit": {
      get: { tags: ["Patient rights"], summary: "Audit log and chain verification", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/patient/account": {
      delete: {
        tags: ["Patient rights"],
        summary: "Delete the patient account",
        security: patient,
        requestBody: jsonBody({ type: "object", required: ["confirm"], properties: { confirm: { type: "string", const: "DELETE" } } }),
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/patient/profile": {
      put: { tags: ["Wallet"], summary: "Update patient profile", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/patient/language": {
      put: {
        tags: ["Wallet"],
        summary: "Set preferred language",
        security: patient,
        requestBody: jsonBody({ type: "object", required: ["language"], properties: { language: { type: "string", enum: ["en", "fr"] } } }),
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/patient/notification-preferences": {
      get: { tags: ["Wallet"], summary: "Notification preferences", security: patient, responses: { 200: ok(), ...errors } },
      put: { tags: ["Wallet"], summary: "Update notification preferences", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/patient/push-tokens": {
      get: { tags: ["Wallet"], summary: "Registered push tokens", security: patient, responses: { 200: ok(), ...errors } },
      post: { tags: ["Wallet"], summary: "Register a push token", security: patient, requestBody: jsonBody({ type: "object", required: ["token"], properties: { token: { type: "string" } } }), responses: { 200: ok(), ...errors } },
      delete: { tags: ["Wallet"], summary: "Remove a push token", security: patient, requestBody: jsonBody({ type: "object", required: ["token"], properties: { token: { type: "string" } } }), responses: { 204: { description: "Removed" }, ...errors } },
    },
    "/v1/consents": {
      get: { tags: ["Consent"], summary: "List the patient's consent grants", security: patient, responses: { 200: ok(), ...errors } },
      post: {
        tags: ["Consent"],
        summary: "Create a consent grant",
        security: patient,
        requestBody: jsonBody({ type: "object", required: ["clinicianId"], properties: { clinicianId: { type: "string" }, scope: { type: "string" }, expiresAt: { type: "string", format: "date-time" } } }),
        responses: { 201: ok("Consent grant"), ...errors },
      },
    },
    "/v1/consents/{id}": {
      delete: { tags: ["Consent"], summary: "Revoke a grant", security: patient, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/consents/{id}/revoke": {
      post: { tags: ["Consent"], summary: "Revoke a grant", security: patient, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/consents/{id}/renew": {
      post: { tags: ["Consent"], summary: "Renew a grant", security: patient, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/care/facilities": {
      get: { tags: ["Care"], summary: "Public facility directory", security: [], responses: { 200: ok() } },
    },
    "/v1/labs/exams": {
      get: { tags: ["Care network"], summary: "Search the laboratory exam catalog (FR/EN names and aliases)", security: [], parameters: [{ name: "q", in: "query", schema: { type: "string" } }], responses: { 200: ok() } },
    },
    "/v1/labs/directory": {
      get: { tags: ["Care network"], summary: "Laboratories that do the given exams, nearest first", security: [], parameters: ["exams", "q", "lat", "lng", "city", "lang", "limit"].map((name) => ({ name, in: "query", schema: { type: "string" } })), responses: { 200: ok() } },
    },
    "/v1/labs/directory/{id}": {
      get: { tags: ["Care network"], summary: "One laboratory with its exams, prices and distance", security: [], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/labs/directory/{id}/slots": {
      get: { tags: ["Care network"], summary: "Free sample-collection slots on one day", security: [], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }, { name: "date", in: "query", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/patient/lab-orders": {
      get: { tags: ["Care network"], summary: "Tests the patient's doctors ordered, with exams and booking status", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/lab-bookings": {
      get: { tags: ["Care network"], summary: "The patient's laboratory bookings", security: patient, responses: { 200: ok(), ...errors } },
      post: { tags: ["Care network"], summary: "Book a sample collection at a laboratory", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/lab-bookings/{id}/cancel": {
      post: { tags: ["Care network"], summary: "Cancel a laboratory booking", security: patient, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/lab-reports/{id}": {
      get: { tags: ["Care network"], summary: "Download a PDF lab report (patient, issuing lab or linked doctor)", security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "PDF", content: { "application/pdf": { schema: { type: "string", format: "binary" } } } }, ...errors } },
    },
    "/v1/pharmacies": {
      get: { tags: ["Care network"], summary: "Pharmacies near the patient with stock of one medicine", security: [], parameters: ["medication", "lat", "lng", "city", "limit"].map((name) => ({ name, in: "query", schema: { type: "string" } })), responses: { 200: ok() } },
    },
    "/v1/medications/lookup": {
      get: { tags: ["Care network"], summary: "Look a medicine up in the reference catalog (never an error for unknown names)", security: [], parameters: [{ name: "q", in: "query", schema: { type: "string" } }], responses: { 200: ok() } },
    },
    "/v1/reminders": {
      get: { tags: ["Care network"], summary: "The patient's active personal reminders", security: patient, responses: { 200: ok(), ...errors } },
      post: { tags: ["Care network"], summary: "Create a personal reminder (daily or once)", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/reminders/{id}": {
      delete: { tags: ["Care network"], summary: "Delete a personal reminder", security: patient, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/appointments/{id}/respond": {
      post: { tags: ["Appointments"], summary: "Answer a visit reminder: confirm attendance or propose another time", security: patient, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/appointments/{id}/negotiate": {
      post: { tags: ["Appointments"], summary: "Propose, accept, confirm or decline a visit time", security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/appointments/{id}/cancel": {
      post: { tags: ["Appointments"], summary: "Cancel an open or confirmed visit", security: bearer, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/companion/nudges": {
      get: { tags: ["Care network"], summary: "Proactive cards for the companion screen", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/lab-workspace/profile": {
      get: { tags: ["Care network"], summary: "Laboratory profile, hours and exam catalog", security: provider, responses: { 200: ok(), ...errors } },
      put: { tags: ["Care network"], summary: "Update and publish the laboratory profile", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/lab-workspace/bookings": {
      get: { tags: ["Care network"], summary: "The laboratory's booking queue", security: provider, parameters: [{ name: "status", in: "query", schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
    },
    "/v1/lab-workspace/bookings/{id}/{action}": {
      post: { tags: ["Care network"], summary: "Confirm, decline, mark sample received, or post the result (values and optional PDF)", security: provider, parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }, { name: "action", in: "path", required: true, schema: { type: "string", enum: ["confirm", "decline", "sample", "result"] } }], requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/pharmacist/profile": {
      get: { tags: ["Care network"], summary: "Pharmacy profile and stock", security: provider, responses: { 200: ok(), ...errors } },
      put: { tags: ["Care network"], summary: "Update and publish the pharmacy profile and stock", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/clinicians": {
      get: { tags: ["Care"], summary: "Search public clinician directory", security: [], parameters: [{ name: "q", in: "query", schema: { type: "string" } }], responses: { 200: ok() } },
    },
    "/v1/appointments": {
      get: { tags: ["Appointments"], summary: "List the patient's appointments", security: patient, parameters: [{ name: "status", in: "query", schema: { type: "string" } }], responses: { 200: ok(), ...errors } },
      post: { tags: ["Appointments"], summary: "Book an appointment", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/messages/threads": {
      get: { tags: ["Messages"], summary: "List message threads", security: bearer, responses: { 200: ok(), ...errors } },
    },
    "/v1/messages": {
      post: { tags: ["Messages"], summary: "Send a message", security: bearer, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/messages/surveys": {
      post: { tags: ["Messages"], summary: "Send a structured survey", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/billing/summary": {
      get: { tags: ["Billing"], summary: "Billing summary", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/billing/pay": {
      post: { tags: ["Billing"], summary: "Record a payment", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/billing/preferences": {
      put: { tags: ["Billing"], summary: "Update billing preferences", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/refills": {
      get: { tags: ["Records"], summary: "List refill requests", security: bearer, responses: { 200: ok(), ...errors } },
      post: { tags: ["Records"], summary: "Request a refill", security: patient, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/clinicians/{id}": idPath("Public clinician profile"),
    "/v1/labs": {
      post: { tags: ["Records"], summary: "Create a lab order", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/visits": {
      post: { tags: ["Records"], summary: "Record a visit", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/visits/{id}": {
      patch: {
        tags: ["Records"],
        summary: "Edit a visit note (author only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: { 200: ok(), ...errors },
      },
      delete: {
        tags: ["Records"],
        summary: "Delete a visit note (author only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/prescriptions": {
      post: { tags: ["Records"], summary: "Create a prescription", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/prescriptions/{id}": {
      patch: {
        tags: ["Records"],
        summary: "Edit a prescription (author only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: { 200: ok(), ...errors },
      },
      delete: {
        tags: ["Records"],
        summary: "Delete a prescription (author only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/prescriptions/{id}/stop": {
      post: {
        tags: ["Records"],
        summary: "Stop a prescription course (author only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/ledger": {
      get: { tags: ["Records"], summary: "Patient ledger", security: patient, responses: { 200: ok(), ...errors } },
    },
    "/v1/provider/me": {
      get: { tags: ["Providers"], summary: "Current clinician profile", security: provider, responses: { 200: ok(), ...errors } },
    },
    "/v1/provider/availability": {
      get: { tags: ["Providers"], summary: "Weekly availability", security: provider, responses: { 200: ok(), ...errors } },
      put: { tags: ["Providers"], summary: "Update availability", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/provider/overview": {
      get: { tags: ["Providers"], summary: "Provider dashboard", security: provider, responses: { 200: ok(), ...errors } },
    },
    "/v1/provider/access": {
      get: { tags: ["Providers"], summary: "Consent grants visible to the clinician", security: provider, responses: { 200: ok(), ...errors } },
    },
    "/v1/provider/lab-orders": {
      get: { tags: ["Providers"], summary: "Lab orders", security: provider, responses: { 200: ok(), ...errors } },
      post: { tags: ["Providers"], summary: "Create a lab order", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/provider/referrals": {
      get: { tags: ["Providers"], summary: "Referrals", security: provider, responses: { 200: ok(), ...errors } },
      post: { tags: ["Providers"], summary: "Create a referral", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 201: ok(), ...errors } },
    },
    "/v1/provider/referrals/{id}/withdraw": {
      post: {
        tags: ["Providers"],
        summary: "Withdraw a pending referral (sender only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/provider/referrals/{id}/close": {
      post: {
        tags: ["Providers"],
        summary: "Close an accepted referral (sender only)",
        security: provider,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok(), ...errors },
      },
    },
    "/v1/care/patients": {
      get: { tags: ["Care"], summary: "Patients linked to the clinician", security: provider, responses: { 200: ok(), ...errors } },
    },
    "/v1/care/certify": {
      post: { tags: ["Care"], summary: "Certify a patient record field", security: provider, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/care/link": {
      post: { tags: ["Consent"], summary: "Redeem a consent share code", security: provider, requestBody: jsonBody({ type: "object", required: ["code"], properties: { code: { type: "string" } } }), responses: { 200: ok(), ...errors } },
    },
    "/v1/admin/legal-holds": {
      get: { tags: ["Administration"], summary: "List legal holds", security: admin, responses: { 200: ok(), ...errors } },
      post: { tags: ["Administration"], summary: "Place or release a legal hold", security: admin, requestBody: jsonBody({ type: "object", additionalProperties: true }), responses: { 200: ok(), ...errors } },
    },
    "/v1/admin/audit/verify": {
      get: { tags: ["Administration"], summary: "Verify every audit chain", security: admin, responses: { 200: ok(), ...errors } },
    },
    "/v1/admin/ops": {
      get: { tags: ["Administration"], summary: "Cross-wallet operations snapshot", security: admin, responses: { 200: ok(), ...errors } },
    },
    "/v1/admin/retention/sweep": {
      post: { tags: ["Administration"], summary: "Run retention anonymisation", security: admin, responses: { 200: ok(), ...errors } },
    },
    "/fhir/Patient": {
      get: { tags: ["FHIR"], summary: "FHIR Patient resource", security: bearer, responses: { 200: ok("FHIR resource"), ...errors } },
    },
    "/fhir/Encounter": {
      get: { tags: ["FHIR"], summary: "FHIR Encounter collection", security: bearer, responses: { 200: ok("FHIR Bundle"), ...errors } },
    },
    "/fhir/MedicationRequest": {
      get: { tags: ["FHIR"], summary: "FHIR MedicationRequest collection", security: bearer, responses: { 200: ok("FHIR Bundle"), ...errors } },
    },
    "/fhir/Observation": {
      get: { tags: ["FHIR"], summary: "FHIR Observation collection", security: bearer, responses: { 200: ok("FHIR Bundle"), ...errors } },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "opaque" },
      patientAuth: { type: "http", scheme: "bearer", description: "Patient session token" },
      providerAuth: { type: "http", scheme: "bearer", description: "Clinician session token" },
      healthToken: { type: "http", scheme: "bearer", description: "HEALTH_TOKEN for diagnostics only" },
    },
    schemas: {
      Error: error,
      LoginRequest: {
        type: "object",
        required: ["identifier", "pin"],
        properties: {
          identifier: { type: "string", description: "Phone, email or username" },
          pin: { type: "string", minLength: 4, maxLength: 12 },
        },
      },
      RegisterRequest: {
        type: "object",
        required: ["fullName", "username", "email", "phone", "pin", "birthDate", "city", "bloodType", "emergencyContactName", "emergencyContactPhone"],
        properties: {
          fullName: { type: "string" },
          username: { type: "string" },
          email: { type: "string", format: "email" },
          phone: { type: "string" },
          pin: { type: "string", minLength: 4, maxLength: 12 },
          birthDate: { type: "string", format: "date" },
          city: { type: "string" },
          bloodType: { type: "string" },
          emergencyContactName: { type: "string" },
          emergencyContactPhone: { type: "string" },
        },
      },
    },
  },
};
