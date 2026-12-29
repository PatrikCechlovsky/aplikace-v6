export type Bonus = {
  amount: number
  earned: number
  deadline: string
  available: boolean
  blocked: boolean
  debt_free: boolean
  debt: number
  external: number
  cleared: string | null
}
