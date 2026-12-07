export interface DocumentFrontmatter {
  readonly id: string;
  readonly number: string;
  readonly title: string;
}

export function removeFrontmatter(source: string): { frontmatter: DocumentFrontmatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/u.exec(source);
  if (match === null) throw new Error('Document is missing YAML frontmatter.');
  const fields = new Map<string, string>();
  for (const line of match[1].split(/\r?\n/u)) {
    const field = /^([a-z]+):\s*"?([^"\n]+)"?$/u.exec(line);
    if (field !== null) fields.set(field[1], field[2]);
  }
  const id = fields.get('id');
  const number = fields.get('number');
  const title = fields.get('title');
  if (id === undefined || number === undefined || title === undefined) {
    throw new Error('Document frontmatter must include id, number, and title.');
  }
  return { frontmatter: { id, number, title }, body: match[2] };
}
