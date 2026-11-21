from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient
from accounts_social.models import Profile, Friendship
from accounts_social.services import are_friends, get_friend_ids


class AccountsSocialTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.alice = User.objects.create_user(username='alice', password='password123')
        self.bob = User.objects.create_user(username='bob', password='password123')
        self.charlie = User.objects.create_user(username='charlie', password='password123')

    def test_profile_auto_created_signal(self):
        self.assertTrue(hasattr(self.alice, 'profile'))
        self.assertTrue(hasattr(self.bob, 'profile'))
        self.assertEqual(self.alice.profile.status_text, 'Available')

    def test_send_friend_request(self):
        self.client.force_authenticate(user=self.alice)
        # Send to bob
        resp = self.client.post('/api/v1/accounts/requests/', {'username': 'bob', 'note': 'Let us correspond.'})
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['status'], 'requested')
        self.assertTrue(Friendship.objects.filter(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_PENDING).exists())

        # Cannot send self request
        resp_self = self.client.post('/api/v1/accounts/requests/', {'username': 'alice'})
        self.assertEqual(resp_self.status_code, status.HTTP_400_BAD_REQUEST)

        # Cannot send duplicate request
        resp_dup = self.client.post('/api/v1/accounts/requests/', {'username': 'bob'})
        self.assertEqual(resp_dup.status_code, status.HTTP_400_BAD_REQUEST)

    def test_accept_friend_request(self):
        req = Friendship.objects.create(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_PENDING)
        self.client.force_authenticate(user=self.bob)

        # Bob accepts
        resp = self.client.post(f'/api/v1/accounts/requests/{req.id}/accept/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        req.refresh_from_db()
        self.assertEqual(req.status, Friendship.STATUS_ACCEPTED)

        # Services verify friendship
        self.assertTrue(are_friends(self.alice, self.bob))
        self.assertTrue(are_friends(self.bob, self.alice))
        self.assertIn(self.bob.id, get_friend_ids(self.alice))
        self.assertIn(self.alice.id, get_friend_ids(self.bob))

    def test_decline_and_cancel_friend_request(self):
        # Alice sends request to bob
        req = Friendship.objects.create(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_PENDING)

        # Alice cancels
        self.client.force_authenticate(user=self.alice)
        resp_cancel = self.client.delete(f'/api/v1/accounts/requests/{req.id}/')
        self.assertEqual(resp_cancel.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Friendship.objects.filter(id=req.id).exists())

        # New request from charlie to bob, bob declines
        req2 = Friendship.objects.create(from_user=self.charlie, to_user=self.bob, status=Friendship.STATUS_PENDING)
        self.client.force_authenticate(user=self.bob)
        resp_dec = self.client.post(f'/api/v1/accounts/requests/{req2.id}/decline/')
        self.assertEqual(resp_dec.status_code, status.HTTP_200_OK)
        req2.refresh_from_db()
        self.assertEqual(req2.status, Friendship.STATUS_DECLINED)
        self.assertFalse(are_friends(self.charlie, self.bob))

    def test_friends_list_and_unfriend(self):
        Friendship.objects.create(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_ACCEPTED)
        self.client.force_authenticate(user=self.alice)

        resp = self.client.get('/api/v1/accounts/friends/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]['username'], 'bob')

        # Unfriend bob
        resp_unfriend = self.client.delete('/api/v1/accounts/friends/bob/')
        self.assertEqual(resp_unfriend.status_code, status.HTTP_200_OK)
        self.assertFalse(are_friends(self.alice, self.bob))

    def test_profile_get_and_patch(self):
        self.client.force_authenticate(user=self.alice)
        resp_get = self.client.get('/api/v1/accounts/profile/')
        self.assertEqual(resp_get.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_get.data['username'], 'alice')

        # Patch display name and bio
        resp_patch = self.client.patch('/api/v1/accounts/profile/', {
            'display_name': 'Alice Springs',
            'bio': 'Typesetting notes',
            'status': 'Busy',
            'custom_status': 'Proofreading'
        }, format='json')
        self.assertEqual(resp_patch.status_code, status.HTTP_200_OK)
        self.alice.profile.refresh_from_db()
        self.assertEqual(self.alice.profile.display_name, 'Alice Springs')
        self.assertEqual(self.alice.profile.bio, 'Typesetting notes')
        self.assertEqual(self.alice.profile.status_text, 'Busy')

    def test_user_search(self):
        self.client.force_authenticate(user=self.alice)
        resp = self.client.get('/api/v1/accounts/search/?q=bob')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]['username'], 'bob')
        self.assertEqual(resp.data[0]['relationship_status'], 'none')
