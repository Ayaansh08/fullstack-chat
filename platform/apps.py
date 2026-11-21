from django.apps import AppConfig


class PlatformConfig(AppConfig):
    name = 'platform'

    def ready(self):
        import platform.signals  # noqa
