/** Recognizes permitted plist XML prologue and element token syntax. */
// Only these four, letter by letter: no other DTD and no internal subset, which could declare entities.
const PLIST_DOCTYPES = ["-//Apple//DTD PLIST 1.0//EN", "-//Apple Computer//DTD PLIST 1.0//EN"].flatMap((name) =>
  ["http", "https"].map((scheme) => `<!DOCTYPE plist PUBLIC "${name}" "${scheme}://www.apple.com/DTDs/PropertyList-1.0.dtd">`));
const XML_DECLARATION = /^<\?xml\s+version=(?:"1\.0"|'1\.0')(?:\s+encoding=(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8'))?(?:\s+standalone=(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>/u;

export function isIgnoredXmlToken(token: string): boolean {
  return token.startsWith("<!--") || token.startsWith("<![CDATA[");
}

export function isXmlDeclaration(token: string): boolean {
  return XML_DECLARATION.test(token);
}

export function isPlistDoctype(token: string): boolean {
  return PLIST_DOCTYPES.includes(token);
}

export function xmlElement(token: string): { name: string; closes: boolean; selfClosing: boolean } | undefined {
  const match = /^<\s*(\/)?\s*([A-Za-z][A-Za-z0-9._:-]*)(?:\s+[^<>]*)?\s*(\/)?\s*>$/u.exec(token);
  if (match === null) return undefined;
  return { name: match[2]!, closes: match[1] === "/", selfClosing: match[3] === "/" };
}

export function withoutPlistDoctype(text: string): string {
  return PLIST_DOCTYPES.reduce((rest, doctype) => rest.replace(doctype, ""), text);
}
