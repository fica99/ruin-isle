# Ruin Isle

Маленькое 3D-приключение в браузере: остров, старые руины, герой с мечом.

![Герой в красном плаще бежит по тропе к руинам](docs/history/3-ruin-isle/look-1-path.webp)

**[Играть](https://fica99.github.io/ruin-isle/)** в браузере на компьютере или телефоне.

Сейчас это проба: один кусок острова примерно на 2–3 минуты. Из неё вырастет большая игра.

## Прошлые пробы

До Ruin Isle мы сделали две маленькие игры. В них тоже можно поиграть:

- **[Planet Snake](https://fica99.github.io/ruin-isle/demos/planet-snake/)**: хвост из друзей на маленькой планете.
- **[Island Horde](https://fica99.github.io/ruin-isle/demos/island-horde/)**: герой на острове против толпы монстров.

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
| [docs/wishes.md](docs/wishes.md) | Что хочет улучшить автор |
| [docs/decisions.md](docs/decisions.md) | Что уже решено |
| [docs/known-issues.md](docs/known-issues.md) | Известные ошибки |
| [docs/history.md](docs/history.md) | Журнал: две прошлые пробы и эта |
| [CREDITS.md](CREDITS.md) | Чужие файлы и их лицензии |
| `src/` | Код игры |
| `public/` | Страница, стили, модели |
| `demos/` | Две прошлые игры. `npm run demos` собирает их рядом с главной |
| `tools/` | Скрипты Blender, которые делают модели |
| `test/`, `check.py` | Тесты правил и проверка в браузере |

