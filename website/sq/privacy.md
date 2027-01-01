<!-- translates legal/PRIVACY.md at 7884a55284e2 -->

# Murlan — Politika e privatësisë

*Përditësuar më: 2027-01-01*

Murlani është një lojë letrash. Kjo politikë përshkruan çfarë mbledhin aplikacioni dhe serveri i tij, pse, për sa kohë ruhet dhe si mund të fshihet. Ajo përputhet me kodin që e mban në punë shërbimin në datën e mësipërme. Publikohet te `/privacy`, në adresën e vetë shërbimit me të cilin lidhet aplikacioni, dhe pranë saj kushtet e përdorimit te `/terms`; të dyja hapen nga Cilësimet e aplikacionit dhe nga formulari i regjistrimit.

## Kush është përgjegjës

Përgjegjës për të dhënat personale të përshkruara këtu është zhvilluesi i Murlan Royale: **Ylber Meta**, Zvicër, te adresa në fund, nën Kontakti.

## Çfarë mbledhim

**Llogaria jote.** Për të krijuar një llogari duhen një emër përdoruesi, një fjalëkalim dhe një adresë emaili. Fjalëkalimi ruhet vetëm si hash me salt: vetë fjalëkalimin nuk e kemi kurrë. Bashkë me to ruajmë nëse emaili është konfirmuar, datën e regjistrimit, herën e fundit që ishe online, figurën me të cilën ke zgjedhur të shfaqesh, nëse ke zgjedhur një, nëse të është ofruar udhëzuesi, nëse shokët e tu mund t'i shikojnë ndeshjet e tua, nëse llogaria është administrator i shërbimit, datën kur u pezullua, nëse është e pezulluar, dhe një kod shoku prej gjashtë karakteresh, i krijuar në regjistrim, që ende nuk e përdor asnjë funksion.

**Hyr me Apple.** Në iPhone ose iPad mund të hysh me Apple, dhe atëherë llogaria nuk ka fjalëkalim derisa të vendosësh një. Apple na jep një identifikues që ka krijuar për ty në aplikacionet tona dhe adresën e emailit që zgjodhe të ndash, e cila mund të jetë një që e fsheh tënden; fjalëkalimin tënd të Apple-it nuk e shohim kurrë dhe emrin nuk ta kërkojmë. Ruajmë identifikuesin, që të kthehesh te e njëjta llogari, adresën dhe një token që shërben vetëm për t'i kërkuar Apple-it ta heqë lidhjen kur e fshin llogarinë.

**Emaili.** Adresa jote përdoret saktësisht për dy gjëra: për të konfirmuar se është e jotja dhe për të vendosur një fjalëkalim të ri nëse e harron. I vetmi përjashtim janë administratorët e shërbimit, adresa e të cilëve merr edhe njoftimet për raportimet, gabimet dhe problemet, të përshkruara më poshtë. Nuk dërgojmë buletine, reklama ose njoftime loje me email, dhe nuk e shesim e nuk e ndajmë kurrë adresën tënde. Sa kohë një konfirmim ose rivendosje është në pritje, ruajmë hash-in e kodit njëpërdorimsh. Kur e përdor kodin, ai shënohet si i përdorur; hash-i fshihet kur skadon, pak minuta më vonë.

**Njoftimet push.** Nëse i aktivizon, mund të të tregojmë kur një shok të fton në një lojë. Është i vetmi njoftim që dërgojmë: asnjë kujtesë për radhën dhe asnjë rezultat. Në aplikacion pajisja jote regjistron një token te shërbimi push i Expo-s; ruajmë token-in, platformën (iOS ose Android) dhe gjuhën e aplikacionit, dhe asgjë tjetër për pajisjen tënde. Për t'u regjistruar, aplikacioni i jep Expo-s edhe token-in që Apple ose Google i ka dhënë pajisjes dhe një numër të rastësishëm të krijuar për këtë instalim; iPhone e ruan atë numër te keychain, të cilin fshirja e aplikacionit mund të mos e pastrojë. Në shfletues, vetë shfletuesi abonohet te shërbimi push i prodhuesit të tij (Google, Mozilla, Apple ose Microsoft) dhe na jep një adresë te ai shërbim dhe dy çelësa me të cilët kodohet çdo njoftim; ruajmë ato dhe gjuhën tënde.

