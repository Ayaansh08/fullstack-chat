from datetime import timedelta
from django.utils import timezone
from django.contrib.auth.models import User
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from core.models import MessageModel


class MessageApiTestCase(APITestCase):
    def setUp(self):
        self.test_user1 = User.objects.create(username='u1')
        self.test_user1.set_password('u1')
        self.test_user1.save()
        self.test_user2 = User.objects.create(username='u2', password='u2')
        self.test_user2.set_password('u2')
        self.test_user2.save()
        self.test_user3 = User.objects.create(username='u3', password='u3')
        self.test_user3.set_password('u3')
        self.test_user3.save()
        from accounts_social.models import Friendship
        Friendship.objects.create(
            from_user=self.test_user1,
            to_user=self.test_user2,
            status=Friendship.STATUS_ACCEPTED
        )
        Friendship.objects.create(
            from_user=self.test_user1,
            to_user=self.test_user3,
            status=Friendship.STATUS_ACCEPTED
        )

    def test_list_request(self):
        self.login_user1()
        response = self.client.get(reverse('message-api-list'), format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.logout()

    def test_send_message_unauth(self):
        url = reverse('message-api-list')
        message = {'recipient': 'u1', 'body': 'No auth!'}
        response = self.client.post(url, message, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_send_message(self):
        self.login_user1()
        url = reverse('message-api-list')
        message = {'recipient': 'u2', 'body': 'hello'}
        response = self.client.post(url, message, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.logout()

    def test_send_empty_message(self):
        self.login_user1()
        url = reverse('message-api-list')
        response = self.client.post(url, {'recipient': 'u2', 'body': ''}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        response_ws = self.client.post(url, {'recipient': 'u2', 'body': '   '}, format='json')
        self.assertEqual(response_ws.status_code, status.HTTP_400_BAD_REQUEST)
        self.logout()

    def test_send_message_invalid_recipient(self):
        self.login_user1()
        url = reverse('message-api-list')
        response = self.client.post(url, {'recipient': 'nonexistent', 'body': 'hello'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.logout()

    def test_read_message(self):
        self.login_user1()
        url = reverse('message-api-list')
        message = {'recipient': 'u2', 'body': 'hello'}
        response = self.client.post(url, message, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        msg_id = response.data['id']
        self.logout()
        # Change user
        self.login_user2()
        url = reverse('message-api-detail', kwargs={'pk': msg_id})
        response = self.client.get(url, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['body'], 'hello')
        self.logout()
        # Change to another user (not in conversation)
        self.login_user3()
        response = self.client.get(url, format='json')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.logout()

    def test_conversation_list_and_retrieve(self):
        self.login_user1()
        # Send a message to u2
        MessageModel.objects.create(user=self.test_user1, recipient=self.test_user2, body='hey u2')
        response = self.client.get('/api/v1/conversation/', format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Should contain u2 and u3
        usernames = [c['username'] for c in response.data]
        self.assertIn('u2', usernames)
        self.assertIn('u3', usernames)
        # u2 should have last_message 'hey u2'
        u2_conv = next(c for c in response.data if c['username'] == 'u2')
        self.assertEqual(u2_conv['last_message'], 'hey u2')

        # Retrieve specific conversation
        resp_detail = self.client.get('/api/v1/conversation/u2/', format='json')
        self.assertEqual(resp_detail.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_detail.data['username'], 'u2')
        self.assertEqual(resp_detail.data['last_message'], 'hey u2')

        # Retrieve invalid conversation
        resp_invalid = self.client.get('/api/v1/conversation/unknown_user/', format='json')
        self.assertEqual(resp_invalid.status_code, status.HTTP_404_NOT_FOUND)
        self.logout()

    def test_recent_messages_limit_15(self):
        self.login_user1()
        base_time = timezone.now() - timedelta(minutes=30)
        for i in range(25):
            msg = MessageModel.objects.create(
                user=self.test_user1,
                recipient=self.test_user2,
                body=f"Message {i}"
            )
            MessageModel.objects.filter(id=msg.id).update(
                timestamp=base_time + timedelta(seconds=i)
            )

        # Retrieve messages for u2
        response = self.client.get('/api/v1/message/?target=u2', format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.data['results']
        # Must return at most 15 messages (default limit requirement)
        self.assertEqual(len(results), 15)
        # Total count in database is 25
        self.assertEqual(response.data['count'], 25)
        # The retrieved messages must be the latest messages (24 down to 10)
        self.assertEqual(results[0]['body'], 'Message 24')
        self.assertEqual(results[14]['body'], 'Message 10')
        self.logout()

    def test_non_friends_cannot_send_or_read_messages(self):
        # u2 and u3 are not friends
        self.login_user2()
        url = reverse('message-api-list')
        response = self.client.post(url, {'recipient': 'u3', 'body': 'Hey stranger'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        # GET messages with non-friend target returns 403
        resp_get = self.client.get('/api/v1/message/?target=u3', format='json')
        self.assertEqual(resp_get.status_code, status.HTTP_403_FORBIDDEN)
        self.logout()

    def test_invalid_conversation_target(self):
        self.login_user1()
        response = self.client.get('/api/v1/message/?target=nonexistent_user', format='json')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.logout()

    def login_user1(self):
        self.login('u1', 'u1')

    def login_user2(self):
        self.login('u2', 'u2')

    def login_user3(self):
        self.login('u3', 'u3')

    def login(self, username, password):
        self.assertTrue(self.client.login(username=username, password=password))

    def logout(self):
        self.client.logout()
