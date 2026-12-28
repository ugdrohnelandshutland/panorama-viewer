# Änderungen

Die aktive Version steht unten rechts in der Statusleiste und ausführlich unter
„Über“. Gepflegt wird sie in `js/version.js`.

Das Format folgt [Keep a Changelog](https://keepachangelog.com/de/1.1.0/),
die Nummerierung [Semantic Versioning](https://semver.org/lang/de/).

## [2.0.0] – 2026-12-28

### Geändert
- **Neues Aussehen** in Navy und Teal mit denselben Gestaltungswerten wie
  Drone Live Stream Hub und EÜDOK; Wortmarke, eigenes Icon und Linien-Icons
  statt Emojis.
- Kopf- und Statusleiste liegen neben dem Bild statt darüber, nur im Vollbild
  noch als Überlagerung. Links geben deshalb denselben Blickwinkel wieder, das
  Seitenverhältnis der Bildfläche ist aber etwas breiter als bisher.
- Knöpfe und Regler sind mindestens 48 px hoch. Auf schmalen Geräten liegen die
  Aktionen am unteren Rand, die Einstellungen fahren als Blatt von unten ein.
- Kompassmarke und Gradnetz in Teal statt Blau.
- Das Release-Zip enthält zusätzlich `icons/` und `LICENSE`.

### Neu
- **Tag- und Nachtansicht**, umschaltbar und je Gerät gespeichert; ohne Wahl
  entscheidet das Gerät. Fest vorgeben lässt sie sich mit `?theme=tag|nacht`.
- **Markierleiste** mit Farben, Rückgängig, Löschen und Fertig – bisher ging
  Rückgängig nur mit der Tastatur.
- **Vollbild** blendet die Leisten nach drei Sekunden aus.
- „Über“ und „Neuigkeiten“ in der Statusleiste.
- **App-Icon** nach dem Muster der anderen Anwendungen: Navy-Fläche, Schild in
  Teal, helles Motiv (gewölbtes Panorama) mit einem Akzentpunkt. Für den
  Browser-Tab gibt es eine vereinfachte Fassung, für den Startbildschirm ein PNG.
- MIT-Lizenz.

## [1.4.0] – 2026-08-13

### Neu
- **Kompass**, sofern die Datei eine Nordrichtung mitbringt. Oben erscheint ein
  Band mit N/NO/O/… und die Statusleiste zeigt statt „Gier 35°“ die
  Blickrichtung „Blick 35,0° NO“. Die Striche stehen nicht rechnerisch
  gleichmäßig verteilt, sondern an der Bildschirmposition, an der die jeweilige
  Himmelsrichtung in der aktuellen Projektion tatsächlich liegt – in Panini
  oder Little Planet also sichtbar ungleichmäßig.
  Ohne Angabe in der Datei bleibt der Kompass aus; geraten wird nichts, und es
  gibt bewusst keinen manuellen Schritt zum Setzen von Norden.
- **EXIF-Leser** für `GPSImgDirection` (`js/exif.js`). Bisher wurde nur der
  XMP-Textblock durchsucht; viele Kameras schreiben die Aufnahmerichtung aber
  ausschließlich in den binären EXIF-Block. Unterscheidet geografisch und
  magnetisch Nord und weist letzteres im Panel aus.
- `GPano:PoseHeadingDegrees` wurde bereits gelesen, aber nie verwendet – jetzt
  ist es die bevorzugte Quelle.

### Behoben
- Kompassband und Markierungsebene zeichneten den ersten Frame in veralteter
  Puffergröße, weil der `ResizeObserver` sich erst danach meldet. Die Größe
  wird nun unmittelbar vor dem Zeichnen abgeglichen.

## [1.3.0] – 2026-08-13

### Neu
- **Einstellbare Standzeit der Markierungen** im Einstellungs-Panel: 1, 2, 3,
  5, 10, 20, 60 Sekunden oder **dauerhaft**. Voreingestellt sind 3 Sekunden.
  Das Ausblenden nimmt das letzte Drittel der Standzeit ein, höchstens 1,2
  Sekunden. Die Standzeit wird beim Zeichnen festgehalten – eine spätere
  Änderung der Einstellung datiert bestehende Markierungen nicht um.
- **Markierungen löschen** (Taste `C` oder Schaltfläche im Panel) und
  **letzte Markierung zurücknehmen** (`Strg`+`Z`). Bei der Einstellung
  „dauerhaft“ sind sie der einzige Weg, Markierungen wieder loszuwerden.

### Geändert
- Dauerhafte Markierungen laufen ohne Animationsschleife: Sie werden nur noch
  neu gezeichnet, wenn sich die Ansicht bewegt, statt dauerhaft 60 Bilder je
  Sekunde anzufordern.

## [1.2.0] – 2026-08-13

### Neu
- **Laserpointer und Markierungen** (Taste `P`, Schaltfläche ◉). Ein
  Leuchtpunkt folgt dem Zeiger; gezogene Striche bleiben 1,5 Sekunden stehen
  und verblassen dann von selbst – wie der „verschwindende Stift“ in
  Präsentationswerkzeugen, aber ohne Aufräumen.
  Die Markierungen sind **im Panorama verankert**, nicht am Bildschirm: Sie
  bleiben beim Schwenken und Zoomen auf ihrem Motiv und verformen sich korrekt
  mit der gewählten Projektion. Im Markiermodus zeichnet die linke Maustaste,
  geschwenkt wird mit der rechten Maustaste oder gehaltener `Leertaste`.
  Farbe wählbar im Einstellungs-Panel; Markierungen erscheinen bewusst nicht
  im Export.

## [1.1.0] – 2026-08-13

### Behoben
- **Ziehen kippte die Ansicht an den Polen um.** Die Berechnung, die den
  angefassten Punkt unter dem Zeiger hält, klemmte unerreichbare Ziele mit
  `clamp()` zurecht und konnte den über den Pol gespiegelten Lösungszweig
  wählen – die Ansicht sprang dadurch um bis zu 180°. Gewählt wird nun die
  Lösung, die der aktuellen Orientierung im Raum am nächsten liegt
  (geodätischer Abstand in SO(3)). Lässt sich der Punkt prinzipiell nicht unter
  den Zeiger bringen – mit zwei Freiheitsgraden und festem Rollwinkel ist das
  an den Polen unvermeidlich –, wird gleichmäßig nach Mausweg geschwenkt und
  der Griffpunkt neu verankert.
  Gemessen an 494 640 simulierten Ziehschritten: Sprünge über 20° von 783 auf
  0, größter Einzelschritt von 180° auf 14,6°. Im Alltagsfall bleibt der
  Griffpunkt auf 0,002° genau unter dem Zeiger.

### Geändert
- Export: Die Voreinstellungen **8K** und **12K** wurden entfernt. Beliebige
  Auflösungen bleiben über die Felder für Breite und Höhe erreichbar.

### Neu
- **Versionsanzeige** in der Statusleiste, im Hilfe-Dialog und in der
  Browser-Konsole – so ist eine zwischengespeicherte alte Fassung sofort zu
  erkennen.
- Diese Datei.

## [1.0.0] – 2026-08-13

Erste Fassung.

- WebGL-2-Betrachter für equirektangulare Panoramen mit inverser Projektion pro
  Bildpunkt.
- Sieben Projektionen: rektilinear, Panini/Vedutismo (mit Distanz und
  vertikaler Kompression), zylindrisch, Mercator, stereografisch, Fischauge,
  equirektangular. Der Zoom ist einheitlich über das horizontale Blickfeld
  definiert, ein Projektionswechsel behält den Ausschnitt.
- Navigation: Ziehen, Zoom auf die Cursorposition, Doppelklick zum Zentrieren,
  Zwei-Finger-Gesten, Tastatur, Rollwinkel, weiche Bewegung, Gradnetz.
- **Hochauflösender Export** des sichtbaren Ausschnitts: blockweises Rendern
  für beliebige Größen bei geringem Speicherbedarf, Supersampling bis 4× mit
  exaktem Box-Filter, PNG/JPEG/WebP. Panoramen jenseits der maximalen
  Texturgröße werden als Kachelsatz mit überlappenden Rändern nachgeladen –
  auch über die 360°-Naht hinweg.
- Auswertung von XMP/GPano-Metadaten, manuell korrigierbare Quell-Geometrie für
  Teilpanoramen.
- Synthetisches Demo-Panorama, zur Laufzeit erzeugt.
- Verlinkbare Ansichten über URL-Parameter.
