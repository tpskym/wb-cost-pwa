# Мастерская для Android

Проект Android использует общие модули отчётов из корня репозитория. Скачайте весь репозиторий. Для сборки нужны JDK 17, Android SDK 36 с Build Tools 36.0.0 и Node.js 22. Задайте ANDROID_HOME для локального Android SDK.

## Сборка на новом компьютере

Из корня репозитория в терминале macOS или Linux выполните

```sh
npm ci --ignore-scripts
node scripts/prepare-ozon-report.mjs
node scripts/prepare-model-preview.mjs
cd android
node scripts/bundle.cjs
node --test tests/reports.test.cjs
./gradlew assembleDebug testDebugUnitTest
```

Первая команда устанавливает зависимости из зафиксированного в репозитории package-lock.json. Скрипт bundle.cjs создаёт локальные файлы WebView в app/src/main/assets. Повторяйте его после изменений веб-модулей и интерфейса Android.

Тестовый APK появится в app/build/outputs/apk/debug/app-debug.apk. Тестовая установка имеет отдельный идентификатор приложения. Для проверки выпуска выполните `./gradlew assembleRelease lintRelease`. Результат assembleRelease требует подписи.

## Восстановление и обновления

Для обновления установленной версии нужен исходный ключ подписи и его пароль. Храните их отдельно в защищённой резервной копии. Ключи маркетплейсов вводятся на устройстве. Репозиторий не содержит историю отчётов, настройки кабинетов и пользовательские данные.

Готовые APK доступны в [GitHub Releases](https://github.com/tpskym/wb-cost-pwa/releases). Сайт GitHub Pages собирается только из веб-файлов.
