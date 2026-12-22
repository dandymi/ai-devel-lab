# PHP template (Laravel)

- `ci.yml`: PHP 8.3, `composer install`, `php artisan test`.
- `Dockerfile`: vendor with `composer:2` → `php:8.3-apache`, document root at `public/`.
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`; for deploy the app's `.env` must be passed at runtime.
