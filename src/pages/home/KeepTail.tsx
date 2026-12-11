import { splitTextTail } from '../../text/line-tail';

// Text whose last words stay on one line, so no line ends with a word on its own (check:orphans).
export function KeepTail({ text, locale }: { text: string; locale: string }) {
  const { before, tail } = splitTextTail(text, locale);
  return <>{before}<span class="line-tail">{tail}</span></>;
}
