# lizard dla foobar2000

Motyw dla **foobar2000** z **Columns UI** i **JScript Panel 3**: biblioteka i playlisty w kartach, strona albumu, kolejka, historia, statystyki i wyszukiwanie. Jasny i ciemny, po polsku i po angielsku.

**[Pobierz najnowsze wydanie](https://github.com/hbrtkp/foobar2000-lizard-theme/releases/latest)** · [English](README.md) · [Lista zmian](CHANGELOG.md)

![Albumy w jasnym trybie](screenshots/01-albums-light.jpg)

![Strona albumu w ciemnym trybie](screenshots/02-now-playing-dark.jpg)

> Zrzuty ekranu lizard 1.1.4 w foobar2000. Więcej obrazów jest w [opisie po angielsku](README.md) i w instrukcji.

## Co potrafi

- **Biblioteka w kartach** – Albumy, Wykonawcy, Wytwórnie, Gatunki, Wydania (typy wydań), Foldery, Ostatnio dodane i Najczęściej grane. Album to jeden folder, więc dwie kopie płyty (FLAC i MP3) są osobno, a składanki bez tagu „album artist” pozostają w całości. Sortowanie po wykonawcy, numerze katalogowym, albumie lub roku; filtrowanie przez pisanie.
- **Strona albumu** – „Teraz gra” pokazuje album, z którego gra muzyka: Odtwórz, Losowo, Powtarzaj, Dodaj do kolejki, liczba odtworzeń i klikalne gwiazdki przy każdym utworze, gatunek, typ wydania, nośnik z numerem płyty („CD 1/4”), dokładny format i numer katalogowy jako znaczki z ikonami, inne albumy wykonawcy. Stronę mają też utwory spoza biblioteki.
- **Wydania wielopłytowe** – foldery płyt („CD01 - …”, „Disc 2”) z tym samym tytułem albumu są jednym albumem; każda płyta ma nagłówek w kartach i na stronie albumu, a gdy płyty nazywają się różnie – także nazwę.
- **Zdjęcia wykonawców, logo wytwórni i brakujące okładki** – opcjonalnie: szukane przez MusicBrainz i jego odnośniki do Wikidata / Wikimedia Commons, w Cover Art Archive oraz, z własnym tokenem, w Discogs; zapisywane w `lizard\data`. Cała biblioteka jest przechodzona w tle. Okładka jest pobierana tylko dla albumu, który jej nie ma; foldery z muzyką nie są zmieniane. Wyłączone, dopóki nie włączysz ich w ustawieniach; własny obraz ma zawsze pierwszeństwo.
- **Playlisty w kartach** – playlista otwiera się jako karty albumów w swojej kolejności i tam się ją układa: przeciągnij utwór, zaznaczenie albo cały album, usuń krzyżykiem lub klawiszem Delete, cofnij przez Ctrl+Z, upuść pliki i foldery z Eksploratora. „Dodaj do playlisty” jest w menu każdego albumu i utworu.
- **Wyszukiwanie na całe okno** – utwory, albumy, wykonawcy, gatunki, playlisty i polecenia w jednym polu. Nazwy zaczynające się od wpisanej frazy są na górze, polskie znaki nie mają znaczenia. Enter odtwarza, Shift+Enter dodaje do kolejki, Ctrl+Enter tylko pokazuje.
- **Kolejka, Historia, Ulubione** – listy w prawym panelu; dwuklik odtwarza, serce dodaje grany utwór do Ulubionych albo do playlisty. Wiersze zaznacza się myszą i klawiaturą (Ctrl, Shift, Ctrl+A, Delete).
- **Własny licznik** – odtworzenie liczy się dopiero po wysłuchaniu utworu do końca. Odtworzenia, serca i oceny są w statystykach JScript Panel 3 i są wspólne dla kopii tego samego utworu. „Najczęściej grane” to ranking wykonawców, albumów lub utworów.
- **Spokojna dolna belka** – sterowanie, cienki pasek postępu, urządzenie wyjściowe, głośność i wyłącznik czasowy (po wybranym czasie albo na końcu albumu). Pasek można zamienić na obraz utworu w trzech pasmach (basy, średnie, wysokie), którego motyw uczy się podczas słuchania.
- **Losowo tam, gdzie je włączasz** – miesza album, listę albo playlistę i niczego nie dopisuje do kolejki.
- **Statystyki** – kalendarz słuchania, podsumowanie roku, stan biblioteki, „tego dnia”. Starszą historię wczytasz z Last.fm, ListenBrainz albo z pliku CSV / JSON.
- **Kopia zapasowa** – liczniki, serca, oceny, ustawienia i historia słuchania w jednym pliku, do przywrócenia po reinstalacji lub na innym komputerze.
- **Powiadomienia o utworach**, pięć jasnych palet i okno bez paska tytułu Windows (dzięki dodatkowi UI Wizard).

## Wymagania

- Windows 10 lub 11
- [foobar2000](https://www.foobar2000.org/download) 2.x, 64-bit
- [Columns UI](https://www.foobar2000.org/components/view/foo_ui_columns) 3.3 lub nowszy
- [JScript Panel 3](https://github.com/nnyj/jscript-panel-docs/releases)
- [UI Wizard](https://github.com/The-Wizardium/UI-Wizard) (usuwa pasek tytułu Windows; lizard rysuje własne przyciski okna)
- zalecany: [Playback Statistics](https://www.foobar2000.org/components/view/foo_playcount) (data dodania dla „Ostatnio dodanych”; dotychczasowe liczniki i oceny są przejmowane przy pierwszym uruchomieniu)

## Instalacja

1. Zainstaluj foobar2000 i powyższe dodatki; jako interfejs wybierz Columns UI.
2. Pobierz [najnowsze wydanie](https://github.com/hbrtkp/foobar2000-lizard-theme/releases/latest) i rozpakuj je.
3. Zamknij foobar2000 i skopiuj folder `lizard` z `installation/3 - pliki (files)/foobar2000-v2` do folderu profilu (`%APPDATA%\foobar2000-v2`, a w instalacji przenośnej `profile` obok `foobar2000.exe`).
4. Uruchom `installation/4 - uklad (layout)/Importuj - Import.cmd` (albo zaimportuj `lizard.fcl` w Preferences → Display → Columns UI). Import zastępuje bieżący układ Columns UI.
5. Dodaj foldery z muzyką w Preferences → Media Library, a w Preferences → Display → UI Wizard ustaw Frame style na **No Border**.
6. Zalecane: szerokość linii podziału 0 (Preferences → Display → Columns UI → Layout → Misc) i wyłączony dymek powiadomień Columns UI.

Pełna instrukcja z ilustracjami, po polsku i po angielsku, to plik **`Instrukcja - Guide.html`** w paczce. **`Broszura - Brochure.html`** (także jako PDF) to przegląd w obrazkach.

## Aktualizacja

Zamknij foobar2000 i skopiuj nowy folder `lizard` na stary. Foldery `lizard\data` i `lizard\backup` zostają, więc ustawienia, historia i kopie są zachowane. Lista zmian mówi, kiedy trzeba ponownie zaimportować układ.

## Warto wiedzieć

- Pierwsze otwarcie biblioteki czyta każdy utwór raz i zapisuje listę albumów; kolejne są natychmiastowe. Tak samo działają okładki i obrazy utworów.
- Wszystko, co motyw zapisuje, jest w `lizard\data` (i `lizard\backup`) w folderze profilu.
- Okno: z otwartym panelem bocznym i prawym panelem biblioteka potrzebuje około 1024 punktów szerokości (1280 px przy skali Windows 125%, 1536 px przy 150%, 2048 px przy 200%). W węższym oknie prawy panel zwija się sam, potem panel boczny staje się paskiem ikon; najmniejsza użyteczna szerokość to około 480 punktów.
- Klawiatura sięga tam, gdzie mysz: Tab i Shift+Tab przesuwają ramkę po tym, co w panelu da się kliknąć, Enter klika.
- Ręczna konfiguracja widoku playlisty Columns UI? Wszystkie wartości są w `lizard\columns-ui\playlist-view.txt`.
- Stara lista z kolumnami nadal istnieje: prawy przycisk na playliście → „Otwórz w widoku listy”. Rysuje ją Columns UI, więc jej paska przewijania i nagłówków kolumn nie da się ostylować.
- Odczyt historii scrobbli z Last.fm wymaga klucza API, którego właściciel ma Last.fm Pro; eksport do pliku albo ListenBrainz działają bez klucza.

## Błędy i pomysły

Zgłoś je w [Issues](https://github.com/hbrtkp/foobar2000-lizard-theme/issues). Przy błędzie skryptu podaj treść okna z błędem (plik i numer wiersza) oraz wersje foobar2000, Columns UI i JScript Panel 3.

## Autor i licencja

Copyright © 2026 Hubert Kapuściński. Wszelkie prawa zastrzeżone. Bezpłatnie do użytku osobistego i niekomercyjnego; pliki możesz zmieniać na własny użytek. Publikowanie lub rozpowszechnianie lizard albo jego zmienionej wersji wymaga pisemnej zgody autora. Zobacz [LICENSE.txt](LICENSE.txt).

Ikony: [Lucide](https://lucide.dev) (ISC). Czcionki: Rubik i JetBrains Mono (SIL OFL 1.1). foobar2000, Columns UI, JScript Panel 3 i UI Wizard są osobnymi produktami ich autorów i nie są częścią paczki.

## Wsparcie

Jeśli lizard dobrze Ci służy, możesz wesprzeć jego rozwój:

- PayPal: https://www.paypal.com/paypalme/hbrtkp
- BuyCoffee: https://buycoffee.to/hbrtkp
