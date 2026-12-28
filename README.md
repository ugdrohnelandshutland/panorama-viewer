# Panorama Viewer

Ein Betrachter für equirektangulare Panoramen im Browser – in der Tradition von
[Panini](https://sourceforge.net/projects/pvqt/) und
[FSPViewer](https://www.fsoft.it/FSPViewer/): frei wählbare Projektion,
flüssiges Schwenken und Zoomen und ein **hochauflösender Export des aktuell
sichtbaren Ausschnitts**.

Keine Abhängigkeiten, kein Build-Schritt – reines WebGL 2 und ES-Module.

Gehört zu den Werkzeugen der [UG Drohne Landshut Land](https://github.com/ugdrohnelandshutland)
und teilt sich die Gestaltung mit dem
[Drone Live Stream Hub](https://github.com/ugdrohnelandshutland/drone-live-stream-hub) und
[EÜDOK](https://github.com/ugdrohnelandshutland/euedok). Geöffnete Bilder bleiben im Browser
und werden nicht hochgeladen.

## Starten

```bash
./start.sh              # startet einen lokalen Server auf Port 8000
# oder
python3 -m http.server 8000
```

Dann <http://localhost:8000> öffnen. (Ein Server ist nötig, weil ES-Module über
`file://` vom Browser blockiert werden.)

Anschließend ein Panorama per **Bild öffnen …** wählen oder einfach ins Fenster
ziehen. Ohne eigenes Bild liefert **Demo-Panorama** ein synthetisches Testbild
mit Gradnetz, Horizont und senkrechten Kanten – ideal, um die Projektionen zu
vergleichen.

## Bedienung

| Eingabe | Wirkung |
|---|---|
| Ziehen | Im Panorama bewegen (der angefasste Punkt bleibt unter dem Zeiger) |
| Mausrad | Zoomen auf die Cursorposition |
| Doppelklick | Punkt zentrieren |
| Zwei Finger | Zoomen und verschieben |
| Pfeiltasten | Blickrichtung ändern |
| `+` / `−` | Zoomen |
| `[` / `]` | Bild rollen |
| `1` … `7` | Projektion wählen |
| `P` | Laserpointer &amp; Markieren an/aus |
| `C` / `Strg`+`Z` | Markierungen löschen / letzte zurücknehmen |
| `R` | Ansicht zurücksetzen |
| `E` | Export-Dialog |
| `O` | Bild öffnen |
| `S` | Einstellungen |
| `G` | Gradnetz |
| `L` | Link zur aktuellen Ansicht kopieren |
| `F` | Vollbild |

## Projektionen

Der Zoom ist bei allen Projektionen einheitlich über das **horizontale
Blickfeld** definiert, ein Wechsel der Projektion behält den Bildausschnitt also
bei.

| # | Projektion | Eigenschaft |
|---|---|---|
| 1 | Rektilinear | Echte Perspektive, alle Geraden bleiben gerade; jenseits von ~120° stark gedehnt |
| 2 | Panini (Vedutismo) | Senkrechte und radiale Linien bleiben gerade – der Klassiker für 120–180° |
| 3 | Zylindrisch | Senkrechte gerade, Horizont gerade |
| 4 | Mercator | Wie zylindrisch, aber winkeltreu in der Höhe |
| 5 | Stereografisch | Winkeltreu; nach unten gerichtet der „kleine Planet“ |
| 6 | Fischauge | Äquidistant, kompakter Rundumblick |
| 7 | Equirektangular | Die flache Quellansicht (Länge/Breite linear) |

Panini besitzt zwei Regler im Einstellungs-Panel: **Distanz** *d*
(0 = rektilinear, 1 = klassisches Panini, → 2 = zunehmend zylindrisch) und
**vertikale Kompression** (1 = senkrechte Linien exakt gerade, 0 = perspektivische
Höhen).

## Kompass

Bringt die Datei eine Nordrichtung mit, erscheint oben ein Kompassband und die
Statusleiste zeigt statt des Gierwinkels die Blickrichtung, etwa
`Blick 35,0° NO`. Die Striche stehen nicht gleichmäßig verteilt, sondern genau
dort, wo die jeweilige Himmelsrichtung in der aktuellen Projektion liegt — in
Panini oder Little Planet also sichtbar ungleichmäßig.

Als Quelle dient `GPano:PoseHeadingDegrees` aus dem XMP-Block, ersatzweise
`GPSImgDirection` aus EXIF; bei magnetischem Bezug weist das Panel das aus.
Fehlt beides, bleibt der Kompass aus — geraten wird nichts, und es gibt bewusst
keinen manuellen Schritt zum Setzen von Norden. Bei steilem Blick (über 70°) und
stark gedrehtem Bild (über 20° Rollwinkel) blendet sich das Band aus, weil ein
waagerechtes Band dort nichts Sinnvolles mehr aussagt.

## Laserpointer und Markierungen

Taste `P` schaltet den Markiermodus ein. Ein Leuchtpunkt folgt dem Zeiger, und
gezogene Striche bleiben stehen, bevor sie von selbst verblassen — gedacht
zum Zeigen beim Vorführen, ohne hinterher aufräumen zu müssen.

Wie lange eine Markierung sichtbar bleibt, stellt **Sichtbar für** im Panel ein:
1 bis 60 Sekunden oder **dauerhaft**. Dauerhafte Markierungen verschwinden erst
mit `C` (alle löschen) oder `Strg`+`Z` (letzte zurücknehmen).

Die Markierungen hängen an Länge und Breite im Panorama, nicht am Bildschirm:
Ein Kringel bleibt auf seinem Motiv, auch wenn weitergeschwenkt, gezoomt oder
die Projektion gewechselt wird, und verformt sich dabei korrekt mit.

Im Markiermodus zeichnet die linke Maustaste. Geschwenkt wird mit der rechten
Maustaste oder gehaltener `Leertaste`, gezoomt weiterhin mit dem Mausrad. Die
Farbe lässt sich im Einstellungs-Panel wählen. In den Export gehen die
Markierungen bewusst **nicht** ein — der liefert das saubere Bild.

## Export

Der Export rendert den sichtbaren Ausschnitt **neu** – mit identischem Blickfeld,
aber in beliebiger Auflösung, direkt aus den Originaldaten des Panoramas. Er ist
also nicht auf die Bildschirmauflösung beschränkt.

* **Voreinstellungen** für 1×/2×/4×/8× der Ansicht sowie 4K Breite; darüber
  hinaus ist jede Größe über die Felder für Breite und Höhe frei wählbar.
* **Supersampling** (bis 4×) rechnet mit einem exakten Box-Filter herunter und
  liefert saubere Kanten auch bei feinen Strukturen.
* **PNG, JPEG oder WebP**; der Dateiname enthält Projektion, Blickrichtung und
  Blickfeld.
* Die Ausgabe wird blockweise gerendert, sehr große Bilder brauchen daher kaum
  Arbeitsspeicher. Der Hinweistext im Dialog warnt, sobald die gewünschte Breite
  die tatsächliche Detailauflösung der Quelle übersteigt.

Ist das Panorama größer als die maximale Texturgröße der Grafikkarte (meist
8192–16384 px), wird für die Anzeige eine verkleinerte Fassung verwendet – der
Export lädt beim ersten Aufruf automatisch die Originaldaten als Kachelsatz nach
(mit überlappenden Rändern, auch über die 360°-Naht hinweg, damit keine
Kachelkanten sichtbar werden).

## Quellbilder

* **Equirektangular** (Länge/Breite), Seitenverhältnis 2:1 für volle Kugeln.
* **Teilpanoramen** werden unterstützt: Ohne Metadaten wird 360° horizontal
  angenommen und die vertikale Abdeckung aus dem Seitenverhältnis abgeleitet;
  im Panel lassen sich Quell-FOV und vertikaler Versatz frei korrigieren.
* **XMP/GPano-Metadaten** (Google Street View, Hugin, PTGui) werden ausgewertet:
  `FullPanoWidthPixels`, `CroppedArea…` usw. bestimmen dann die exakte Lage des
  Ausschnitts auf der Kugel, `PoseHeadingDegrees` die Nordrichtung.
* **EXIF** wird auf `GPSImgDirection` geprüft, wenn XMP keine Richtung nennt.

## URL-Parameter

Ansichten lassen sich verlinken (Taste `L` kopiert den Link zur aktuellen Ansicht):

```
?img=pfad/panorama.jpg&proj=1&yaw=35&pitch=-8&fov=140&d=1&vc=1&grid=1&bg=2
```

`theme` (`tag` oder `nacht`), `img` (URL des Bildes), `demo=1` (Testbild), `proj` (0–6), `yaw`, `pitch`,
`roll`, `fov` (Grad), `d`/`vc` (Panini), `grid`, `bg` (0 dunkel, 1 schwarz, 2 kariert).

## Aufbau

```
index.html          Oberfläche
CHANGELOG.md        Änderungen je Version (technisch)
css/style.css       Gestaltung, Farbwerte für Tag und Nacht
icons/              App-Icon (icon.svg), Tab-Icon (favicon.svg), Homescreen-PNG, Icon-Sprite
js/version.js       Versionsnummer (einzige Quelle)
js/changelog.js     „Neuigkeiten“ in der Anwendung
js/main.js          UI-Logik, Dialoge, Tastatur
js/viewer.js        WebGL-Renderer, Kamera, Maus-/Touch-Steuerung
js/shaders.js       GLSL (inverse Projektion, Kachel-Sampling, Gradnetz)
js/projections.js   Projektionsmathematik (Spiegelbild des Shader-Codes)
js/loader.js        Bild laden, XMP/GPano lesen, Kachelung
js/exif.js          EXIF-Aufnahmerichtung (GPSImgDirection)
js/compass.js       Kompassband
js/exporter.js      Blockweiser Export mit Supersampling
js/pointer.js       Laserpointer und verblassende Markierungen
js/demo.js          Synthetisches Testpanorama
```

Voraussetzung ist ein Browser mit WebGL 2 (Chrome, Edge, Firefox, Safari 15+).

## Version

Die laufende Version steht unten rechts in der Statusleiste, ausführlich unter
„Über“ und in der Browser-Konsole. Weicht sie nach einem
Update von der Nummer in `js/version.js` ab, liefert der Browser eine
zwischengespeicherte Fassung aus — dann mit `Strg`+`Umschalt`+`R` neu laden.
Was sich je Version geändert hat, steht in [CHANGELOG.md](CHANGELOG.md).

## Lizenz

[MIT](LICENSE)
