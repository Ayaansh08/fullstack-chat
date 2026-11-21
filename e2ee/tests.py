from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient
from e2ee.models import UserPublicKey
from core.models import MessageModel
from accounts_social.models import Friendship


class E2EETestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.alice = User.objects.create_user(username='alice', password='password123')
        self.bob = User.objects.create_user(username='bob', password='password123')
        self.charlie = User.objects.create_user(username='charlie', password='password123')

        # Alice and Bob are friends
        Friendship.objects.create(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_ACCEPTED)

    def test_publish_and_get_own_public_key(self):
        self.client.force_authenticate(user=self.alice)

        # GET initially 404
        resp_404 = self.client.get('/api/v1/e2ee/public-key/')
        self.assertEqual(resp_404.status_code, status.HTTP_404_NOT_FOUND)

        # POST public key
        dummy_jwk = '{"kty":"EC","crv":"P-256","x":"test-x","y":"test-y"}'
        resp_post = self.client.post('/api/v1/e2ee/public-key/', {
            'public_key': dummy_jwk,
            'key_version': 1
        }, format='json')
        self.assertEqual(resp_post.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp_post.data['public_key'], dummy_jwk)

        # GET own public key
        resp_get = self.client.get('/api/v1/e2ee/public-key/')
        self.assertEqual(resp_get.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_get.data['username'], 'alice')
        self.assertEqual(resp_get.data['public_key'], dummy_jwk)

    def test_update_existing_public_key(self):
        UserPublicKey.objects.create(user=self.alice, public_key='{"old":"key"}', key_version=1)
        self.client.force_authenticate(user=self.alice)

        resp = self.client.post('/api/v1/e2ee/public-key/', {
            'public_key': '{"new":"key"}',
            'key_version': 2
        }, format='json')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['key_version'], 2)
        self.assertEqual(UserPublicKey.objects.get(user=self.alice).public_key, '{"new":"key"}')

    def test_get_peer_public_key_friends_allowed(self):
        dummy_bob_jwk = '{"kty":"EC","crv":"P-256","x":"bob-x","y":"bob-y"}'
        UserPublicKey.objects.create(user=self.bob, public_key=dummy_bob_jwk, key_version=1)

        # Alice (friend) can fetch Bob's public key
        self.client.force_authenticate(user=self.alice)
        resp = self.client.get('/api/v1/e2ee/public-key/bob/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['username'], 'bob')
        self.assertEqual(resp.data['public_key'], dummy_bob_jwk)

    def test_get_peer_public_key_non_friends_forbidden(self):
        dummy_bob_jwk = '{"kty":"EC","crv":"P-256","x":"bob-x","y":"bob-y"}'
        UserPublicKey.objects.create(user=self.bob, public_key=dummy_bob_jwk, key_version=1)

        # Charlie (stranger) is forbidden from fetching Bob's key
        self.client.force_authenticate(user=self.charlie)
        resp = self.client.get('/api/v1/e2ee/public-key/bob/')
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_get_nonexistent_peer_public_key(self):
        # Alice tries to get Bob's key when Bob hasn't published one
        self.client.force_authenticate(user=self.alice)
        resp = self.client.get('/api/v1/e2ee/public-key/bob/')
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_message_encrypted_fields(self):
        self.client.force_authenticate(user=self.alice)
        # Send encrypted message
        payload = {
            'recipient': 'bob',
            'body': '',
            'ciphertext': 'Q2lwaGVydGV4dERhdGE=',
            'iv': 'MTIzNDU2Nzg5MDEy',
            'key_version': 1,
            'is_encrypted': True
        }
        resp = self.client.post('/api/v1/message/', payload, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(resp.data['is_encrypted'])
        self.assertEqual(resp.data['ciphertext'], 'Q2lwaGVydGV4dERhdGE=')
        self.assertEqual(resp.data['iv'], 'MTIzNDU2Nzg5MDEy')

        msg = MessageModel.objects.get(id=resp.data['id'])
        self.assertTrue(msg.is_encrypted)
        self.assertEqual(msg.ciphertext, 'Q2lwaGVydGV4dERhdGE=')
        self.assertEqual(msg.iv, 'MTIzNDU2Nzg5MDEy')
