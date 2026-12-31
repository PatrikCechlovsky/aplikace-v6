# Homeberry 190 – saldo nájemníka a započtení přeplatku

## Aktivace

Spustit celý soubor `supabase/migrations/146_receipt_allocations.sql` po migraci 145. Kopie pro SQL Editor má název Homeberry-190-zapocteni.sql. Při prvním spuštění se očekává zapocteni = true a aktivni = 0. Opakované spuštění zachová historii. Do aktivace se ikona nezobrazuje.

## Postup

1. V Nájemníci → Vazby → Platby zkontrolovat souhrn za každou jednotku a pronajímatele. V Předpisech nájemníků vybrat řádek a otevřít ikonu peněženky „Saldo a započtení“.
2. Přehled zahrnuje i předchozí nearchivní smlouvy stejné osoby v jednotce u stejného pronajímatele bez ohledu na filtr seznamu. Částky vycházejí z platných schválených předpisů. Chybějící měsíce bez předpisu ani externí dluhy přehled nedokládá.
3. Je-li dostupná původní úhrada s přebytkem a starší splatný měsíc, ověřit navrženou úhradu, nejstarší splatný měsíc a částku. Uložit a potvrdit. Další měsíc případně vybrat zvlášť. Započtení se nespouští automaticky.
4. Přijato představuje původní peníze. Uhrazeno zohledňuje započtení. Doplaceno uvádí den, kdy přijaté částky pokryly předpis. Historie navíc ukazuje okamžik zápisu a případného vrácení. Pro opravu původní úhrady nejprve vrátit započtení v historii.
5. Úpravy vyžadují oprávnění k oběma předpisům. Uzavřený EL a rozhodnutí o ročním vyúčtování zápis blokují. Staré vystavené dokumenty zůstávají beze změny. Nové podklady vycházejí ze započtených úhrad, pro bonus je rozhodující datum příjmu.

## Kontrola

Otestovat návrh bez uložení a porovnat s výpisem. Při přechodu mezi nájemníky téže jednotky se přebytky nesmí spojit. SQL ani nasazení klienta neprovádí hromadné párování.
