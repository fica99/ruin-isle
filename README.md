# Ruin Isle

Маленькое 3D-приключение в браузере: остров, старые руины, герой с мечом.

![Герой в красном плаще бежит по тропе к руинам](docs/history/3-ruin-isle/look-1-path.webp)

**[Играть](https://ficarolls.github.io/ruin-isle/)** в браузере на компьютере или телефоне.

Сейчас это проба: один кусок острова примерно на 2–3 минуты. Из неё вырастет большая игра.

## Как запустить

```
npm ci
npm run build
npm run serve
```

Открой http://127.0.0.1:4200. Управление описано в [BRIEF.md](BRIEF.md).

## Что где лежит

| Где | Что внутри |
|---|---|
| [docs/plan.md](docs/plan.md) | План большой игры |
| [docs/ftue.md](docs/ftue.md) | FTUE: первый запуск, пролог в храме и меню |
| [docs/wishes.md](docs/wishes.md) | Что хочет улучшить автор |
| [docs/decisions.md](docs/decisions.md) | Что уже решено |
| [docs/architecture.md](docs/architecture.md) | Как устроен код |
| [docs/known-issues.md](docs/known-issues.md) | Известные ошибки |
| [docs/history.md](docs/history.md) | Журнал: две прошлые пробы и эта |
| [CREDITS.md](CREDITS.md) | Чужие файлы и их лицензии |
| `src/` | Код игры |
| `public/` | Страница, стили, модели |
| `tools/` | Скрипты Blender, которые делают модели |
| `test/`, `check.py` | Тесты правил и проверка в браузере |

Курс, план продаж и две прошлые игры лежат в [ai-3d-game-course](https://github.com/ficarolls/ai-3d-game-course).