**Lojërat në vazhdim.** Sa kohë je në një tavolinë, ruajmë në cilën dhomë je, vetë dhomën dhe gjendjen e dorës që luhet aty, bashkë me letrat, që loja t'i mbijetojë një shkëputjeje ose një rinisjeje të serverit. Dora fshihet kur prishet tavolina, dhe gjithsesi nga një pastrim pas 24 orësh, që kap edhe një lojë që një rinisje e la pa njeri për ta mbyllur. Dhoma dhe vendi yt ndjekin të njëjtën rrugë, prandaj zgjasin deri një ditë më shumë se loja.

Kur shërbimi punon në më shumë se një server dhe ti je lidhur me një tjetër nga ai që mban tavolinën tënde, mesazhet e tavolinës për ty (gjendja e tavolinës, bashkë me letrat e tua) kalojnë nga njëri te tjetri përmes hapësirës që ndajnë serverët tanë. Mesazhet e çdo serveri presin aty në një radhë që mban rreth 24.000 më të rejat dhe i heq të vjetrat vetëm kur vijnë të reja: një mesazh pra nuk fshihet kur dorëzohet dhe mund të qëndrojë sa kohë ai server punon, më gjatë kur shërbimi është i qetë. Radha fshihet brenda 2 minutash pasi ndalon serveri i saj. Sa kohë një server i vetëm u përgjigjet të gjithëve, aty nuk kalon asgjë.

**Të dhënat shoqërore dhe lojërat e mbaruara.** Lista e shokëve, ftesat në pritje, historiku i ndeshjeve, vlerësimet, statistikat dhe arritjet ruhen te llogaria jote që loja të punojë dhe ti të shohësh përparimin tënd. Shokët e tu mund të shohin nëse je në linjë, kur ke qenë në linjë për herë të fundit dhe nëse një ftesë mund të të arrijë si njoftim: vetëm po ose jo, kurrë token-i apo adresa. Aplikacioni i tregon gjithashtu serverit kur kalon në sfond, që një ftesë të mund të të dërgohet si njoftim; ajo shenjë fshihet kur kthehesh, ose brenda 24 orëve. Çdo dorë e mbaruar ruhet edhe si përsëritje për 14 ditë, që lojtarët e saj ta shohin sërish (një ndeshje me disa duar lë disa përsëritje); pastaj fshihet automatikisht.

**Bllokimet dhe raportimet.** Nëse bllokon një lojtar, e ruajmë bllokimin derisa ta heqësh ose derisa të fshihet njëra nga llogaritë. Nëse raporton një lojtar, ruajmë arsyen që zgjodhe, fjalët që shton dhe llogarinë e raportuar me emrin e përdoruesit që kishte në atë kohë, që një administrator i shërbimit ta shqyrtojë raportimin dhe të veprojë. Administratorët njoftohen me email vetëm se ka një raportim për të lexuar, pa asnjë emër dhe pa fjalët e tua. Një administrator mund ta zëvendësojë një emër fyes me një emër asnjanës, ose ta pezullojë llogarinë: pezullimi i mbyll sesionet e saj, e liron vendin e saj, i fshin token-ët e saj push dhe abonimet e shfletuesve, dhe e refuzon çdo hyrje derisa të hiqet. Raportimet fshihen pas 90 ditësh, ose më herët nëse e fshin llogarinë tënde. Një raportim për një llogari të fshirë ndërkohë ruhet, me emrin kundër të cilit u bë, derisa të mbushen 90 ditët.

