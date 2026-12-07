# Как подать в Chrome Web Store

1. Собрать ZIP: `npm run models` (если моделей нет), затем `npm run pack`. Получится `dist/tirgum-<версия>.zip`.
2. Developer Dashboard → **Add new item** → загрузить ZIP.
3. **Store listing**: тексты и картинки из `listing-ru.md`, скриншоты из `screenshots/`.
4. **Privacy practices**: ответы из `review-answers.md`, ссылка на `privacy-policy.md`.
5. **Distribution**: видимость Public или Unlisted (только по ссылке), все страны.
6. На аккаунте должна быть включена двухэтапная проверка Google, иначе отправить нельзя.
7. **Submit for review**. Проверка обычно занимает от нескольких дней до пары недель; первая подача и широкий доступ к сайтам проверяются дольше.

Каждая следующая загрузка требует новой версии в `package.json` и `src/manifest.json` (их сверяет `npm run pack`).
