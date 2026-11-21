from django.contrib.auth.models import User
from django.db.models import (Model, TextField, DateTimeField, ForeignKey,
                              CharField, IntegerField, BooleanField, CASCADE)

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer


class MessageModel(Model):
    """
    This class represents a chat message. It has a owner (user), timestamp and
    the message body.

    """
    user = ForeignKey(User, on_delete=CASCADE, verbose_name='user',
                      related_name='from_user', db_index=True)
    recipient = ForeignKey(User, on_delete=CASCADE, verbose_name='recipient',
                           related_name='to_user', db_index=True)
    timestamp = DateTimeField('timestamp', auto_now_add=True, editable=False,
                              db_index=True)
    body = TextField('body', blank=True, default='')
    ciphertext = TextField('ciphertext', blank=True, null=True)
    iv = CharField('iv', max_length=64, blank=True, null=True)
    key_version = IntegerField('key_version', default=1, blank=True, null=True)
    is_encrypted = BooleanField('is_encrypted', default=False)

    def __str__(self):
        return str(self.id)

    def characters(self):
        """
        Toy function to count body characters.
        :return: body's char number
        """
        return len(self.body)

    def notify_ws_clients(self):
        """
        Inform connected clients there is a new message via WebSockets.
        """
        notification = {
            'type': 'recieve_group_message',
            'message': '{}'.format(self.id)
        }

        channel_layer = get_channel_layer()
        if channel_layer is None:
            return

        try:
            # Notify sender and recipient individual user channels
            async_to_sync(channel_layer.group_send)("{}".format(self.user.id), notification)
            async_to_sync(channel_layer.group_send)("{}".format(self.recipient.id), notification)

            # Also notify conversation channel
            min_id = min(self.user.id, self.recipient.id)
            max_id = max(self.user.id, self.recipient.id)
            conv_group = f"chat_{min_id}_{max_id}"
            async_to_sync(channel_layer.group_send)(conv_group, notification)
        except Exception:
            pass

    def save(self, *args, **kwargs):
        """
        Trims white spaces, saves the message and notifies clients via WS
        if the message is new.
        """
        is_new = self.id is None
        if self.body:
            self.body = self.body.strip()
        super(MessageModel, self).save(*args, **kwargs)
        if is_new:
            self.notify_ws_clients()

    # Meta
    class Meta:
        app_label = 'core'
        verbose_name = 'message'
        verbose_name_plural = 'messages'
        ordering = ('-timestamp', '-id')
