import AnnualTile from './tiles/AnnualTile'
// FILE: app/modules/080-platby/module.config.js
// PURPOSE: Konfigurace modulu 080 – Platby
// NOTES: MVP tile pro nákladové skupiny a skutečné platby pronajímatele

import PaymentOverview from './tiles/PaymentOverview'
import RentTile from './tiles/RentTile'
import LandlordCostsTile from './tiles/LandlordCostsTile'

export default {
  id: '080-platby',
  order: 80,
  label: 'Platby',
  icon: 'payments',
  enabled: true,
  tiles: [
    { id: 'rent-schedule', label: 'Předpisy nájemníků', icon: 'payments', component: RentTile, order: 1 },
    {
      id: 'landlord-cost-groups',
      label: 'Přehled plateb pronajímatele',
      icon: 'list-alt',
      component: LandlordCostsTile,
      order: 5,
    },
    { id: 'all-payments', label: 'Všechny platby', icon: 'payments', component: PaymentOverview, order: 10 },
    { id: 'annual-settlements', label: 'Vyúčtování', icon: 'calendar', component: AnnualTile, order: 15 },
  ],
}
