# Fonts

`vazirmatn-frage.woff2` is [Vazirmatn](https://github.com/rastikerdar/vazirmatn) v33.0.3 (SIL Open Font License 1.1, see `Vazirmatn-OFL.txt`),
reduced to what Frage shows so every page stays small (about 34 KB, all weights 400–800):

```sh
npm pack vazirmatn@33.0.3 && tar -xzf vazirmatn-33.0.3.tgz
python3 -m fontTools.varLib.instancer "package/fonts/variable/Vazirmatn[wght].ttf" wght=400:800 -o v.ttf
pyftsubset v.ttf --flavor=woff2 --no-hinting --desubroutinize --output-file=vazirmatn-frage.woff2 \
  --layout-features='kern,mark,mkmk,init,medi,fina,isol,liga,rlig,calt,ccmp,locl' \
  --unicodes="U+0020-007E,U+00A0,U+00AB,U+00B7,U+00BB,U+00C4,U+00D6,U+00DC,U+00DF,U+00E4,U+00E9,U+00F6,U+00FC,U+00D7,U+060C,U+061B,U+061F,U+0621-063A,U+0640-064B,U+064C-0652,U+0654,U+066A-066C,U+0670,U+067E,U+0686,U+0698,U+06A9,U+06AF,U+06C0,U+06CC,U+06F0-06F9,U+200C-200F,U+2013-2014,U+2018-201E,U+2022,U+2026,U+2066-2069,U+2190-2193,U+2212,U+2713"
```
