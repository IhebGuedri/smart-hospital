export const LANGUAGE_KEY = "massar.language";
export const LANGUAGES = ["en", "fr", "ar"];
export const LOCALES = { en: "en-US", fr: "fr-FR", ar: "ar-TN" };

export function getLanguage() {
  const language = localStorage.getItem(LANGUAGE_KEY);
  return LANGUAGES.includes(language) ? language : "fr"; // interface en français
}
