from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient
from core.models import MessageModel
from accounts_social.models import Friendship
from stories.models import Story
from platform.models import ConversationReadState, PushSubscription, ActivityEvent
from platform.events import track


class PlatformTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.staff_user = User.objects.create_user(username='editor_in_chief', password='password123', is_staff=True)
        self.alice = User.objects.create_user(username='alice', password='password123')
        self.bob = User.objects.create_user(username='bob', password='password123')

        # Alice and Bob are friends
        Friendship.objects.create(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_ACCEPTED)

    def test_unread_counts(self):
        # Alice sends two messages to Bob
        MessageModel.objects.create(user=self.alice, recipient=self.bob, body='Dispatch 1')
        MessageModel.objects.create(user=self.alice, recipient=self.bob, body='Dispatch 2')

        self.client.force_authenticate(user=self.bob)
        resp = self.client.get('/api/v1/platform/unread/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['total_unread'], 2)
        self.assertEqual(resp.data['conversations']['alice'], 2)

    def test_mark_conversation_read_atomic(self):
        m1 = MessageModel.objects.create(user=self.alice, recipient=self.bob, body='Letter 1')
        m2 = MessageModel.objects.create(user=self.alice, recipient=self.bob, body='Letter 2')

        self.client.force_authenticate(user=self.bob)
        resp_mark = self.client.post('/api/v1/platform/unread/mark-read/', {'username': 'alice'}, format='json')
        self.assertEqual(resp_mark.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_mark.data['total_unread'], 0)
        self.assertEqual(resp_mark.data['conversations']['alice'], 0)

        # Verify database record
        read_state = ConversationReadState.objects.get(user=self.bob, partner=self.alice)
        self.assertEqual(read_state.last_read_message_id, m2.id)

    def test_push_subscription_subscribe_unsubscribe(self):
        self.client.force_authenticate(user=self.bob)
        # Subscribe
        payload = {
            'enabled': True,
            'subscription': {
                'endpoint': 'https://push.example.com/sub/12345',
                'keys': {
                    'p256dh': 'test-p256dh-key',
                    'auth': 'test-auth-key'
                }
            }
        }
        resp = self.client.post('/api/v1/platform/push/', payload, format='json')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(PushSubscription.objects.filter(user=self.bob, endpoint=payload['subscription']['endpoint']).exists())

        # Unsubscribe
        resp_unsub = self.client.post('/api/v1/platform/push/', {'enabled': False}, format='json')
        self.assertEqual(resp_unsub.status_code, status.HTTP_200_OK)
        self.assertFalse(PushSubscription.objects.filter(user=self.bob).exists())

    def test_activity_events_tracked_automatically(self):
        initial_count = ActivityEvent.objects.count()

        # Send message
        MessageModel.objects.create(user=self.alice, recipient=self.bob, body='Track this message')
        msg_events = ActivityEvent.objects.filter(event_type=ActivityEvent.EVENT_MESSAGE_SENT, user=self.alice)
        self.assertTrue(msg_events.exists())

        # Post story
        Story.objects.create(user=self.alice, story_type='text', text='Track this story')
        story_events = ActivityEvent.objects.filter(event_type=ActivityEvent.EVENT_STORY_POSTED, user=self.alice)
        self.assertTrue(story_events.exists())

    def test_dashboard_staff_access_only(self):
        # Alice (non-staff) gets 403
        self.client.force_authenticate(user=self.alice)
        resp_alice = self.client.get('/api/v1/platform/dashboard/')
        self.assertEqual(resp_alice.status_code, status.HTTP_403_FORBIDDEN)

        # Staff user gets 200 with complete real aggregates
        self.client.force_authenticate(user=self.staff_user)
        resp_staff = self.client.get('/api/v1/platform/dashboard/?period=7d')
        self.assertEqual(resp_staff.status_code, status.HTTP_200_OK)
        self.assertIn('kpis', resp_staff.data)
        self.assertIn('signups_timeline', resp_staff.data)
        self.assertIn('hourly_heatmap', resp_staff.data)
        self.assertIn('top_active_users', resp_staff.data)
        self.assertGreaterEqual(resp_staff.data['kpis']['total_registered_users'], 3)

    def test_staff_dashboard_view(self):
        # View HTML page /dashboard/ using session authentication
        self.client.force_login(self.staff_user)
        resp = self.client.get('/dashboard/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn('Broadsheet', resp.content.decode('utf-8'))

        # Non-staff user gets 403 / redirect
        self.client.force_login(self.alice)
        resp_non_staff = self.client.get('/dashboard/')
        self.assertNotEqual(resp_non_staff.status_code, status.HTTP_200_OK)
