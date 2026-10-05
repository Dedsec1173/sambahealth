import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import fr from "./locales/fr.json";

const STORAGE_KEY = "samba.provider.locale";

function resolveInitialLng() {
  if (typeof window === "undefined") return "en";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === "fr" || saved === "en") return saved;
  const browser = window.navigator.language?.toLowerCase() || "en";
  return browser.startsWith("fr") ? "fr" : "en";
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    fr: { translation: fr },
  },
  lng: resolveInitialLng(),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export function setAppLanguage(lng: "en" | "fr") {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, lng);
  }
  return i18n.changeLanguage(lng);
}

export function toggleAppLanguage() {
  const next = i18n.language?.startsWith("fr") ? "en" : "fr";
  return setAppLanguage(next);
}

export default i18n;
