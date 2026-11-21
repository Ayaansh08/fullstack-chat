from django.db import migrations


def backfill_profiles(apps, schema_editor):
    User = apps.get_model('auth', 'User')
    Profile = apps.get_model('accounts_social', 'Profile')

    for user in User.objects.all():
        if not Profile.objects.filter(user=user).exists():
            display_name = user.first_name or user.username
            Profile.objects.create(
                user=user,
                display_name=display_name,
                status_text='Available'
            )


def reverse_backfill(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('accounts_social', '0001_initial'),
        ('auth', '__latest__'),
    ]

    operations = [
        migrations.RunPython(backfill_profiles, reverse_backfill),
    ]