**Raportet e gabimeve dhe të problemeve.** Kur aplikacioni ka një gabim, ose humb lidhjen në një mënyrë që e sheh vetëm pajisja jote, na dërgon një raport me mesazhin e gabimit, gjurmën e stack-ut (bashkë me përbërësit që ishin në ekran), versionin e aplikacionit, platformën dhe ekranin ku ishe: kurrë letrat e tua ose gjendjen e lojës. Raportet dërgohen vetëm kur ke hyrë në llogari, prandaj lidhen me llogarinë tënde. Formulari në aplikacion për të raportuar një problem dërgon vetëm atë që shkruan, plus ekranin ku ishe, versionin e aplikacionit, platformën dhe gjuhën: asnjë mesazh gabimi dhe asnjë gjurmë. Të dyja ruhen për 90 ditë dhe pastaj fshihen automatikisht.

**Përditësimet e aplikacionit.** Sa herë që niset me lidhje, aplikacioni për iPhone dhe Android pyet Expo-n, shërbimi i së cilës dorëzon përditësimet tona, nëse ka një version më të ri të kodit të lojës. E bën këtë edhe nëse nuk ke llogari. Kërkesa mban platformën, versionin që ke dhe një numër të rastësishëm që aplikacioni e krijoi për këtë instalim; pas një nisjeje të dështuar, edhe deri në 1024 shkronja të mesazhit të gabimit. Expo e sheh adresën tënde IP, si çdo server me të cilin lidhesh. Ne nuk e lidhim atë numër me llogarinë tënde. Fshirja e aplikacionit e heq nga pajisja, por një kopje rezervë e pajisjes që rikthen mund ta sjellë sërish. Versioni në web nuk e bën këtë.

**Numërimet e përdorimit.** Serveri numëron sa herë në ditë ndodh secili nga disa hapa dhe sa lojtarë të ndryshëm e bënë: nisja e udhëzuesit, hapja e aplikacionit me llogari, zënia e një vendi, fillimi i një ndeshjeje, largimi nga një dorë në mes, një email që nuk u dërgua. Ruhen vetëm totalet, kurrë kush ishte në to, prandaj asgjë në to nuk mund të lidhet me ty. Për ta numëruar një lojtar një herë në ditë, serveri mban në kujtesë cilat llogari ka numëruar, dhe i harron kur numëron hapin e parë të ditës tjetër ose kur riniset. Totalet fshihen pas 90 ditësh. Nuk përdorim analiza ose gjurmim nga të tretë: as Google Analytics, as Sentry, as SDK reklamash të asnjë lloji.

**Regjistri i gabimeve të serverit.** Kur diçka dështon në serverin tonë, ruajmë çfarë dështoi, ku në kodin tonë, sa shpesh, dhe një shembull. Numrat e llogarive, adresat e emailit, adresat e rrjetit dhe teksti i cituar nga një kërkesë hiqen automatikisht para se të ruhet. Pranë tij, kur gabimi kishte të bënte me një llogari të vetme, ruajmë cila llogari ishte, sa herë dhe kur ndodhi për herë të fundit, që të gjejmë shkakun dhe të ndreqim atë që të shkaktoi. Një shënim fshihet 30 ditë pasi gabimi ndodhi për herë të fundit; shënimi për llogarinë tënde, 30 ditë pasi të preku për herë të fundit, ose sapo të fshish llogarinë.

**Cookie e sesionit.** Hyrja vendos një cookie sesioni që serveri të dijë se je ende ti nga një kërkesë te tjetra. Hiqet kur del, kur fshin llogarinë, dhe gjithsesi 30 ditë pasi është lëshuar. Ndryshimi i fjalëkalimit i mbyll sesionet e tjera dhe mban atë nga i cili e ndryshove; vendosja e një fjalëkalimi të ri kur e ke harruar i mbyll të gjitha sesionet e llogarisë.

