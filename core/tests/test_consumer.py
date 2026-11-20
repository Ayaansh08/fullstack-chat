import json
from django.contrib.auth.models import User
from django.test import TestCase
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from core.consumers import ChatConsumer
from core.models import MessageModel


class ChatConsumerTestCase(TestCase):
    def setUp(self):
        self.user1 = User.objects.create(username='alice')
        self.user1.set_password('pass1')
        self.user1.save()
        self.user2 = User.objects.create(username='bob')
        self.user2.set_password('pass2')
        self.user2.save()

    async def test_unauthenticated_connection_rejected(self):
        communicator = WebsocketCommunicator(ChatConsumer, "/ws")
        communicator.scope['user'] = None
        connected, _ = await communicator.connect()
        self.assertFalse(connected)
        await communicator.disconnect()

    async def test_authenticated_connection_and_notification(self):
        communicator = WebsocketCommunicator(ChatConsumer, "/ws/bob/")
        communicator.scope['user'] = self.user1
        communicator.scope['url_route'] = {'kwargs': {'target': 'bob'}}

        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        # Trigger message creation from user2 to user1 using database_sync_to_async
        create_msg = database_sync_to_async(MessageModel.objects.create)
        msg = await create_msg(user=self.user2, recipient=self.user1, body="Hello Alice!")

        # Expect notification on WebSocket
        response = await communicator.receive_json_from(timeout=5)
        self.assertIn('message', response)
        self.assertEqual(response['message'], str(msg.id))

        await communicator.disconnect()
