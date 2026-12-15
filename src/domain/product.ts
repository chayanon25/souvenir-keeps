export interface ProductFacts {
  price: number | null
  unitCost: number | null
  supplier: string | null
}

/** Fields the owner can fill in later; category and name are always required up front. */
export function missingFields(p: ProductFacts): (keyof ProductFacts)[] {
  return (['price', 'unitCost', 'supplier'] as const).filter((k) => p[k] === null)
}

export function completenessOf(p: ProductFacts): 'minimal' | 'partial' | 'complete' {
  const missing = missingFields(p).length
  return missing === 0 ? 'complete' : missing === 3 ? 'minimal' : 'partial'
}
