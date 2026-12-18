# Template PHP (Laravel)

- `ci.yml`: PHP 8.3, `composer install`, `php artisan test`.
- `Dockerfile`: vendor con `composer:2` → `php:8.3-apache`, document root su `public/`.
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`; per il deploy `.env` dell'app va passato a runtime.
