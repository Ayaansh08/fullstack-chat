from django.contrib.auth.models import User
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from accounts_social.models import Profile, Friendship
from accounts_social.services import get_friend_ids, are_friends, touch_last_seen
from accounts_social.serializers import (
    ProfileSerializer,
    OtherUserProfileSerializer,
    FriendUserSerializer,
    FriendshipRequestCreateSerializer,
    UserSearchSerializer
)


def notify_ws_user(user_id, event_type, data):
    channel_layer = get_channel_layer()
    if channel_layer:
        try:
            async_to_sync(channel_layer.group_send)(
                str(user_id),
                {
                    'type': event_type,
                    'data': data
                }
            )
        except Exception:
            pass


class FriendsListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        touch_last_seen(request.user)
        friend_ids = get_friend_ids(request.user)
        friends = User.objects.filter(id__in=friend_ids).select_related('profile').order_by('username')
        serializer = FriendUserSerializer(friends, many=True, context={'request': request})
        return Response(serializer.data)


class UnfriendView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, username):
        touch_last_seen(request.user)
        target_user = get_object_or_404(User, username=username)
        deleted_count, _ = Friendship.objects.filter(
            (Q(from_user=request.user, to_user=target_user) |
             Q(from_user=target_user, to_user=request.user))
        ).delete()

        if deleted_count == 0:
            return Response({'error': f"You are not friends with '{username}'."}, status=status.HTTP_404_NOT_FOUND)

        return Response({'status': 'unfriended', 'username': username}, status=status.HTTP_200_OK)


class FriendRequestsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        touch_last_seen(request.user)
        incoming = Friendship.objects.filter(
            to_user=request.user,
            status=Friendship.STATUS_PENDING
        ).select_related('from_user', 'from_user__profile')

        outgoing = Friendship.objects.filter(
            from_user=request.user,
            status=Friendship.STATUS_PENDING
        ).select_related('to_user', 'to_user__profile')

        incoming_data = []
        for req in incoming:
            profile = getattr(req.from_user, 'profile', None)
            avatar_url = request.build_absolute_uri(profile.avatar.url) if profile and profile.avatar else ''
            incoming_data.append({
                'id': req.id,
                'user': {
                    'username': req.from_user.username,
                    'display_name': profile.effective_display_name if profile else req.from_user.username,
                    'avatar_url': avatar_url,
                    'bio': profile.bio if profile else '',
                },
                'created_at': req.created_at.isoformat(),
                'note': req.note,
            })

        outgoing_data = []
        for req in outgoing:
            profile = getattr(req.to_user, 'profile', None)
            avatar_url = request.build_absolute_uri(profile.avatar.url) if profile and profile.avatar else ''
            outgoing_data.append({
                'id': req.id,
                'recipient': {
                    'username': req.to_user.username,
                    'display_name': profile.effective_display_name if profile else req.to_user.username,
                    'avatar_url': avatar_url,
                    'bio': profile.bio if profile else '',
                },
                'created_at': req.created_at.isoformat(),
                'status': req.status,
            })

        return Response({
            'incoming': incoming_data,
            'outgoing': outgoing_data
        })

    def post(self, request):
        touch_last_seen(request.user)
        serializer = FriendshipRequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_username = serializer.validated_data['username']
        note = serializer.validated_data.get('note', '')

        target_user = User.objects.get(username=target_username)
        if target_user == request.user:
            return Response({'error': 'Cannot send friendship request to yourself.'}, status=status.HTTP_400_BAD_REQUEST)

        # Check existing pair in either direction
        existing = Friendship.objects.filter(
            (Q(from_user=request.user, to_user=target_user) |
             Q(from_user=target_user, to_user=request.user))
        ).first()

        if existing:
            if existing.status == Friendship.STATUS_ACCEPTED:
                return Response({'error': 'You are already friends with this user.'}, status=status.HTTP_400_BAD_REQUEST)
            if existing.status == Friendship.STATUS_PENDING:
                if existing.from_user == request.user:
                    return Response({'error': 'Friendship request already sent and pending.'}, status=status.HTTP_400_BAD_REQUEST)
                else:
                    # Target already sent a request to current user, auto-accept
                    existing.status = Friendship.STATUS_ACCEPTED
                    existing.save()
                    notify_ws_user(existing.from_user.id, 'friend_accepted', {
                        'id': existing.id,
                        'by_user': request.user.username
                    })
                    return Response({'status': 'accepted', 'id': existing.id}, status=status.HTTP_200_OK)

        # Create new request
        friendship = Friendship.objects.create(
            from_user=request.user,
            to_user=target_user,
            status=Friendship.STATUS_PENDING,
            note=note
        )

        # Push WS notification
        notify_ws_user(target_user.id, 'friend_request', {
            'id': friendship.id,
            'from_user': request.user.username,
            'note': note
        })

        return Response({
            'status': 'requested',
            'id': friendship.id,
            'recipient': target_user.username
        }, status=status.HTTP_201_CREATED)


class AcceptFriendRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        touch_last_seen(request.user)
        friendship = get_object_or_404(Friendship, pk=pk, to_user=request.user)
        friendship.status = Friendship.STATUS_ACCEPTED
        friendship.save()

        # Push WS notification
        notify_ws_user(friendship.from_user.id, 'friend_accepted', {
            'id': friendship.id,
            'by_user': request.user.username
        })

        return Response({'status': 'accepted', 'id': friendship.id}, status=status.HTTP_200_OK)


class DeclineFriendRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        touch_last_seen(request.user)
        friendship = get_object_or_404(Friendship, pk=pk, to_user=request.user)
        friendship.status = Friendship.STATUS_DECLINED
        friendship.save()
        return Response({'status': 'declined', 'id': friendship.id}, status=status.HTTP_200_OK)


class CancelFriendRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        touch_last_seen(request.user)
        friendship = get_object_or_404(Friendship, pk=pk, from_user=request.user)
        friendship.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class UserSearchView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        touch_last_seen(request.user)
        query = request.query_params.get('q', '').strip()
        users = User.objects.exclude(id=request.user.id).select_related('profile')

        if query:
            users = users.filter(
                Q(username__icontains=query) |
                Q(profile__display_name__icontains=query) |
                Q(profile__bio__icontains=query)
            )

        users = users.order_by('username')[:50]
        serializer = UserSearchSerializer(users, many=True, context={'request': request})
        return Response(serializer.data)


class OwnProfileView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        touch_last_seen(request.user)
        profile, _ = Profile.objects.get_or_create(user=request.user)
        serializer = ProfileSerializer(profile, context={'request': request})
        return Response(serializer.data)

    def patch(self, request):
        touch_last_seen(request.user)
        profile, _ = Profile.objects.get_or_create(user=request.user)
        serializer = ProfileSerializer(profile, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class OtherUserProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, username):
        touch_last_seen(request.user)
        target_user = get_object_or_404(User, username=username)
        profile, _ = Profile.objects.get_or_create(user=target_user)
        serializer = OtherUserProfileSerializer(profile, context={'request': request})
        return Response(serializer.data)
