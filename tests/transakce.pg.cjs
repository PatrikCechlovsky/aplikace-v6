// Návrh transakčních hranic, výhradně v paměti. Nepoužívá aplikační DB.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {PGlite} = require('@electric-sql/pglite')

const scenare = [
  ['060 služby', [
    'delete from sluzby where list=1',
    'insert into sluzby values(1,30),(1,20)',
    'update listy set soucet=(select sum(cena) from sluzby where list=1) where id=1',
    'update listy set celkem=najem+soucet where id=1',
  ], s => assert.deepEqual([s.listy[0].soucet,s.listy[0].celkem],[50,150])],
  ['060 osoby', [
    'delete from osoby where list=1',
    'insert into osoby values(1,3),(1,4)',
    'update listy set pocet=(select count(*) from osoby where list=1) where id=1',
  ], s => assert.equal(s.listy[0].pocet,2)],
  ['060 aktivace', [
    "update listy set stav='archiv' where smlouva=1 and stav='aktivni'",
    "update listy set stav='aktivni' where id=1 and stav='navrh'",
  ], s => assert.deepEqual(s.listy.map(l=>l.stav),['aktivni','archiv','aktivni'])],
  ['800 změna subjektu', [
    "update subjekty set oznaceni='A2' where id=1",
    'delete from vazby where subjekt=1',
    'insert into vazby values(1,12)',
  ], s => assert.deepEqual(s.vazby,[{subjekt:1,zastupce:12},{subjekt:2,zastupce:13}])],
  ['800 nový subjekt', [
    "insert into subjekty values(3,'C')",
    'insert into vazby values(3,14)',
  ], s => assert.equal(s.vazby[2].subjekt,3)],
]

test('060 a 800 – model transakce zachová předchozí stav při každém selhání', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create table listy(id int primary key,smlouva int,stav text,najem int,soucet int,celkem int,pocet int);
    create unique index jeden_aktivni on listy(smlouva) where stav='aktivni';
    create table sluzby(list int references listy,cena int);
    create table osoby(list int references listy,osoba int);
    create table subjekty(id int primary key, oznaceni text);
    create table vazby(subjekt int references subjekty,zastupce int,primary key(subjekt,zastupce));
    insert into listy values (1,1,'navrh',100,10,110,1),(2,1,'aktivni',90,0,90,0),(3,2,'aktivni',200,15,215,1);
    insert into sluzby values(1,10),(3,15);
    insert into osoby values(1,1),(3,2);
    insert into subjekty values(1,'A'),(2,'B');
    insert into vazby values(1,11),(2,13);
  `)
  const stav = async client => {
    const data = {}
    for (const table of ['listy','sluzby','osoby','subjekty','vazby']) {
      data[table] = (await client.query('select * from '+table+' order by 1,2')).rows
    }
    return data
  }
  const puvodni = await stav(db)
  for (const [nazev, kroky, over] of scenare) {
    for (let i=0;i<kroky.length;i++) {
      await t.test(nazev+' – chyba po kroku '+(i+1), async () => {
        await assert.rejects(db.transaction(async tx => {
          for (const sql of kroky.slice(0,i+1)) await tx.query(sql)
          await tx.query('select 1/0')
        }),{code:'22012'})
        assert.deepEqual(await stav(db),puvodni)
      })
    }
    await t.test(nazev+' – kontrolní úspěch a izolace druhé skupiny', async () => {
      await db.transaction(async tx => {
        for (const sql of kroky) await tx.query(sql)
        const s = await stav(tx)
        over(s)
        assert.deepEqual(s.listy[2],puvodni.listy[2])
        for (const [tab,klic,id] of [['sluzby','list',3],['osoby','list',3],['vazby','subjekt',2],['subjekty','id',2]]) {
          const vyber = d => d[tab].filter(r=>r[klic]===id)
          assert.deepEqual(vyber(s),vyber(puvodni))
        }
        await tx.rollback()
      })
    })
  }
  await t.test('060 konflikt aktivní verze a 800 duplicitní vazba', async () => {
    for (const sql of ["update listy set stav='aktivni' where id=1",'insert into vazby values(1,11)']) {
      await assert.rejects(db.transaction(async tx => {
        await tx.query("update subjekty set oznaceni='pokus' where id=1")
        await tx.query(sql)
      }),{code:'23505'})
      assert.deepEqual(await stav(db),puvodni)
    }
  })
})
