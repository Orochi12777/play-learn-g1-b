# ألعب وأتعلم

تطبيق ويب (PWA) لتعلّم الحروف العربية للصف الأول: يسمع الطفل ويختار الصورة، ويتتبّع الحرف بأشكاله الأربعة، ويركّب الكلمة،
ويميّز القصير من الطويل، ثم يجيب عن اختبار الدرس. يعمل بلا إنترنت بعد أول فتح.

- الكلمات والجُمل كُتبت لهذا التطبيق، والأيقونات رُسمت له (ملفات SVG أصلية).
- صور الكلمات من مجموعة Microsoft «Fluent Emoji» (النمط المسطّح، رخصة MIT؛ نص الرخصة في `docs/LICENSES/`).
- جسم الشخصية وأطرافها مأخوذة من مجموعة Kenney «Toon Characters 1» (رخصة CC0)، والرأس والملابس والهدايا أُعدّت لهذا التطبيق.
- لا نصوص ولا صور ولا أصوات من أي كتاب مدرسي.
- النطق بمقاطع صوتية قصيرة أُنتجت مرة واحدة لهذا التطبيق بمحرّك تحويل النص إلى كلام (ليست تسجيلًا لشخص)، وتعمل بلا إنترنت؛
  وإن تعذّر مقطع نطق صوتُ الجهاز العبارة نفسها.
- لا مكتبات خارجية ولا طلبات إلى أي خادم آخر.

التطبيق في مجلد `docs/` (منشور عبر GitHub Pages). الاختبارات: `node --test tests/`

---

*Play and Learn: an offline web app for first-grade Arabic letters. Words and icons are original to this project; word
pictures are Microsoft Fluent Emoji (MIT); no textbook content.*

## Credits

- Companion character: body and limbs from **Kenney, "Toon Characters 1"** (https://kenney.nl), released under
  **CC0 1.0** (public domain); head, outfits and gift items made for this project on top of it.
- Voice clips (`docs/audio/`): generated once for this project with a text-to-speech engine (synthetic voice, not a
  recording of a person); the device's own voice is used only when a clip cannot play.
- Word pictures: **Microsoft Fluent Emoji (Flat)** (https://github.com/microsoft/fluentui-emoji), **MIT License**,
  Copyright (c) Microsoft Corporation; licence text in `docs/LICENSES/fluent-emoji-MIT.txt`, and every picture's
  source is listed in `docs/LICENSES/credits.json`.
- Everything else (words, icons, code): made for this project.
