from datetime import timedelta
from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone


class Story(models.Model):
    STORY_TYPE_TEXT = 'text'
    STORY_TYPE_IMAGE = 'image'
    STORY_TYPE_CHOICES = [
        (STORY_TYPE_TEXT, 'Text'),
        (STORY_TYPE_IMAGE, 'Image'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='stories')
    story_type = models.CharField(max_length=10, choices=STORY_TYPE_CHOICES, default=STORY_TYPE_TEXT)
    image = models.ImageField(upload_to='stories/', blank=True, null=True)
    text = models.TextField(blank=True, default='')
    background_color = models.CharField(max_length=20, blank=True, default='#2F4A3A')
    caption = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(blank=True)

    def save(self, *args, **kwargs):
        if not self.expires_at:
            now = timezone.now()
            self.expires_at = now + timedelta(hours=24)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.image:
            try:
                self.image.delete(save=False)
            except Exception:
                pass
        super().delete(*args, **kwargs)

    class Meta:
        ordering = ('-created_at',)

    def is_expired(self):
        return timezone.now() >= self.expires_at

    def __str__(self):
        return f"Story {self.id} by {self.user.username} ({self.story_type})"


class StoryView(models.Model):
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name='views')
    viewer = models.ForeignKey(User, on_delete=models.CASCADE, related_name='viewed_stories')
    viewed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('story', 'viewer')
        ordering = ('-viewed_at',)

    def __str__(self):
        return f"{self.viewer.username} viewed Story {self.story_id}"
