import io
from datetime import timedelta
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient
from stories.models import Story, StoryView
from accounts_social.models import Friendship


def create_test_image():
    file = io.BytesIO()
    image = Image.new('RGB', (100, 100), color='green')
    image.save(file, 'jpeg')
    file.seek(0)
    return SimpleUploadedFile("test.jpg", file.read(), content_type="image/jpeg")


class StoriesTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.alice = User.objects.create_user(username='alice', password='password123')
        self.bob = User.objects.create_user(username='bob', password='password123')
        self.charlie = User.objects.create_user(username='charlie', password='password123')

        # Alice and Bob are friends; Charlie is stranger
        Friendship.objects.create(from_user=self.alice, to_user=self.bob, status=Friendship.STATUS_ACCEPTED)

    def test_create_text_story(self):
        self.client.force_authenticate(user=self.alice)
        resp = self.client.post('/api/v1/stories/', {
            'type': 'text',
            'text': 'Late night composing room dispatch.',
            'bg_color': '#2F4A3A',
            'caption': 'Marginalia'
        }, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['type'], 'text')
        self.assertEqual(resp.data['text'], 'Late night composing room dispatch.')
        story = Story.objects.get(id=resp.data['id'])
        self.assertEqual(story.user, self.alice)
        self.assertTrue(story.expires_at > timezone.now())

    def test_create_image_story_validation(self):
        self.client.force_authenticate(user=self.alice)
        img = create_test_image()
        resp = self.client.post('/api/v1/stories/', {
            'type': 'image',
            'image': img,
            'caption': 'Proof print'
        }, format='multipart')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['type'], 'image')
        self.assertTrue(bool(resp.data['media_url']))

        # Validation: missing image for image story
        resp_bad = self.client.post('/api/v1/stories/', {
            'type': 'image',
            'caption': 'No image'
        }, format='json')
        self.assertEqual(resp_bad.status_code, status.HTTP_400_BAD_REQUEST)

    def test_visibility_friends_only(self):
        Story.objects.create(user=self.alice, story_type='text', text='For friends only')

        # Bob (friend) can see
        self.client.force_authenticate(user=self.bob)
        resp_bob = self.client.get('/api/v1/stories/')
        self.assertEqual(resp_bob.status_code, status.HTTP_200_OK)
        usernames = [g['user']['username'] for g in resp_bob.data]
        self.assertIn('alice', usernames)

        # Charlie (stranger) cannot see Alice's story
        self.client.force_authenticate(user=self.charlie)
        resp_charlie = self.client.get('/api/v1/stories/')
        self.assertEqual(resp_charlie.status_code, status.HTTP_200_OK)
        usernames_charlie = [g['user']['username'] for g in resp_charlie.data]
        self.assertNotIn('alice', usernames_charlie)

    def test_expired_stories_filtered_out(self):
        # Create an expired story
        expired_time = timezone.now() - timedelta(hours=1)
        story = Story.objects.create(user=self.alice, story_type='text', text='Old dispatch')
        Story.objects.filter(id=story.id).update(expires_at=expired_time)

        self.client.force_authenticate(user=self.bob)
        resp = self.client.get('/api/v1/stories/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data), 0)

    def test_view_story_idempotent(self):
        story = Story.objects.create(user=self.alice, story_type='text', text='Read me')
        self.client.force_authenticate(user=self.bob)

        # View once
        resp1 = self.client.post(f'/api/v1/stories/{story.id}/view/')
        self.assertEqual(resp1.status_code, status.HTTP_200_OK)
        self.assertEqual(StoryView.objects.filter(story=story, viewer=self.bob).count(), 1)

        # View twice (idempotent)
        resp2 = self.client.post(f'/api/v1/stories/{story.id}/view/')
        self.assertEqual(resp2.status_code, status.HTTP_200_OK)
        self.assertEqual(StoryView.objects.filter(story=story, viewer=self.bob).count(), 1)

    def test_viewers_list_owner_only(self):
        story = Story.objects.create(user=self.alice, story_type='text', text='Secret readership')
        StoryView.objects.create(story=story, viewer=self.bob)

        # Alice (owner) can view viewers
        self.client.force_authenticate(user=self.alice)
        resp_owner = self.client.get(f'/api/v1/stories/{story.id}/viewers/')
        self.assertEqual(resp_owner.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp_owner.data), 1)
        self.assertEqual(resp_owner.data[0]['username'], 'bob')

        # Bob (non-owner) gets 403
        self.client.force_authenticate(user=self.bob)
        resp_non_owner = self.client.get(f'/api/v1/stories/{story.id}/viewers/')
        self.assertEqual(resp_non_owner.status_code, status.HTTP_403_FORBIDDEN)

    def test_delete_own_story(self):
        story = Story.objects.create(user=self.alice, story_type='text', text='Delete me')

        # Bob cannot delete
        self.client.force_authenticate(user=self.bob)
        resp_bob = self.client.delete(f'/api/v1/stories/{story.id}/')
        self.assertEqual(resp_bob.status_code, status.HTTP_403_FORBIDDEN)

        # Alice can delete
        self.client.force_authenticate(user=self.alice)
        resp_alice = self.client.delete(f'/api/v1/stories/{story.id}/')
        self.assertEqual(resp_alice.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Story.objects.filter(id=story.id).exists())

    def test_purge_expired_stories_command(self):
        past = timezone.now() - timedelta(hours=2)
        s1 = Story.objects.create(user=self.alice, story_type='text', text='Past 1')
        Story.objects.filter(id=s1.id).update(expires_at=past)
        s2 = Story.objects.create(user=self.alice, story_type='text', text='Active')

        call_command('purge_expired_stories')
        self.assertFalse(Story.objects.filter(id=s1.id).exists())
        self.assertTrue(Story.objects.filter(id=s2.id).exists())
