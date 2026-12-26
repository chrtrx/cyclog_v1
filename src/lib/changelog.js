// Changelog für das „Was ist neu"-Fenster.
// Neueste Version oben. Bei jedem Release eine neue Gruppe mit höherem `v`
// voranstellen – Nutzer sehen beim Öffnen alle Einträge, die neuer sind als
// die zuletzt von ihnen gesehene Version.
// item = ['new' | 'fix' | 'change', 'Text']
export const CHANGELOG = [
  {
    v: 30,
    date: '26.12.2026',
    items: [
      ['new', 'Zahl am App-Symbol: Wie bei Mail steht jetzt auf dem Cyclog-Symbol, wie viele Tracker überfällig sind – auch ohne die App zu öffnen. Sie zieht bei jeder Benachrichtigung mit und verschwindet, sobald alles erledigt ist'],
    ],
  },
  {
    v: 29,
    date: '26.12.2026',
    items: [
      ['new', 'Kacheln oben im Start-Bildschirm: Was als Nächstes ansteht (mit Rad und Restkilometern), wie viel du auf der Rolle gefahren bist, und wie viele Tracker bald fällig sind. Die oberste Kachel führt direkt zum Tracker'],
    ],
  },
  {
    v: 28,
    date: '26.12.2026',
    items: [
      ['fix', 'Rollen-Kilometer aus der Vergangenheit wurden nicht erkannt: Das Indoor-Kennzeichen kam nur an neue Fahrten, bestehende blieben außen vor. Der Strava-Abgleich trägt es jetzt nach'],
      ['fix', 'Stunden-Tracker konnten ab rund 1.000 erfassten Fahrten eine zu niedrige Basis bekommen und zu früh anschlagen – die Fahrten werden jetzt vollständig geladen'],
    ],
  },
  {
    v: 27,
    date: '24.11.2026',
    items: [
      ['change', 'Rollen-Kilometer laufen jetzt ohne Zutun: Ordne die Einheit in Strava dem Rad zu, das draufstand – Cyclog erkennt am Strava-Eintrag selbst, dass es eine Indoor-Fahrt war. Kein Aufstecken und kein Umschalten mehr in der App'],
      ['change', 'Pro Tracker nur noch ein Haken „Indoor mitzählen" (Räder → Rad → Indoor). Kette an lassen, Bremsen und Reifen abschalten – die verschleißen drinnen nicht'],
      ['fix', 'Die Rolle als eigenes Rad samt Aufsteck-Verlauf ist entfallen. Sie verlangte einen Schalter, den man beim Radwechsel vergessen konnte, und dann landeten die Kilometer still auf der falschen Kette'],
    ],
  },
  {
    v: 25,
    date: '30.10.2026',
    items: [
      ['new', 'Feedback (Mehr → Feedback): Fehler, Ideen und Lob direkt aus der App heraus melden. Gerät und App-Version gehen automatisch mit, damit sich ein Fehler auch nachstellen lässt'],
      ['new', 'Indoor-Modus direkt am Rad (Räder → Rad → Indoor): Einschalten, wenn das Rad auf der Rolle steht, und per Haken festlegen, welche Tracker dabei mitzählen sollen – Kette ja, Bremsbeläge nein'],
      ['new', 'Einstiegsseite unter /start: erklärt, was Cyclog ist, und zeigt je nach Gerät, wie man die App auf den Home-Bildschirm legt – der Link für neue Tester'],
    ],
  },
  {
    v: 24,
    date: '30.10.2026',
    items: [
      ['new', 'Rolle (Mehr → Rolle): Ordne deine Zwift Hub einmal zu und lege fest, welches Rad daraufsteht. Die Kilometer vom Indoor-Training zählen dann auf dessen Kette mit'],
      ['new', 'Wechselverlauf der Rolle: Steckst du ein anderes Rad auf, bleibt nachvollziehbar, welches Rad von wann bis wann draufstand – und wie viele Rollen-Kilometer dabei zusammenkamen'],
      ['new', 'Je Tracker einstellbar, ob die Rolle mitzählt. Voreingestellt ist der Antrieb (Kette, Kassette); Bremsen, Reifen und Fahrwerk verschleißen drinnen nicht und bleiben außen vor'],
      ['new', 'Neues Rad anlegen: Ist Strava verbunden, stehen deine Räder dort direkt zur Auswahl. Einmal antippen setzt Name, km-Stand und die Verknüpfung – ab dann werden Fahrten dieses Rads automatisch gutgeschrieben'],
      ['fix', 'Einen gelöschten Tracker wiederherzustellen hat bisher sein Stunden-Intervall und den Stundenstand verloren – beides kommt jetzt mit zurück'],
    ],
  },
  {
    v: 23,
    date: '16.09.2026',
    items: [
      ['fix', 'Oberer Bildschirmrand: iOS legt seit dem Update einen Weichzeichner über den Streifen bei Uhr und Akku, und der reicht in die App hinein. Abschalten lässt er sich nicht – die Kopfzeile beginnt jetzt darunter, sodass nur noch einfarbiger Hintergrund in dem Streifen liegt'],
    ],
  },
  {
    v: 22,
    date: '16.09.2026',
    items: [
      ['fix', 'Tablet: Die gesamte Oberfläche war unscharf. Sie wurde bisher als Ganzes hochskaliert – auf iPad-Safari wird dabei das fertige Bild vergrößert statt neu gezeichnet, und über Kopfzeile und Navigationsleiste verwischt alles. Die Schrift wächst jetzt echt mit, statt vergrößert zu werden: gleiche Größe wie vorher, aber gestochen scharf'],
      ['new', 'Der Kalender zeigt jetzt jede einzelne Fahrt: Tag antippen und du siehst „+12,0 km · Madone SL6" – noch einmal antippen und die Fahrt klappt auf mit Wetter, Intensität, Ø-Watt, Fahrzeit, Schnitt und Höhenmetern'],
      ['fix', 'Oberer Bildschirmrand war seit dem iOS-Update unscharf: Die App legte sich unter Uhr und Akku, und ihr fehlte eine feste Hintergrundfarbe – daraufhin legte iOS eine eigene Weichzeichnung über den Bereich. Die Statusleiste gehört jetzt dem System, die App beginnt sauber darunter und hat eine echte Grundfarbe'],
      ['fix', 'Die Farbe der Statusleiste folgt jetzt der gewählten Darstellung statt immer dunkelblau zu bleiben'],
      ['fix', 'Der Schriftzug „CYCLOG" in der Kopfzeile wirkte unscharf: Der weiche Schein lag auch über den Punkten selbst und war breiter als sie. Der Schein liegt jetzt nur noch dahinter, die Punkte stehen pixelgenau'],
    ],
  },
  {
    v: 21,
    date: '01.09.2026',
    items: [
      ['new', 'Neue Darstellung „Schwarz-Weiß" (Mehr → Darstellung): einfarbige Oberfläche, Rot allein für den Schriftzug; fällige Wartungen leuchten stattdessen hell auf'],
      ['change', 'Fortschritt am Tracker jetzt als Punktreihe statt als durchgezogener Balken – abzählbar statt nur farbig'],
      ['change', 'Darstellung wird nicht mehr umgeschaltet, sondern gewählt: Blau, Schwarz-Weiß oder Hell'],
    ],
  },
  {
    v: 20,
    date: '31.08.2026',
    items: [
      ['change', 'Neuer Schriftzug: „CYCLOG" wird als leuchtendes Punktraster gezeichnet – mit weichem Schein und einem leichten Schimmern, das von links nach rechts über die Buchstaben wandert'],
      ['fix', 'Tablet: Die App nutzt jetzt die volle Bildschirmbreite – keine leeren Balken mehr links und rechts. Die Tracker stehen dort in zwei Spalten'],
    ],
  },
  {
    v: 19,
    date: '31.08.2026',
    items: [
      ['fix', 'Tablet: Schrift und Bedienelemente waren für den großen Schirm zu klein – die Oberfläche wird jetzt passend hochskaliert (iPad quer +25 %, hoch +15 %); auf dem Handy ändert sich nichts'],
    ],
  },
  {
    v: 18,
    date: '13.08.2026',
    items: [
      ['change', 'Setups komplett vereinfacht: zeigt nur noch die verbauten Teile deines Rads und darunter, was sich wann geändert hat (inkl. Zeitraum bei ausgebauten Teilen). Vergleich und von Hand angelegte Setups sind entfallen'],
      ['new', 'Datensicherung (Mehr → Datensicherung): alle Daten als Excel-Tabelle oder Volldatei sichern'],
      ['change', '„Fit" ist von der unteren Leiste nach Mehr → Werkzeuge umgezogen; die Leiste hat jetzt drei klare Bereiche'],
      ['fix', 'Tablet im Querformat: Inhalt nutzt die Breite besser, Kopfzeilen sind flacher, Navigationsleiste und Seite laufen nicht mehr auseinander'],
    ],
  },
  {
    v: 17,
    date: '13.08.2026',
    items: [
      ['new', 'Neue Auswertung „Nutzung" (Mehr → Nutzung): zeigt, welche Funktionen du am häufigsten brauchst – Aktionen rückwirkend aus deinen Daten, Seitenaufrufe ab jetzt'],
      ['new', 'Zeitraum wählbar: 30 Tage, 90 Tage oder gesamt; Erfassung der Seitenaufrufe jederzeit abschaltbar'],
    ],
  },
  {
    v: 16,
    date: '23.07.2026',
    items: [
      ['new', 'Neuer Kalender (Mehr → Kalender): Wartungen, Rennen, Defekte und die voraussichtliche Fälligkeit deiner Tracker in einer Monatsübersicht'],
      ['new', 'Einträge direkt im Kalender anlegen – Rennen, Wartung, Defekt, Sturz, Panne oder Notiz; sie erscheinen automatisch auch im Renntagebuch bzw. in der Rad-Historie'],
    ],
  },
  {
    v: 15,
    date: '23.07.2026',
    items: [
      ['fix', 'Stunden-Tracker zählten bei „überfällig / bald fällig" oben auf der Startseite nie mit – jetzt fließen die Fahrstunden dort ein'],
      ['fix', 'Fahrstunden konnten bei vielen Fahrten zu niedrig sein (nur die letzten 1.000 Fahrten wurden gezählt) – die Summe kommt jetzt vollständig aus der Datenbank'],
      ['change', 'Startseite spürbar flotter: Verschleiß-Auswertung und Rad-Sortierung werden nur noch bei echten Datenänderungen neu berechnet, Fahrstunden aller Räder kommen in einer statt vieler Abfragen'],
    ],
  },
  {
    v: 14,
    date: '21.07.2026',
    items: [
      ['new', 'Neuer Belastungs-Balken am Tracker: EIN Balken zeigt Fortschritt + Intensitäts-Anteile (hart/mittel/locker), Wetter als Zeile darunter – Segment antippen für Details („Hart: 620 km · davon 30 % Regen")'],
      ['new', 'Intensität wird aus Strava erkannt (Watt, sonst Puls/Tempo, relativ zu deinem 90-Tage-Schnitt) – die „Wie war die Fahrt?"-Abfrage ist vorausgefüllt, du bestätigst nur noch'],
      ['new', 'Ø-Watt am Tracker, in der Historie und der Gesamt-Statistik („1.240 km · Ø 205 W")'],
      ['change', 'Intensitäts-Stufe „Gemischt" heißt jetzt „Mittel"'],
      ['fix', 'Stunden-Tracker zählen jetzt wirklich: Fahrzeiten kommen aus Strava (inkl. nachgeladener Historie) – z. B. „Powermeter-Batterie 380 h" läuft ab sofort mit'],
      ['fix', 'Bearbeiten eines Stunden-Trackers (z. B. Notiz ändern) setzt den Zähler nicht mehr ungewollt auf 0'],
      ['fix', 'Mitteilungs-Seite: Titel überlappte den „Alle löschen"-Knopf'],
      ['new', 'Wird eine Aktivität auf Strava nachträglich einem anderen Rad zugeordnet, wandert die Bedingungs-Abfrage (oder deine schon gegebene Antwort) automatisch mit aufs richtige Rad'],
    ],
  },
  {
    v: 13,
    date: '20.07.2026',
    items: [
      ['new', 'Tracker jederzeit zurücksetzen: „✓ Erledigt – Zähler neu starten" im Bearbeiten-Fenster (z. B. Schrauben nachgezogen)'],
      ['new', 'Statistik je Tracker-Durchlauf: Laufleistung + Bedingungen werden beim Abschließen gespeichert – sichtbar in der Historie und als Gesamt-Statistik je Rad'],
      ['new', 'Wettkampf-Fenster: Nach der „Wie war die Fahrt?"-Abfrage öffnet sich bei erkannten Rennen direkt der Renntagebuch-Dialog'],
      ['new', 'Renntagebuch-Vorlage erweitert: Zeit, Gefühl/Tagesform und Learnings'],
      ['fix', 'Überlappende Banner behoben: Mitteilungs-Toast rückt unter den „Neue Version"-Banner statt darüber zu liegen'],
    ],
  },
  {
    v: 12,
    date: '09.07.2026',
    items: [
      ['new', 'Neue Frage „Wie war die Fahrt?" nach erkannten Ausfahrten: Wetter (Trocken/Nass/Regen) und Intensität (Locker/Gemischt/Hart) eintragen'],
      ['new', 'Tracker zeigen jetzt eine Verschleiß-Auswertung an, z.B. „🌧️ 22% Regen · 🔴 38% Hart", inkl. Fazit beim Abschließen'],
    ],
  },
  {
    v: 11,
    date: '09.07.2026',
    items: [
      ['new', 'Cyclog lernt aus deiner Wartungs-Historie: Beim Anlegen eines Trackers schlägt er dir dein tatsächliches Intervall vor, wenn es deutlich vom Standard abweicht'],
    ],
  },
  {
    v: 10,
    date: '09.07.2026',
    items: [
      ['new', 'Neuer Tab „Historie" bei jedem Rad: zeigt Wartungen und Bike-Fit-Änderungen chronologisch in einer gemeinsamen Zeitleiste'],
    ],
  },
  {
    v: 9,
    date: '09.07.2026',
    items: [
      ['new', 'Wettkampf-Erkennung: markierst du eine Strava-Aktivität als Wettkampf, schlägt Cyclog dir im Renntagebuch (Mehr → Rennen) ein vorausgefülltes Formular vor'],
    ],
  },
  {
    v: 8,
    date: '03.07.2026',
    items: [
      ['new', 'Eigene Tracker: Über „＋ Eigenen Tracker erstellen" kannst du jetzt eigene Wartungen mit Symbol, Name und Intervall anlegen'],
    ],
  },
  {
    v: 7,
    date: '02.07.2026',
    items: [
      ['new', 'Bike-Fit hat jetzt einen eigenen Tab „Fit" in der unteren Navigation'],
      ['new', 'Bike-Fit speichert automatisch – kein Speichern-Button mehr nötig'],
      ['new', 'Bike-Fit: kompakte Live-Vorschau bleibt beim Scrollen oben sichtbar'],
      ['change', 'Geometrie wird nur noch im Bike-Fit bearbeitet – die Rad-Details zeigen sie an und verlinken dorthin'],
      ['change', '„Mehr" ist in Werkzeuge und Einstellungen gegliedert; Bike-Fit startet aufgeräumt (nur Rahmen-Geometrie offen)'],
    ],
  },
  {
    v: 6,
    date: '02.07.2026',
    items: [
      ['change', 'Bike-Fit: MTB-Zeichnung näher an der Realität – Federgabel mit Standrohren & Casting, Dropper-Sattelstütze, Riser-Lenker mit Griff, Sitzrohr-Überstand'],
    ],
  },
  {
    v: 5,
    date: '02.07.2026',
    items: [
      ['new', 'Bike-Fit: Körpermaße eintragen (Größe, Innenbeinlänge, Rumpf, Arm) – die Fahrer-Silhouette nutzt deine echten Maße'],
      ['new', 'Bike-Fit: Sitzwinkel live – Rumpf-, Hüft-, Knie- (Kurbel unten) und Schulterwinkel mit Ideal-Hinweisen'],
    ],
  },
  {
    v: 4,
    date: '02.07.2026',
    items: [
      ['new', 'Bike-Fit: Fahrer-Silhouette einblendbar (🚴) – zeigt die Sitzposition direkt auf dem Rad, 1:1 aus deiner Geometrie berechnet'],
      ['new', 'Bike-Fit: Sitzhöhen-Empfehlung aus der Innenbeinlänge (LeMond-Formel) mit Abgleich zu deinem Wert'],
    ],
  },
  {
    v: 3,
    date: '01.07.2026',
    items: [
      ['change', 'Bike-Fit: Steuerrohr-Partie überarbeitet – Unterrohr setzt unten am Steuerrohr an (echte Rahmenform), Gabelkrone, Spacer & Ahead-Kappe sichtbar, Bremsgriff sitzt auf der Lenkerkurve'],
    ],
  },
  {
    v: 2,
    date: '01.07.2026',
    items: [
      ['change', 'Bike-Fit: deutlich realistischere Zeichnung – Speichen, Reifen in echter Breite, Kette mit Kettenblatt & Kassette, beide Kurbeln mit Pedalen, realistischer Sattel, Gabel mit echtem Vorlauf, Bremsgriffe; MTB mit Bremsscheiben'],
    ],
  },
  {
    v: 1,
    date: '01.07.2026',
    items: [
      ['new', 'Bike-Fit: dein Rad wird maßstabsgetreu gezeichnet – Rennrad & MTB im bike-stats-Stil'],
      ['new', 'Zwei Räder vergleichen: überlagerte Zeichnung + Tabelle mit Abweichungen'],
      ['new', 'Vergleichs-Ansichten „Rahmen" und „Cockpit / Position" (Sattel & Lenker ab Tretlager)'],
      ['new', 'Ausrichtung des Vergleichs: Tretlager, Hinterrad, Vorderrad oder Boden'],
      ['new', 'Zeichnung als Bild teilen oder speichern'],
      ['fix', 'Geometrie speichern funktioniert wieder (Rad-Details & Bike-Fit)'],
      ['fix', 'Minus-Werte lassen sich in den Geometrie-Feldern eingeben'],
      ['new', '„Update verfügbar"-Hinweis, wenn eine neue Version bereitsteht'],
    ],
  },
]

export const APP_VERSION = CHANGELOG.length ? CHANGELOG[0].v : 0
