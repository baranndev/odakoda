/**
 * Herkese açık oda adları için basit küfür/argo filtresi.
 * Metin sadeleştirilir (Türkçe harfler, rakamla yazılan harfler, tekrar eden harfler),
 * sonra kelime kelime bakılır. Noktasız "ı" korunur: "sıkıntı", "sıkıştım" gibi kelimeler engellenmez.
 * Kelimeler içinde arama yapılmaz: "bisiklet", "müsiki", "seksen"
 * gibi masum kelimeler yanlışlıkla engellenmesin diye yalnızca kelime başı ve tam eşleşme kullanılır.
 */

const MAP: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "€": "e",
};

/** Bu köklerle BAŞLAYAN kelimeler engellenir */
const PREFIXES = [
  "orospu", "orosbu", "oruspu", "orsbu", "yarrak", "yarak", "dalyarak", "amcik", "amcuk", "aminakoy", "aminako",
  "aminkoy", "amina", "amına", "amınako", "amcık", "sikis", "siktir", "sikim", "sikik", "siker", "sikey", "sikt", "sokuyim", "sokayim",
  "gotveren", "gotlek", "gotunu", "pezevenk", "pezo", "kahpe", "kaltak", "fahise", "ibne", "yavsak", "serefsiz",
  "pust", "gavat", "kerhane", "porno", "fuck", "bitch", "whore",
];

/** Yalnızca TAM olarak bu olan kelimeler engellenir (kısa olduklarından kelime başı eşleşmesi tehlikeli) */
const EXACT = new Set(["amk", "aq", "mk", "oc", "pic", "sg", "sik", "amq", "seks", "sex", "porn", "shit", "nsfw", "penis", "vajina"]);

export function normalizeForFilter(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .normalize("NFC")
    .split("")
    .map((ch) => MAP[ch] ?? ch)
    .join("")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/(.)\1+/g, "$1"); // "siiiktir" -> "siktir"
}

/** Uygunsuz bir kelime bulursa true döner. */
export function hasProfanity(text: string) {
  const norm = normalizeForFilter(text);
  const words = norm.split(/[^a-zı]+/).filter(Boolean);
  // Harfleri boşlukla ya da noktayla ayırarak yazılanları da yakala ("s.i.k.t.i.r")
  const spaced = words.length > 2 && words.every((w) => w.length === 1) ? [words.join("")] : [];
  return [...words, ...spaced].some((w) => EXACT.has(w) || PREFIXES.some((p) => w.startsWith(p)));
}
