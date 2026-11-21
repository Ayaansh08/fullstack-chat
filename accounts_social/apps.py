from django.apps import AppConfig


class AccountsSocialConfig(AppConfig):
    name = 'accounts_social'

    def ready(self):
        import accounts_social.signals  # noqa
