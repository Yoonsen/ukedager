# Ukedagene i avisene

En liten nettapp som viser hvordan ukedagene skiller seg fra hverandre i norske aviser. Den bruker
Nasjonalbibliotekets korpusmotor (`https://api.nb.no/dhlab/imag/ft_bok`) og henter bare tall, aldri tekst.

## Kom i gang

```bash
npm install
npm run dev      # http://localhost:5190
npm run build    # statisk side i dist/
```

Appen går mot den offentlige API-en. Sett `VITE_API_BASE` for å bruke en annen instans.

## Publisering som PWA

`.github/workflows/deploy.yml` bygger og publiserer `dist/` til GitHub Pages ved push til `main` (som i neo-dhlab).
Slå på Pages med kilden «GitHub Actions» i repoets innstillinger. Appen har manifest og en enkel service worker,
så den kan installeres. Service workeren lagrer bare selve appen, aldri svar fra API-en, og henter alltid fra nettet
først, slik at et nytt bygg vises med en gang.

## Hva appen gjør

**Sju korpus.** Du velger et årsspenn, og appen lager ett avis-korpus per ukedag med `POST /corpus`:

```json
{"query": {"and": [{"k": "doctype", "v": "digavis"}, {"k": "weekday", "v": "1"}, {"k": "year", "from": 1950, "to": 1959}]}}
```

Ukedagene følger ISO, så 1 er mandag og 7 er søndag. Tabellen øverst viser antall aviser og ord per dag. Under
«Vis aviser per år» ser du hvor mange aviser hver dag har per år.

**Ord over uka.** Skriv ett eller flere ord, og se treff per million ord per ukedag som søyler. Du kan også velge
andel aviser som har ordet. Tellingen gjøres med `POST /counts` (`by: "corpus"`, `words`, `corpusToken`,
`doctype: ["digavis"]`), som ikke har noen dokumentgrense når `words` er gitt. Strekene på søylene er 95 %-intervaller
(Poisson for rater, Wilson for andeler). Ord klumper seg i aviser, så den reelle usikkerheten er større.

**Trender per ukedag.** Ett ord gir sju linjer i ett kall: `POST /near_query` med `mode: "year-count"` og alle sju
`corpusTokens`. Du kan glatte med glidende snitt, og år der en dag har få aviser vises som hull.

**Typiske ord.** For hver ukedag finner appen ordene som skiller den fra de seks andre dagene samlet:

- **Log-odds med informativ Dirichlet-prior** (Monroe, Colaresi og Quinn 2008, «Fightin' Words»). Prioren er
  ordets frekvens i hele uka, med styrke α₀. Listene sorteres etter z-verdien (log-odds delt på standardfeilen).
- **PMI(ord, dag)** = log₂ p(ord | dag) / p(ord), vist ved siden av som et enklere mål.

Ordlistene hentes med `POST /vocab`. Den tar høyst 50 000 dokumenter per kall (over det svarer den 413), og høyst
500 000 rader. Appen gjør derfor slik:

1. Antall aviser per år og ukedag hentes fra en årstelling av «og».
2. Hvert ukedagskorpus deles i biter på noen år, hver bit under 48 000 aviser og omtrent like store.
3. For hver bit lages et eget korpus, og `/vocab` henter de `topN` vanligste formene (standard 50 000).
4. Listene legges sammen per ukedag.

`/vocab` kutter sjeldne ord på to måter:

- Former som bare forekommer én gang i hele samlingen, har ingen rad. De telles bare i `tokens` og `unmappedTf`.
- `topN` gir de N vanligste formene i hver bit. Avisene har svært mange former, mest på grunn av OCR-støy. Et tiår
  med lørdagsaviser har over 20 millioner, så det er alltid et kutt.

Et ord som mangler i en bit som ble kuttet, kan likevel finnes der, bare under kuttet. Appen tar derfor bare med
ord som er blant de `topN` vanligste i alle kuttede biter. Mangler ordet i en bit som ikke ble kuttet, er tallet 0.
Dermed er alle tall i tabellene eksakte, men sjeldnere ord faller ut. Øk `topN` for å få med flere.

## Søndag

Samlingen har få søndagsaviser. For 1950–1959 er det 438, mot 53 000–70 000 for de andre dagene. De er få før
1980-tallet, men også senere har samlingen langt færre av dem. Appen håndterer dette slik:

- Den viser en tydelig melding når søndag har under en femtedel av en vanlig dag.
- Prioren trekker ord med lite data mot gjennomsnittet for uka, og varianten i z-verdien tar hensyn til antallet. Et
  ord må derfor være mye vanligere om søndagen for å komme høyt. α₀ settes som en andel av den minste dagen (1 %,
  10 % eller 100 %, standard 10 %). Da merkes prioren for søndag, men knapt for de store dagene.
- PMI har ingen slik demping og bør leses med forsiktighet for søndag.

Les dagsprofilene med det i tankene: de preges av hvilke titler som kommer ut den dagen. I 1950–1959 er de fleste
søndagsavisene en kristen ukeavis, og torsdag preges av en engelskspråklig norsk-amerikansk avis.
- I trendene vises ikke år der en dag har færre enn 20 aviser (kan endres).

## Filer

- `src/api.ts`: kall mot korpusmotoren, med cache for økten og venting ved 503 (etter mønster fra neo-dhlab).
- `src/corpora.ts`: de sju ukedagskorpusene og dekningen per år.
- `src/stats.ts`: sammenslåing av ordlister, log-odds med prior, PMI, intervaller og oppdeling i biter.
- `src/components/`: visningene og to enkle SVG-diagrammer.

## Lisens

MIT.
