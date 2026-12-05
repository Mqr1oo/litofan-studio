# Portal Litofan Studio

Generatorul demonstrativ compilează fără cont, stocare sau dependențe externe. Varianta pentru comenzi include un formular cu previzualizare, o pagină de urmărire pe link privat și panoul de producție.

## Proiect Supabase

1. Creează un proiect separat, cu Data API activat. Aplică `schema.sql` o singură dată. Schema creează bucketul privat `litofan-private`, permite operațiunile numai rolului de serviciu și limitează concurent rezervările anonime.
2. În Authentication, creează sau invită contul administratorului. Adaugă adresa sa confirmată în `public.litofan_owners`, cu litere mici. Un cont autentificat fără intrare în această tabelă nu poate vedea comenzile.
3. Publică `orders.mjs` ca Edge Function `litofan-orders`. Setează `LITOFAN_ORIGIN` la originea HTTPS a portalului. Funcția permite rezervarea și urmărirea anonimă, iar la operațiile de producție verifică JWT-ul cu Supabase Auth și adresa din lista de administratori.
4. Folosește cheia publicabilă în browser. Cheile de serviciu rămân în mediul automat al Edge Function.

## Compilarea portalului

Din dosarul cu fișierele generatorului, setează `LITOFAN_SUPABASE_URL` și `LITOFAN_SUPABASE_PUBLISHABLE_KEY` în mediul de build. Rulează `node package_studio.cjs --shop` și salvează stdout în `index.html`. Dacă lipsește configurația, formularele de comenzi rămân inactive.

Publică varianta de comenzi pe o găzduire HTTPS care permite comenzi comerciale. Folosește adresa portalului în codul QR după ce testul complet trece. GitHub Pages poate publica generatorul demonstrativ fără formular.

## Verificare după publicare

- Trimite o comandă de test cu o imagine proprie. Revino pe linkul privat de urmărire.
- Intră în panoul de producție. Verifică abajurul din comandă în 3D și deschide STL-ul în slicer. Modifică statusul și verifică dacă acesta apare pe linkul clientului.
- Trimite a doua comandă cu „Include și fotografia originală” activat. Doar această comandă trebuie să ofere descărcarea fotografiei.
- Verifică dintr-o sesiune neautentificată că lista și fișierele private nu sunt accesibile.

Statusurile sunt actualizate în pagina de urmărire. Portalul nu încasează plăți și nu trimite notificări prin e-mail. Administratorul mediază confirmarea și livrarea.
