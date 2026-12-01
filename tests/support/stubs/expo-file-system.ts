export const Paths = { document: '/documents', cache: '/cache' };
export class File {
  readonly uri: string;
  constructor(...parts: unknown[]) { this.uri = parts.map(String).join('/'); }
  get exists() { return false; }
}