**Regjistrat e serverit.** Si çdo shërbim web, serveri ynë shkruan një rresht për çdo kërkesë, përveç kur aplikacioni ngarkon me sukses një skedar dhe kur shfletuesi bën kontrollin paraprak të lejeve. Rreshti mban metodën që përdore, kodin e përgjigjes dhe sa zgjati, dhe asgjë për ty. Adresa jote IP nuk shkruhet, as kokat e kërkesës, as çfarë ke kaluar në pjesën e pyetjes së adresës. Një adresë shkruhet vetëm kur përputhet me njërën nga rrugët tona, dhe atëherë vetëm në formën e përgjithshme të asaj rruge dhe jo siç e dërgove, prandaj një emër, një numër llogarie ose një kod ftese në një lidhje nuk shkruhet; kur nuk përputhet me asnjë (një skedar që ngarkon aplikacioni, një adresë jona që nuk ekziston) nuk shkruhet asnjë adresë, por vetëm njëra nga katër fjalë tona të caktuara që thotë cila pjesë e shërbimit u kërkua, që një skedar që mungon dhe një i huaj që na teston të mos lexohen njësoj. Rreshti i një kërkese nuk përmend askënd, dhe në të nuk ka asgjë për të kërkuar, eksportuar ose fshirë.
Adresa jote IP megjithatë arrin te serveri, sepse pa të nuk bëhet dot një lidhje rrjeti, dhe kufizuesi ynë numëron kërkesat e fundit për të ndalur abuzimet. Numëron sipas adresës IP dhe, për disa veprime, sipas adresës së emailit ose emrit të përdoruesit që dërgove, vetëm ose bashkë me adresën IP, sipas adresës së emailit të llogarisë ose vetë llogarisë, dy herë: në një hapësirë që ndajnë serverët tanë, nën një hash me çelës të asaj vlere dhe kurrë vetë vlerën, që fshihet kur mbaron dritarja e saj; dhe në kujtesën e serverit që u përgjigj, nën vetë vlerën, që hiqet brenda dyfishit të dritares. Kur një lidhje po hyn, serveri mban në kujtesë edhe sa lidhje të tilla ka hapur adresa jote. Adresa nuk shkruhet kurrë në një regjistër.

Rreshta të tjerë të të njëjtit regjistër e përmendin një llogari: çdo mesazh loje që serveri e refuzon, dhe veprimet në llogarinë tënde si hyrja ose ndryshimi i fjalëkalimit. Ata mbajnë numrin e llogarisë tënde, dhe emrin e përdoruesit kur veprimi kishte të bënte me të, kurrë adresën e emailit dhe kurrë përmbajtjen e një raporti gabimi, që ruhet vetëm në bazën e të dhënave, ku e arrijnë si afati 90-ditor ashtu edhe fshirja e llogarisë; një email që nuk u dërgua shënohet si arsyeja pse dështoi, pa adresën. Rreshtat që përmendin një llogari i mban ofruesi ynë i hostimit sipas afateve të veta, nuk mbulohen nga afatet e fshirjes më sipër, dhe fshirja e llogarisë nuk i heq. Nëse kjo ka rëndësi për ty, na shkruaj te adresa më poshtë.

**Në pajisjen tënde.** Aplikacioni ruan disa gjëra te ti, dhe nuk na i dërgon: të dhënat e llogarisë me të cilën ke hyrë, një lojë offline në vazhdim, dhomën e fundit online ku ishe, gjuhën e zgjedhur, nëse e ke parë udhëzuesin dhe deri ku, dhe cilësimet e tua: volumin e tingujve dhe të muzikës, dridhjen, lëvizjen e pakësuar, kurrizin e letrave dhe cohën e tavolinës që ke zgjedhur. Aty ruhet edhe numri i instalimit i përshkruar te Përditësimet e aplikacionit. Fshirja e aplikacionit i heq të gjitha. Në web, shfletuesi yt mban edhe skedarët e vetë lojës, që ajo të hapet pa lidhje; pastrimi i të dhënave të faqes i heq.

