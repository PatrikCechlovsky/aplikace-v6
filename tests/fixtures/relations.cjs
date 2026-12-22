// Pouze syntetická data. Nová sada pro každý test.
module.exports = function relations() {
  const contract = (id, tenant, start, end = null) => ({
    id, tenant_id: tenant, datum_zacatek: start, datum_konec: end, is_archived: false,
    unit_id: 'unit-' + tenant, property_id: 'property-' + tenant, landlord_id: 'landlord-' + tenant,
    unit: [{ display_name: 'Unit-' + tenant, area: 50 }],
    property: { display_name: 'Property-' + tenant },
    landlord: { display_name: 'Landlord-' + tenant },
  })
  return {
    contracts: [
      contract('old','A','2000-01-01','2001-01-01'),
      contract('new','A','2090-01-01'),
      contract('active','A','2020-01-01'),
      { ...contract('archived','A','2021-01-01'), is_archived: true },
      contract('future','B','2080-01-01'),
      contract('future2','B','2090-01-01'),
    ],
    tenant_users: [
      { tenant_id:'A', id:'a1', is_archived:false },
      { tenant_id:'A', id:'a2', is_archived:true },
      { tenant_id:'B', id:'b1', is_archived:false },
    ],
    contract_evidence_sheets: [
      { id:'sheet', contract_id:'active', sheet_number:2, status:'draft', is_archived:false, total_persons:3, rent_amount:1000 },
      { id:'previous', contract_id:'active', sheet_number:1, status:'active', is_archived:false },
      { id:'separate', contract_id:'future', sheet_number:1, status:'draft', is_archived:false },
    ],
    contract_evidence_sheet_services: [
      { sheet_id:'sheet', service_name:'Old' },
      { sheet_id:'separate', service_name:'Other' },
    ],
    service_catalog: [
      { id:'area', unit:{name:'m²'} },
      { id:'person', unit:{name:'osoba'} },
    ],
  }
}
