# Dwa bilety

Aplikacja dla dwojga: wybieracie film na wieczór. Każde z was przesuwa propozycje na swoim telefonie (w prawo: chcę, w lewo: nie), a gdy oboje wybierzecie ten sam film, pojawia się dopasowanie.

Działa jako strona w przeglądarce. Na telefonie można ją dodać do ekranu głównego, wtedy wygląda i działa jak zwykła aplikacja. Wszystko jest darmowe.

## Co potrzebujesz (jednorazowo, ok. 15 minut)

### 1. Klucz TMDB (baza filmów i dostępność w serwisach)

1. Załóż darmowe konto na https://www.themoviedb.org
2. Wejdź w Ustawienia, potem **API**, i poproś o klucz (typ: Developer, zastosowanie osobiste, niekomercyjne).
3. Skopiuj **Klucz API** (32 znaki) albo **Token dostępu do odczytu API**. Obie wersje działają.
4. Wklej go w pliku `config.js` w miejsce `WKLEJ_TUTAJ_KLUCZ_TMDB`.

### 2. Baza Firebase (łączy wasze dwa telefony)

1. Wejdź na https://console.firebase.google.com i zaloguj się kontem Google.
2. **Dodaj projekt**, nazwa dowolna, Google Analytics możesz wyłączyć.
3. W menu po lewej: **Kompilacja, potem Realtime Database, potem Utwórz bazę danych**. Wybierz lokalizację (np. Belgia) i tryb zablokowany.
4. Otwórz zakładkę **Reguły**, wklej zawartość pliku `database.rules.json` i kliknij **Opublikuj**.
5. Na górze zakładki **Dane** zobaczysz adres bazy, np. `https://nazwa-default-rtdb.europe-west1.firebasedatabase.app`. Wklej go w `config.js` w miejsce `WKLEJ_TUTAJ_ADRES_BAZY`.

Darmowy plan Firebase (Spark) nie wymaga karty płatniczej i nie da się na nim przypadkiem zapłacić. Dla dwojga ludzi limitów praktycznie nie da się przekroczyć.

### 3. Publikacja na GitHub Pages

1. Załóż konto na https://github.com i utwórz nowe, **publiczne** repozytorium, np. `dwa-bilety`.
2. Wgraj do niego wszystkie pliki z tego folderu (**Add file, potem Upload files**), razem z folderem `icons`.
3. Wejdź w **Settings, potem Pages**, wybierz gałąź `main` i folder `/ (root)`, kliknij **Save**.
4. Po minucie, dwóch strona będzie pod adresem `https://TWOJANAZWA.github.io/dwa-bilety/`.

## Jak tego używać

1. Każde z was otwiera adres na swoim telefonie i przechodzi krótki kreator: imię, region, platformy, co najmniej trzy gatunki i co najmniej trzy ulubione filmy (możesz wybrać więcej, filmów do 20).
2. Jedno tworzy pokój i wysyła drugiemu kod albo link (przycisk **Wyślij zaproszenie**). Drugie wpisuje kod albo otwiera link.
3. Swipujecie. Dopasowania pojawiają się jako bilet i na zakładce **Dopasowania**.
4. Platformy, region, gatunki i filmy zmienicie w **Ustawieniach**. Zmiana od razu odświeża propozycje u was obojga.

Dodanie do ekranu głównego: na iPhonie w Safari kliknij **Udostępnij, potem Do ekranu początkowego**. Na Androidzie w Chrome menu **⋮, potem Zainstaluj aplikację**.

## Zasady działania

- Obie osoby widzą te same filmy w tej samej kolejności, dlatego dopasowania pojawiają się na bieżąco.
- Platformy obojga są **dodawane do siebie**. Jeśli jedno z was ma tylko Netflixa, a drugie Netflixa i Prime Video, szukamy filmów w obu serwisach. Nagłówek ekranu swipe pokazuje, w jakich platformach szukamy.
- Opcja **Zaskocz mnie** (przy wyborze gatunków, w kreatorze i w Ustawieniach): co czwarta propozycja jest filmem spoza gatunków wybranych przez was oboje i ma plakietkę „Zaskoczenie”. Wystarczy, że włączy ją jedno z was.
- Region ustawia osoba, która utworzyła pokój.
- Proponowane są tylko filmy dostępne w abonamencie (bez wypożyczania i kupowania).
- Propozycje wynikają z wybranych gatunków oraz z podobnych filmów do waszych ulubionych (rekomendacje TMDB).

## Prywatność

Nie ma kont ani haseł. Twój „profil” to losowy identyfikator zapisany w przeglądarce telefonu. Imię, gatunki, ulubione filmy i przesunięcia trafiają do pokoju w bazie, tylko pod losowym kodem. Każdy, kto zna kod pokoju, może go odczytać, więc nie udostępniaj go publicznie. Dane pokoju znikają, gdy ostatnia osoba go opuści (Ustawienia, potem **Opuść pokój**).

Jeśli wyczyścisz dane przeglądarki, stracisz profil na tym telefonie i trzeba będzie przejść kreator od nowa oraz dołączyć do pokoju ponownie.

## Dane i źródła

Dane o filmach pochodzą z TMDB, informacje o dostępności w serwisach z JustWatch (przez TMDB). Ta aplikacja korzysta z API TMDB, ale nie jest przez TMDB ani JustWatch wspierana ani certyfikowana.

## Pliki

- `index.html`, `styles.css`: wygląd
- `config.js`: tutaj wklejasz klucze
- `util.js`, `tmdb.js`, `sync.js`, `parts.js`, `app.js`: logika aplikacji
- `manifest.webmanifest`, `sw.js`, `icons/`: instalacja na telefonie
- `database.rules.json`: reguły bazy Firebase do wklejenia w konsoli

## App Store i Google Play

Ta wersja nie potrzebuje sklepów. Jeśli kiedyś zechcesz ją tam wysłać, można zapakować tę samą stronę jako aplikację (np. przez Capacitor). Google Play kosztuje jednorazowo 25 USD, App Store 99 USD rocznie, a Apple może odrzucić aplikację, która jest tylko opakowaną stroną.
