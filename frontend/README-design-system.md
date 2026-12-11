# Дизайн-система «Классический жёлтый»

Файлы готовы к внедрению в `frontend/`.

## Что внутри

- `src/styles/tokens.css` — все CSS-переменные из ТЗ
- `src/components/ui/Button.tsx` — Primary / Secondary кнопки
- `src/components/CarCard.tsx` — карточка авто
- `src/components/FilterSidebar.tsx` — боковые фильтры (280px)
- `src/components/CompareDock.tsx` — нижняя док-панель сравнения
- `src/components/ComparisonTable.tsx` — таблица сравнения с подсветкой лучших значений
- `src/app/catalog/page.tsx` — пример страницы каталога

## Как внедрить

1. Скопируй папку `frontend/` в свой проект (или только нужные файлы).
2. Подключи шрифты Manrope + Inter (Google Fonts).
3. Импортируй `tokens.css` в корневой layout.
4. Отдай агенту на `feature/frontend` команду:

```
Внедри дизайн-систему «Классический жёлтый». 
Используй готовые компоненты из src/components и токены из src/styles/tokens.css.
Обнови каталог, карточку авто и добавь сравнение по ТЗ.
```

Цвета, скругления, кнопки и поведение полностью соответствуют ТЗ.