**Mosha që tregon llogaria e dyqanit.** Aty ku e kërkon ligji, për shembull në Teksas, në Kaliforni dhe në Brazil, aplikacioni për iPhone dhe Android pyet Apple-in ose Google-in në cilën grupmoshë është llogaria e dyqanit në pajisjen tënde. Ata përgjigjen me një grupmoshë, për shembull nga 13 deri në 15 vjeç, kurrë me datëlindjen, dhe mund të të pyesin më parë. E përdorim vetëm për një gjë: nëse je nën 13 vjeç, në atë pajisje nuk mund të hysh në llogari e as të luash online, dhe një llogari e hapur atje mbyllet. Mbetet në kujtesën e aplikacionit derisa ai të mbyllet: nuk e ruajmë, nuk ia dërgojmë serverit tonë ose dikujt tjetër dhe nuk e përdorim për asgjë tjetër. Gjetkë, dhe në web, aplikacioni nuk pyet.

## Palët e treta

- **Resend** dorëzon emailet tona të verifikimit dhe të rivendosjes së fjalëkalimit. Adresa jote dhe përmbajtja e atij mesazhi kalojnë përmes Resend-it që të dërgohen. Ai dorëzon edhe emailin që i njofton administratorët tanë se ka një raportim për të lexuar dhe atë që numëron gabimet e reja, raportet e gabimeve të aplikacionit dhe problemet e raportuara: asnjëri nuk përmend njeri dhe nuk citon atë që ke shkruar. Resend nuk merr asgjë tjetër për ty.
- **Apple** konfirmon kush je kur hyn me Apple, prandaj e di që e përdor lojën. I kthejmë vetëm kodet dhe token-ët që na dha. Ai dorëzon postën te një adresë që e fsheh tënden.
- **Expo** dorëzon njoftimet push. Token-i yt push dhe teksti i njoftimit kalojnë përmes shërbimit push të Expo-s, që ia jep shërbimit push të Apple-it në iPhone ose Firebase Cloud Messaging të Google-it në Android, që të arrijnë te pajisja jote. Asnjëri prej tyre nuk merr adresë emaili, fjalëkalim ose të dhëna loje. Expo dorëzon edhe përditësimet e aplikacionit dhe merr atë që renditet më lart te Përditësimet e aplikacionit. Të dyja i bën për ne, siç e përshkruan [politika e saj e privatësisë](https://expo.dev/privacy).
- **Shërbimi push i shfletuesit tënd** (Google, Mozilla, Apple ose Microsoft, sipas shfletuesit që përdor) i dorëzon njoftimet lojës web. Ai e merr secilin të koduar, prandaj nuk mund ta lexojë, dhe sheh kur dërgohet një dhe te cili abonim.
- **Game Center i Apple-it**, në një iPhone ose iPad ku ke hyrë në të, merr vlerësimin tënd kur nuk është më i përkohshëm dhe arritjet që ke zhbllokuar, dhe i shfaq me emrin tënd të Game Center-it sipas cilësimeve që ke zgjedhur atje. Nuk merr asgjë tjetër nga ne, dhe identiteti yt i Game Center-it nuk arrin kurrë te serveri ynë. Në atë pajisje i dërgon vetëm llogaria e parë Murlan që pati diçka për të dërguar, dhe aplikacioni e mban mend atje. Apple e ruan atë që është dërguar sipas politikës së vet të privatësisë: fshirja e llogarisë sate Murlan nuk e fshin.
- **Cloudflare** e përcjell, për ne, trafikun mes teje dhe serverit tonë. Ajo e sheh adresën tënde IP dhe gjithçka që kalon, edhe fjalëkalimin kur hyn në llogari.
- **Një kompani ruajtjeje në BE**, e ndryshme nga ofruesi ynë i hostimit, mban kopje të koduara të kopjeve të bazës së të dhënave. Ajo nuk e ka çelësin për t'i lexuar.
- **Ofruesi ynë i hostimit** e mban në punë serverin dhe ruan bazën e të dhënave dhe regjistrat e përshkruar më sipër.

Nuk shfaqim reklama dhe nuk ofrojmë lojë me para të vërteta, prandaj asgjë këtu nuk mblidhet për to: në aplikacion nuk ekzistojnë.

## Të dhënat e tua, kontrolli yt

Mund ta fshish llogarinë në çdo kohë te Cilësimet, në aplikacion ose në lojën web, ose të na e kërkosh me email: [si ta fshish llogarinë](https://murlanroyale.com/sq/delete-account/) i tregon hapat. Fshirja është e përhershme dhe e menjëhershme, pa periudhë rikthimi: llogaria, shokët, ftesat, vendi në çdo dhomë, çdo dhomë ku je hosti bashkë me dorën që luhet aty, historiku i ndeshjeve, statistikat, vlerësimet, arritjet, bllokimet që ke bërë dhe ato kundër teje, raportimet e lojtarëve që ke bërë, raportet e gabimeve dhe të problemeve, shënimi se cilat gabime të serverit të prekën, token-ët push dhe abonimet e shfletuesve, kodet e emailit në pritje dhe sesionet fshihen të gjitha me një hap. Nëse ke hyrë me Apple, i kërkojmë edhe Apple-it ta heqë lidhjen. Numri i llogarisë tënde hiqet edhe nga historiku i lojtarëve të tjerë, ku vendi yt mbetet pa emër, dhe nga çdo raportim që një lojtar tjetër bëri për ty, i cili mban emrin e përdoruesit kundër të cilit u bë derisa të mbushen 90 ditët. Përjashtim bëjnë regjistrat e serverit, në masën e kufizuar të përshkruar më sipër, dhe kopjet e bazës së të dhënave: një llogari e fshirë mbetet në kopjet e bëra para fshirjes derisa secila të fshihet, 14 ditë pasi u bë. Që rikthimi i një kopjeje të mos e sjellë llogarinë tënde përsëri, e ruajmë për 30 ditë numrin e saj dhe kohën e fshirjes.

Një gjë bëhet anonime në vend që të fshihet. Një përsëritje u përket të gjithëve që luajtën atë dorë, prandaj fshirja e sates do t'ua hiqte edhe të tjerëve. Në vend të kësaj, nga përsëritja fshihen id-ja e llogarisë dhe emri yt (të tjerët shohin një vend pa emër), dhe hedhjet mbeten derisa përsëritja të skadojë, 14 ditë pas dorës. Një përsëritje pa asnjë lojtar të mbetur fshihet krejtësisht.

Numërimet e përdorimit nuk hiqen kur fshin llogarinë, sepse nuk thonë për llogarinë e kujt bëhet fjalë. Një gabim i serverit mbetet në regjistër, pa llogarinë tënde.

Mund të shkarkosh një kopje të të dhënave të tua në çdo kohë, pasi të kesh hyrë, te Cilësimet → "Shkarko të dhënat e mia": një skedar me të dhënat e llogarisë (edhe nëse Apple është i lidhur, por kurrë fjalëkalimin ose token-in e Apple-it), shokët dhe ftesat, dhomat ku je hosti dhe vendet e tua, statistikat, vlerësimet, arritjet, historikun e ndeshjeve, përsëritjet e duarve që ke luajtur, token-ët push dhe abonimet e shfletuesve, raportet e gabimeve dhe të problemeve, gabimet e serverit që të prekën, lojtarët që ke bllokuar dhe raportimet që ke bërë. Në telefon aplikacioni e hap skedarin në shfletues me një lidhje që punon vetëm një herë dhe për pesë minuta. Lojtarët e tjerë shfaqen aty vetëm me emrin e përdoruesit. Lihen jashtë kodet e emailit në pritje dhe lidhjet e shkarkimit: nga secila ruhet vetëm një hash, nga i cili kodi nuk mund të nxirret. Lihet jashtë edhe një bllokim ose raportim që një lojtar tjetër bëri kundër teje: është i tij, dhe po të ta jepnim do të të tregonte kush të ka bllokuar ose raportuar. Nëse nuk hyn dot, sepse llogaria jote është e pezulluar ose për çdo arsye tjetër, na shkruaj te adresa më poshtë: do të të dërgojmë të njëjtën kopje, ose do ta fshijmë llogarinë.

## Pse kemi të drejtë t'i përdorim

Kjo politikë ndjek ligjin federal zviceran për mbrojtjen e të dhënave. Për njerëzit në Hapësirën Ekonomike Evropiane, në Mbretërinë e Bashkuar dhe në vende me ligj të ngjashëm, bazat ligjore janë:

- **Për të të dhënë lojën që kërkove** (zbatimi i një kontrate): llogaria, konfirmimi i emailit dhe rivendosja e fjalëkalimit, lojërat në vazhdim, shokët, historiku i ndeshjeve, vlerësimet dhe arritjet.
- **Pëlqimi yt:** njoftimet push. Mund ta tërheqësh në çdo kohë te cilësimet e pajisjes ose të shfletuesit.
- **Interesi ynë i ligjshëm për një shërbim që punon dhe me të cilin nuk abuzohet:** raportet e gabimeve dhe të problemeve, përditësimet e aplikacionit, numërimet e përdorimit, regjistri i gabimeve të serverit, regjistrat e serverit, kufizimi i kërkesave, bllokimet, raportimet e lojtarëve dhe kopjet e bazës së të dhënave.

Mund të kërkosh t'i shohësh, t'i ndreqësh, t'i fshish ose të marrësh një kopje të të dhënave të tua, ta kufizosh përdorimin e tyre ose ta kundërshtosh, dhe ta tërheqësh pëlqimin. Fshirja e llogarisë dhe shkarkimi i të dhënave janë te Cilësimet; për çdo gjë tjetër shkruaj te adresa më poshtë. Mund të ankohesh edhe te autoriteti për mbrojtjen e të dhënave atje ku jeton, ose në Zvicër te Komisioneri Federal për Mbrojtjen e të Dhënave dhe Informimin.

## Ku shkojnë të dhënat e tua

Resend, Expo dhe Cloudflare janë kompani në Shtetet e Bashkuara, prandaj të dhënat e përmendura te Palët e treta përpunohen atje, dhe ofruesi ynë i hostimit mund t'i përpunojë të dhënat jashtë vendit tënd. Aty ku ligji kërkon një garanci për një transferim të tillë, ajo mbështetet te klauzolat standarde kontraktuale të Komisionit Evropian ose te një vendim i barasvlershëm përshtatshmërie.

## Fëmijët

Vetë loja është e përshtatshme për të gjitha moshat, por shërbimi online nuk u drejtohet fëmijëve. Për të krijuar një llogari duhet të kesh të paktën 13 vjeç, ose më shumë aty ku e kërkon ligji i vendit tënd. Kur Apple ose Google i tregon aplikacionit se je nën 13 vjeç, ai nuk të lë të hysh në llogari. Prindi ose kujdestari mund ta lërë një fëmijë më të vogël të luajë me llogarinë dhe pajisjen e vet, duke e mbikëqyrur: mos shkruaj emrin ose të dhëna të tjera të fëmijës. Për të luajtur offline nuk duhet llogari. Nëse beson se një fëmijë nën atë moshë ka krijuar një llogari, na shkruaj dhe do ta fshijmë.

## Ndryshimet e kësaj politike

Nëse kjo politikë ndryshon, teksti i ri publikohet në këtë faqe dhe bashkë me të ndryshon data në krye.

## Përmbledhje: sa ruhet çdo gjë

| Të dhënat | Ruhen për |
|---|---|
| Llogaria, shokët, historiku i ndeshjeve, vlerësimet, statistikat, arritjet | Derisa të fshish llogarinë |
| Dora në vazhdim | Derisa të mbarojë ndeshja, dhe gjithsesi 24 orë |
| Dhoma dhe vendi yt në të | Hiqen kur dhoma ka më shumë se 24 orë |
| Mesazhet e lojës që kalojnë mes serverëve tanë | Vetëm kur shërbimi punon në më shumë se një server: ruhen rreth 24.000 më të rejat për server, të vjetrat bien kur vijnë të reja; të gjitha fshihen brenda 2 minutash pasi ndalon ai server |
| Përsëritjet | 14 ditë pas dorës |
| Raportet e gabimeve dhe të problemeve | 90 ditë, ose derisa të fshish llogarinë |
| Numri i instalimit për përditësimet | Në pajisjen tënde, derisa të fshish aplikacionin; Expo e ruan atë që merr për aq kohë sa thotë politika e saj |
| Grupmosha nga Apple ose Google | Në kujtesën e aplikacionit, derisa ai të mbyllet |
| Numërimet e përdorimit | 90 ditë. Vetëm totale, të palidhura me një llogari |
| Regjistri i gabimeve të serverit | 30 ditë pasi gabimi ndodhi për herë të fundit; që preku llogarinë tënde, 30 ditë pas herës së fundit ose derisa të fshish llogarinë |
| Bllokimet | Derisa të hiqet bllokimi, ose të fshihet njëra nga llogaritë |
| Raportimet e lojtarëve | 90 ditë, ose derisa të fshihet llogaria që e bëri raportimin; një raportim për një llogari të fshirë ndërkohë i ruan 90 ditët e veta |
| Numërimet e kufizuesit të kërkesave | Secili mbahet dy herë, sipas adresës IP, adresës së emailit, emrit të përdoruesit, llogarisë ose një çifti prej tyre: në hapësirën që ndajnë serverët tanë, derisa të mbarojë dritarja, e shumta 24 orë, nën një hash me çelës të asaj vlere dhe kurrë vetë vlerën; dhe në kujtesën e atij serveri, deri në dyfishin e dritares, e shumta 48 orë, nën vetë vlerën |
| Kodet e konfirmimit të emailit dhe të rivendosjes së fjalëkalimit | Derisa të skadojnë, pak minuta pasi dërgohen |
| Kopjet e bazës së të dhënave | 14 ditë pasi bëhet secila; deri atëherë përfshijnë edhe llogaritë e fshira |
| Numri i një llogarie të fshirë dhe koha e fshirjes | 30 ditë pas fshirjes |
| Token-i push | Derisa të dalësh, të regjistrosh një pajisje të gjashtë (mbajmë pesë më të fundit), t'ia japësh pajisjen dikujt që hyn në të, të fshish llogarinë, ose një njoftim i mëvonshëm të gjejë se pajisja nuk është më |
| Abonimi push i shfletuesit | Derisa të dalësh, të abonosh një shfletues të gjashtë (mbajmë pesë më të fundit), në atë shfletues të hyjë dikush tjetër, të fshish llogarinë, ose një njoftim i mëvonshëm të gjejë se abonimi nuk është më |
| Cookie e sesionit | 30 ditë, ose derisa të dalësh a të fshish llogarinë. Ndryshimi i fjalëkalimit i mbyll sesionet e tjera; rivendosja i mbyll të gjitha |
| Regjistrat e serverit: rreshti i shkruar për çdo kërkesë | Asgjë në të nuk të identifikon: asnjë adresë IP, asnjë kokë kërkese, asnjë pjesë pyetjeje dhe asnjë id nga adresa, e cila shkruhet vetëm kur përputhet me njërën nga rrugët tona dhe vetëm në formën e përgjithshme të asaj rruge; kur nuk përputhet me asnjë, njëra nga katër fjalë tona të caktuara që thotë cila pjesë e shërbimit u kërkua |
| Regjistrat e serverit: çdo rresht tjetër (mesazhe loje të refuzuara, veprime në llogari) | Afatet e ofruesit tonë të hostimit; nuk hiqen me fshirjen e llogarisë. Mbajnë numrin e llogarisë tënde, dhe emrin e përdoruesit kur veprimi kishte të bënte me të: asnjë adresë emaili dhe asnjë raport gabimi |

## Kontakti

Pyetje për këtë politikë, ose kërkesë për një kopje të të dhënave të tua:
**[support@murlanroyale.com](mailto:support@murlanroyale.com)**
