/** Replace {{field}} tokens with values from a data row. */
export function resolveTemplate(
  template: string,
  data: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    return data[key] ?? ''
  })
}
