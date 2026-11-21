from django.db import models
from django.contrib.auth.models import User
from django.db.models import CheckConstraint, Q, F


class Profile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    avatar = models.ImageField(upload_to='avatars/', blank=True, null=True)
    display_name = models.CharField(max_length=120, blank=True)
    bio = models.TextField(blank=True, default='')
    status_text = models.CharField(max_length=120, blank=True, default='Available')
    custom_status = models.CharField(max_length=150, blank=True, default='')
    last_seen = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Profile of {self.user.username}"

    @property
    def effective_display_name(self):
        return self.display_name or self.user.username


class Friendship(models.Model):
    STATUS_PENDING = 'pending'
    STATUS_ACCEPTED = 'accepted'
    STATUS_DECLINED = 'declined'
    STATUS_CHOICES = [
        (STATUS_PENDING, 'Pending'),
        (STATUS_ACCEPTED, 'Accepted'),
        (STATUS_DECLINED, 'Declined'),
    ]

    from_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='sent_friend_requests')
    to_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='received_friend_requests')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_PENDING)
    note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            CheckConstraint(
                check=~Q(from_user=F('to_user')),
                name='prevent_self_friendship'
            ),
        ]
        ordering = ('-created_at',)

    def __str__(self):
        return f"{self.from_user.username} -> {self.to_user.username} ({self.status})"
