import type { DocumentLocale } from './document-formatting';

// The fixed words the document renderer writes itself, per locale; the chapters' prose comes from content/docs.
export interface DocumentLocaleStrings {
  readonly constantsTitle: string;
  readonly glossaryTitle: string;
  readonly constantLabel: string;
  readonly valueLabel: string;
  readonly anchorLabel: string;
  readonly referenceTitle: string;
  readonly notAnnounced: string;
  readonly callouts: Readonly<{ NOTE: string; WARNING: string; EXAMPLE: string }>;
}

export const DOCUMENT_LOCALE_STRINGS: Readonly<Record<DocumentLocale, DocumentLocaleStrings>> = Object.freeze({
  en: {
    constantsTitle: '9.1 Constants',
    glossaryTitle: '9.2 Glossary',
    constantLabel: 'Constant',
    valueLabel: 'Value',
    anchorLabel: 'Copy link to this section',
    referenceTitle: 'Constants and glossary',
    notAnnounced: 'not announced',
    callouts: { NOTE: 'Note', WARNING: 'Warning', EXAMPLE: 'Example' },
  },
  'zh-CN': {
    constantsTitle: '9.1 常量',
    glossaryTitle: '9.2 术语表',
    constantLabel: '常量',
    valueLabel: '数值',
    anchorLabel: '复制本节链接',
    referenceTitle: '常量表与术语表',
    notAnnounced: '尚未公布',
    callouts: { NOTE: '说明', WARNING: '警告', EXAMPLE: '示例' },
  },
  'zh-TW': {
    constantsTitle: '9.1 常數',
    glossaryTitle: '9.2 術語表',
    constantLabel: '常數',
    valueLabel: '數值',
    anchorLabel: '複製本節連結',
    referenceTitle: '參考',
    notAnnounced: '尚未公布',
    callouts: { NOTE: '說明', WARNING: '警告', EXAMPLE: '範例' },
  },
  ja: {
    constantsTitle: '9.1 定数',
    glossaryTitle: '9.2 用語集',
    constantLabel: '定数',
    valueLabel: '値',
    anchorLabel: 'この節へのリンクをコピー',
    referenceTitle: 'リファレンス',
    notAnnounced: '未発表',
    callouts: { NOTE: '注記', WARNING: '警告', EXAMPLE: '例' },
  },
  ko: {
    constantsTitle: '9.1 상수',
    glossaryTitle: '9.2 용어집',
    constantLabel: '상수',
    valueLabel: '값',
    anchorLabel: '이 절의 링크 복사',
    referenceTitle: '참고',
    notAnnounced: '미공개',
    callouts: { NOTE: '참고', WARNING: '경고', EXAMPLE: '예시' },
  },
  vi: {
    constantsTitle: '9.1 Hằng số',
    glossaryTitle: '9.2 Thuật ngữ',
    constantLabel: 'Hằng số',
    valueLabel: 'Giá trị',
    anchorLabel: 'Sao chép liên kết đến mục này',
    referenceTitle: 'Tham chiếu',
    notAnnounced: 'chưa công bố',
    callouts: { NOTE: 'Ghi chú', WARNING: 'Cảnh báo', EXAMPLE: 'Ví dụ' },
  },
});
