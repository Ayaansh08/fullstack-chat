from django.db import models
from django.contrib.auth.models import User
from core.models import MessageModel


class ConversationReadState(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='conversation_read_states')
    partner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='partner_read_states')
    last_read_message = models.ForeignKey(
        MessageModel,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='read_states'
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('user', 'partner')

    def __str__(self):
        msg_id = self.last_read_message_id or 'None'
        return f"{self.user.username} read up to {msg_id} with {self.partner.username}"


class PushSubscription(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='push_subscriptions')
    endpoint = models.TextField()
    p256dh = models.TextField()
    auth = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"PushSubscription for {self.user.username} ({self.endpoint[:30]}...)"


class ActivityEvent(models.Model):
    EVENT_SIGNUP = 'signup'
    EVENT_MESSAGE_SENT = 'message_sent'
    EVENT_REQUEST_SENT = 'friend_request_sent'
    EVENT_REQUEST_ACCEPTED = 'friend_request_accepted'
    EVENT_STORY_POSTED = 'story_posted'

    EVENT_CHOICES = [
        (EVENT_SIGNUP, 'Signup'),
        (EVENT_MESSAGE_SENT, 'Message Sent'),
        (EVENT_REQUEST_SENT, 'Friend Request Sent'),
        (EVENT_REQUEST_ACCEPTED, 'Friend Request Accepted'),
        (EVENT_STORY_POSTED, 'Story Posted'),
    ]

    event_type = models.CharField(max_length=50, choices=EVENT_CHOICES, db_index=True)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='activity_events')
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ('-timestamp',)

    def __str__(self):
        username = self.user.username if self.user else 'Anonymous'
        return f"[{self.timestamp}] {self.event_type} by {username}"
