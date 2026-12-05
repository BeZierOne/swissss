import type { ContentRole, TypeStyle } from './schema';

/** Роли текста/хрома полосы (кроме image). */
export const TEXT_STYLE_ROLES = [
  'kicker',
  'heading',
  'subheading',
  'lead',
  'body',
  'caption',
  'quote',
  'fact',
  'credit',
  'footnote',
  'runningHeader',
  'folio',
] as const;

export type TextStyleRole = (typeof TEXT_STYLE_ROLES)[number];

/** Роли с «шрифтом заголовков». */
export const HEADING_FONT_ROLES: TextStyleRole[] = [
  'kicker',
  'heading',
  'subheading',
  'quote',
  'fact',
];

/** Роли с «шрифтом текста». */
export const BODY_FONT_ROLES: TextStyleRole[] = [
  'body',
  'lead',
  'caption',
  'credit',
  'footnote',
  'runningHeader',
  'folio',
];

export const ROLE_LABELS_RU: Record<ContentRole, string> = {
  kicker: 'Надзаголовок / рубрика',
  heading: 'Заголовок',
  subheading: 'Подзаголовок',
  lead: 'Лид',
  body: 'Основной текст',
  image: 'Изображение',
  caption: 'Подпись к фото',
  quote: 'Выносная цитата',
  fact: 'Фактоид',
  credit: 'Кредит',
  footnote: 'Сноска',
  runningHeader: 'Колонтитул',
  folio: 'Номер страницы',
};

export const ROLE_LAYER_PREFIX_RU: Record<ContentRole | 'image', string> = {
  kicker: 'надзаголовок',
  heading: 'заголовок',
  subheading: 'подзаголовок',
  lead: 'лид',
  body: 'текст',
  image: 'изображение',
  caption: 'подпись',
  quote: 'цитата',
  fact: 'фактоид',
  credit: 'кредит',
  footnote: 'сноска',
  runningHeader: 'колонтитул',
  folio: 'folio',
};

export function createDefaultTypeStyles(): Record<TextStyleRole, TypeStyle> {
  return {
    kicker: {
      family: 'PT Sans',
      style: 'Regular',
      size: 8,
      lineHeight: 10,
      tracking: 1.2,
      align: 'left',
    },
    heading: {
      family: 'PT Sans',
      style: 'Bold',
      size: 22,
      lineHeight: 26,
      tracking: -0.2,
      align: 'left',
    },
    subheading: {
      family: 'PT Sans',
      style: 'Regular',
      size: 12,
      lineHeight: 16,
      tracking: 0,
      align: 'left',
    },
    lead: {
      family: 'PT Sans',
      style: 'Regular',
      size: 12,
      lineHeight: 16,
      tracking: 0,
      align: 'left',
    },
    body: {
      family: 'PT Sans',
      style: 'Regular',
      size: 10,
      lineHeight: 14,
      tracking: 0,
      align: 'justify',
    },
    caption: {
      family: 'PT Sans',
      style: 'Regular',
      size: 8,
      lineHeight: 11,
      tracking: 0.1,
      align: 'left',
    },
    quote: {
      family: 'PT Sans',
      style: 'Italic',
      size: 14,
      lineHeight: 18,
      tracking: 0,
      align: 'left',
    },
    fact: {
      family: 'PT Sans',
      style: 'Bold',
      size: 18,
      lineHeight: 22,
      tracking: -0.1,
      align: 'left',
    },
    credit: {
      family: 'PT Sans',
      style: 'Regular',
      size: 7,
      lineHeight: 9,
      tracking: 0.2,
      align: 'left',
    },
    footnote: {
      family: 'PT Sans',
      style: 'Regular',
      size: 7,
      lineHeight: 9,
      tracking: 0,
      align: 'left',
    },
    runningHeader: {
      family: 'PT Sans',
      style: 'Regular',
      size: 8,
      lineHeight: 10,
      tracking: 0.4,
      align: 'left',
    },
    folio: {
      family: 'PT Sans',
      style: 'Regular',
      size: 9,
      lineHeight: 11,
      tracking: 0,
      align: 'center',
    },
  };
}

export function isTextStyleRole(role: string): role is TextStyleRole {
  return (TEXT_STYLE_ROLES as readonly string[]).includes(role);
}
