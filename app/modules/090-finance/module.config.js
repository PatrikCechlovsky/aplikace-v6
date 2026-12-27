// FILE: src/app/modules/090-finance/module.config.js

import { FinanceOverview } from '../080-platby/tiles/PaymentOverview'
export default {
  id: '090-finance',
  order: 90,
  label: 'Finance',
  icon: 'price',
  enabled: true,
  tiles: [{ id: 'monthly-finance', label: 'Měsíční přehled', icon: 'price', component: FinanceOverview, order: 1 }],
}
