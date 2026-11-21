import os
import json
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.contrib.auth.models import User
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from pywebpush import webpush, WebPushException

from core.models import MessageModel
from accounts_social.models import Friendship
from stories.models import Story
from platform.events import track
from platform.models import PushSubscription, ConversationReadState


@receiver(post_save, sender=User)
def on_user_saved(sender, instance, created, **kwargs):
    if created:
        track('signup', instance)


@receiver(post_save, sender=Story)
def on_story_saved(sender, instance, created, **kwargs):
    if created:
        track('story_posted', instance.user)


@receiver(post_save, sender=Friendship)
def on_friendship_saved(sender, instance, created, **kwargs):
    if created:
        track('friend_request_sent', instance.from_user)
    elif instance.status == Friendship.STATUS_ACCEPTED:
        track('friend_request_accepted', instance.to_user)


def send_web_push(subscription, payload_dict):
    vapid_private_key = os.environ.get('VAPID_PRIVATE_KEY')
    vapid_admin_email = os.environ.get('VAPID_ADMIN_EMAIL', 'mailto:admin@example.com')
    if not vapid_private_key:
        return

    try:
        sub_info = {
            'endpoint': subscription.endpoint,
            'keys': {
                'p256dh': subscription.p256dh,
                'auth': subscription.auth
            }
        }
        webpush(
            subscription_info=sub_info,
            data=json.dumps(payload_dict),
            vapid_private_key=vapid_private_key,
            vapid_claims={'sub': vapid_admin_email}
        )
    except WebPushException:
        # Invalid subscription or client expired
        pass
    except Exception:
        pass


@receiver(post_save, sender=MessageModel)
def on_message_saved(sender, instance, created, **kwargs):
    if not created:
        return

    # Track activity event (metadata only, no message body)
    track('message_sent', instance.user)

    # Do not push unread or webpush if user is messaging themselves (e.g. test harness)
    if instance.user == instance.recipient:
        return

    from accounts_social.services import are_friends
    if not are_friends(instance.user, instance.recipient):
        return

    # Compute updated unread for recipient
    recipient = instance.recipient
    read_state = ConversationReadState.objects.filter(user=recipient, partner=instance.user).first()
    last_read_id = read_state.last_read_message_id if read_state and read_state.last_read_message_id else 0

    unread_count = MessageModel.objects.filter(
        recipient=recipient,
        user=instance.user,
        id__gt=last_read_id
    ).count()

    # Push unread.update WebSocket signal
    channel_layer = get_channel_layer()
    if channel_layer:
        try:
            async_to_sync(channel_layer.group_send)(
                str(recipient.id),
                {
                    'type': 'unread_update',
                    'data': {
                        'username': instance.user.username,
                        'count': unread_count
                    }
                }
            )
        except Exception:
            pass

    # Push Web Push notification to recipient
    profile = getattr(instance.user, 'profile', None)
    sender_name = profile.effective_display_name if profile else instance.user.username
    payload = {
        'title': 'Postal Dispatch',
        'body': f'New message from {sender_name}',
        'icon': '/static/img/stamp-icon.png',
        'tag': f'msg-{instance.user.username}'
    }

    subscriptions = PushSubscription.objects.filter(user=recipient)
    for sub in subscriptions:
        send_web_push(sub, payload)
