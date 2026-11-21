from django.core.management.base import BaseCommand
from django.utils import timezone
from stories.models import Story


class Command(BaseCommand):
    help = 'Purges all expired stories and removes their media files from disk.'

    def handle(self, *args, **options):
        now = timezone.now()
        expired_stories = Story.objects.filter(expires_at__lte=now)
        count = 0
        for story in expired_stories:
            if story.image:
                try:
                    story.image.delete(save=False)
                except Exception as e:
                    self.stdout.write(self.style.WARNING(f"Could not delete file for story {story.id}: {e}"))
            story.delete()
            count += 1

        self.stdout.write(self.style.SUCCESS(f"Successfully purged {count} expired stories."))
