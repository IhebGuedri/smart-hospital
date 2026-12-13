import { getLanguage } from "@/lib/preferences";

const messages = {
  AUTH_INVALID_CIN: {
    en: "No patient record matches this ID card number.",
    fr: "Aucun dossier patient ne correspond à ce numéro de CIN.",
    ar: "لا يوجد ملف مريض بهذا الرقم.",
  },
  AUTH_REQUIRED: {
    en: "Please log in to continue.",
    fr: "Connectez-vous pour continuer.",
    ar: "يرجى تسجيل الدخول للمتابعة.",
  },
  AUTH_ACCESS_DENIED: {
    en: "You do not have access to this action.",
    fr: "Vous n'avez pas accès à cette action.",
    ar: "ليس لديك صلاحية لتنفيذ هذا الإجراء.",
  },
  AUTH_INVALID_CREDENTIALS: {
    en: "Email or password is incorrect.",
    fr: "L'email ou le mot de passe est incorrect.",
    ar: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  },
  AUTH_USER_NOT_FOUND: {
    en: "Account not found.",
    fr: "Compte introuvable.",
    ar: "الحساب غير موجود.",
  },
  AUTH_REFRESH_TOKEN_REQUIRED: {
    en: "Session expired. Please log in again.",
    fr: "Session expirée. Reconnectez-vous.",
    ar: "انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.",
  },
  AUTH_INVALID_TOKEN_TYPE: {
    en: "Invalid session token.",
    fr: "Jeton de session invalide.",
    ar: "رمز الجلسة غير صالح.",
  },
  AUTH_INVALID_REFRESH_TOKEN: {
    en: "Session expired. Please log in again.",
    fr: "Session expirée. Reconnectez-vous.",
    ar: "انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.",
  },
  AUTH_INVALID_CLIENT_TYPE: {
    en: "This login source is not supported.",
    fr: "Cette source de connexion n'est pas prise en charge.",
    ar: "مصدر تسجيل الدخول هذا غير مدعوم.",
  },
  AUTH_MOBILE_LOGIN_REQUIRES_LIVREUR: {
    en: "Mobile login is only available to delivery users.",
    fr: "La connexion mobile est réservée aux livreurs.",
    ar: "تسجيل الدخول عبر الهاتف مخصص للموزعين فقط.",
  },
  AUTH_WEB_LOGIN_REJECTS_LIVREUR: {
    en: "Delivery users must use the mobile app.",
    fr: "Les livreurs doivent utiliser l'application mobile.",
    ar: "يجب على الموزعين استخدام تطبيق الهاتف.",
  },
  USER_NOT_FOUND: {
    en: "User not found.",
    fr: "Utilisateur introuvable.",
    ar: "المستخدم غير موجود.",
  },
  USER_EMAIL_EXISTS: {
    en: "Email is already in use.",
    fr: "Cet email est déjà utilisé.",
    ar: "البريد الإلكتروني مستخدم بالفعل.",
  },
  USER_NOT_LIVREUR: {
    en: "Selected user is not a delivery user.",
    fr: "L'utilisateur sélectionné n'est pas un livreur.",
    ar: "المستخدم المحدد ليس موزعا.",
  },
  VALIDATION_REQUIRED: {
    en: "Required field is missing.",
    fr: "Un champ obligatoire est manquant.",
    ar: "حقل مطلوب مفقود.",
  },
  VALIDATION_EMAIL_INVALID: {
    en: "Enter a valid email address.",
    fr: "Saisissez une adresse email valide.",
    ar: "أدخل بريدا إلكترونيا صالحا.",
  },
  VALIDATION_NAME_INVALID: {
    en: "Enter a valid name.",
    fr: "Saisissez un nom valide.",
    ar: "أدخل اسما صالحا.",
  },
  VALIDATION_PHONE_INVALID: {
    en: "Enter a valid phone number.",
    fr: "Saisissez un numéro de téléphone valide.",
    ar: "أدخل رقم هاتف صالحا.",
  }
};

// Messages bruts de Spring Security ramenés à un code connu
const ALIASES = {
  "Bad credentials": "AUTH_INVALID_CREDENTIALS",
  "User not found": "AUTH_INVALID_CREDENTIALS",
  "Access Denied": "AUTH_ACCESS_DENIED",
  "Invalid CIN": "AUTH_INVALID_CIN",
};

const FALLBACK = {
  en: "Something went wrong. Please try again.",
  fr: "Une erreur est survenue. Veuillez réessayer.",
  ar: "حدث خطأ. يرجى المحاولة مرة أخرى.",
};

/**
 * Message à afficher pour une erreur du serveur : traduction d'un code connu, sinon le texte du serveur
 * s'il est déjà lisible (ex. « Rendez-vous introuvable »), sinon un message générique. Ne lève jamais.
 */
export function backendErrorMessage(code) {
  const lang = getLanguage();
  const key = ALIASES[code] ?? code;
  const known = messages[key]?.[lang] ?? messages[key]?.fr;
  if (known) return known;
  if (typeof code === "string" && code.trim() && !/^[A-Z0-9_]+$/.test(code)) return code;
  return (messages.INTERNAL_ERROR ?? FALLBACK)[lang] ?? FALLBACK.fr;
}
