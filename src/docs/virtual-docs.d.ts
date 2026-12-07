declare module 'virtual:zerosats-docs/index' {
  interface DocumentChapterIndexEntry {
    readonly id: string;
    readonly number: string;
    readonly title: string;
  }

  type DocumentLocale = 'en' | 'zh-CN' | 'zh-TW' | 'ja' | 'ko' | 'vi';
  type DocumentChapterIndex = Readonly<Record<DocumentLocale, readonly DocumentChapterIndexEntry[]>>;

  export const chapterIndex: DocumentChapterIndex;
  const index: DocumentChapterIndex;
  export default index;
}

declare module 'virtual:zerosats-docs/*' {
  interface VirtualDocumentMetadata {
    readonly documentId: string;
    readonly chapterNumber: number;
    readonly ruleVersion: string;
    readonly updatedDate: string;
  }

  interface VirtualDocument {
    readonly html: string;
    readonly metadata: VirtualDocumentMetadata;
  }

  export const html: string;
  export const metadata: VirtualDocumentMetadata;
  const document: VirtualDocument;
  export default document;
}
