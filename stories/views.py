from django.utils import timezone
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from stories.models import Story, StoryView
from stories.serializers import StoryCreateSerializer, StoryViewerItemSerializer
from accounts_social.services import get_friend_ids, touch_last_seen


def notify_friends_story_new(user, story_id):
    channel_layer = get_channel_layer()
    if not channel_layer:
        return
    friend_ids = get_friend_ids(user)
    payload = {
        'type': 'story_new',
        'data': {
            'username': user.username,
            'story_id': story_id
        }
    }
    for fid in friend_ids:
        try:
            async_to_sync(channel_layer.group_send)(str(fid), payload)
        except Exception:
            pass


class StoryListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        touch_last_seen(request.user)
        now = timezone.now()
        allowed_user_ids = get_friend_ids(request.user)
        allowed_user_ids.add(request.user.id)

        # Filter strictly active stories
        active_stories = Story.objects.filter(
            user_id__in=allowed_user_ids,
            expires_at__gt=now
        ).select_related('user', 'user__profile').prefetch_related('views').order_by('-created_at')

        # Group by user
        groups_map = {}
        for story in active_stories:
            uid = story.user_id
            if uid not in groups_map:
                profile = getattr(story.user, 'profile', None)
                avatar_url = request.build_absolute_uri(profile.avatar.url) if profile and profile.avatar else ''
                groups_map[uid] = {
                    'user': {
                        'username': story.user.username,
                        'display_name': profile.effective_display_name if profile else story.user.username,
                        'avatar_url': avatar_url,
                    },
                    'is_self': (story.user_id == request.user.id),
                    'has_unseen': False,
                    'items': []
                }

            # Check if current user has viewed this story
            viewed_by_me = story.views.filter(viewer=request.user).exists()
            if not groups_map[uid]['is_self'] and not viewed_by_me:
                groups_map[uid]['has_unseen'] = True

            media_url = request.build_absolute_uri(story.image.url) if story.image else ''
            item_data = {
                'id': story.id,
                'type': story.story_type,
                'bg_color': story.background_color,
                'text': story.text,
                'media_url': media_url,
                'caption': story.caption,
                'created_at': story.created_at.isoformat(),
                'expires_at': story.expires_at.isoformat(),
                'viewers_count': story.views.count(),
            }

            if groups_map[uid]['is_self']:
                viewers_list = []
                for v in story.views.select_related('viewer', 'viewer__profile'):
                    v_profile = getattr(v.viewer, 'profile', None)
                    viewers_list.append({
                        'username': v.viewer.username,
                        'display_name': v_profile.effective_display_name if v_profile else v.viewer.username,
                        'viewed_at': v.viewed_at.isoformat(),
                    })
                item_data['viewers'] = viewers_list

            groups_map[uid]['items'].append(item_data)

        # Sort: current user first, then groups with unseen stories, then alphabetical
        def sort_key(g):
            if g['is_self']:
                return (0, 0, g['user']['username'])
            if g['has_unseen']:
                return (1, 0, g['user']['username'])
            return (1, 1, g['user']['username'])

        sorted_groups = sorted(groups_map.values(), key=sort_key)
        return Response(sorted_groups)

    def post(self, request):
        touch_last_seen(request.user)
        serializer = StoryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        story = serializer.save(user=request.user)

        # Broadcast WS to friends
        notify_friends_story_new(request.user, story.id)

        # Return item matching contract
        media_url = request.build_absolute_uri(story.image.url) if story.image else ''
        return Response({
            'id': story.id,
            'type': story.story_type,
            'bg_color': story.background_color,
            'text': story.text,
            'media_url': media_url,
            'caption': story.caption,
            'created_at': story.created_at.isoformat(),
            'expires_at': story.expires_at.isoformat(),
            'viewers_count': 0,
            'viewers': []
        }, status=status.HTTP_201_CREATED)


class StoryViewRecordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        touch_last_seen(request.user)
        story = get_object_or_404(Story, pk=pk, expires_at__gt=timezone.now())

        # Visibility check: must be owner or friend
        if story.user != request.user and story.user_id not in get_friend_ids(request.user):
            return Response({'error': 'You do not have permission to view this story.'}, status=status.HTTP_403_FORBIDDEN)

        StoryView.objects.get_or_create(story=story, viewer=request.user)
        return Response({'status': 'viewed', 'story_id': story.id}, status=status.HTTP_200_OK)


class StoryViewersListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        touch_last_seen(request.user)
        story = get_object_or_404(Story, pk=pk)
        if story.user != request.user:
            return Response({'error': 'Only the author can view the readership list.'}, status=status.HTTP_403_FORBIDDEN)

        views = story.views.select_related('viewer', 'viewer__profile').order_by('-viewed_at')
        serializer = StoryViewerItemSerializer(views, many=True)
        return Response(serializer.data)


class StoryDetailDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        touch_last_seen(request.user)
        story = get_object_or_404(Story, pk=pk)
        if story.user != request.user:
            return Response({'error': 'You can only delete your own story dispatches.'}, status=status.HTTP_403_FORBIDDEN)

        story.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
