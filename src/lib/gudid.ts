/**
 * FDA GUDID lookup via openFDA device API (public, no key required for basic use).
 * https://open.fda.gov/apis/device/udi/
 */

export type GudidHit = {
  di: string
  brandName: string
  company: string
  versionModel: string
  deviceDescription: string
}

export async function searchGudid(query: string): Promise<GudidHit[]> {
  const q = query.trim()
  if (q.length < 3) throw new Error('Enter at least 3 characters (DI / brand / company)')

  const isDigits = /^\d{8,14}$/.test(q)
  const search = isDigits
    ? `identifiers.id_value:"${q}"`
    : `brand_name:"${q}"+company_name:"${q}"`

  const url =
    `https://api.fda.gov/device/udi.json?search=${encodeURIComponent(search)}&limit=10`

  const res = await fetch(url)
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`openFDA HTTP ${res.status}`)
  const json = (await res.json()) as {
    results?: Array<Record<string, unknown>>
  }
  const results = json.results ?? []
  return results.map((r) => {
    const ids = (r.identifiers as Array<{ id_value?: string }> | undefined) ?? []
    const di =
      ids.find((i) => i.id_value)?.id_value ??
      String(r.primary_di ?? '')
    return {
      di,
      brandName: String(r.brand_name ?? ''),
      company: String(r.company_name ?? ''),
      versionModel: String(r.version_or_model_number ?? ''),
      deviceDescription: String(r.device_description ?? '').slice(0, 200),
    }
  })
}
