import type { Language } from "../types.ts";

/**
 * 双语取词。
 *
 * 刻意不引入 i18n 框架：文案就在使用处内联，改文案时不必在多个文件间跳转，
 * 代价是同一句文案在多处出现时需要一起改。
 */
export function createTranslator(language: Language) {
  return (zh: string, en: string) => (language === "zh" ? zh : en);
}

export type Translator = ReturnType<typeof createTranslator>;
