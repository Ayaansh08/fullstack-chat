from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.contrib.auth.models import User
from rest_framework import permissions, status, viewsets
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet
from rest_framework.authentication import SessionAuthentication

from chat import settings
from core.serializers import (MessageModelSerializer, UserModelSerializer,
                              ConversationSerializer)
from core.models import MessageModel
from accounts_social.services import are_friends, get_friend_ids


class CsrfExemptSessionAuthentication(SessionAuthentication):
    """
    SessionAuthentication scheme used by DRF. Disables CSRF enforcement for
    API endpoints when using session-based authentication.
    """

    def enforce_csrf(self, request):
        return


class MessagePagination(PageNumberPagination):
    """
    Limit message prefetch to the latest 10-15 messages (default: 15).
    """
    page_size = getattr(settings, 'MESSAGES_TO_LOAD', 15)
    page_size_query_param = 'limit'
    max_page_size = 15


class MessageModelViewSet(ModelViewSet):
    queryset = MessageModel.objects.all()
    serializer_class = MessageModelSerializer
    allowed_methods = ('GET', 'POST', 'HEAD', 'OPTIONS')
    authentication_classes = (CsrfExemptSessionAuthentication,)
    pagination_class = MessagePagination

    def list(self, request, *args, **kwargs):
        friend_ids = get_friend_ids(request.user)
        self.queryset = self.queryset.filter(
            (Q(recipient=request.user, user_id__in=friend_ids) |
             Q(user=request.user, recipient_id__in=friend_ids))
        )
        target = (self.request.query_params.get('target', None) or
                  self.request.query_params.get('conversation', None))
        if target is not None:
            if not User.objects.filter(username=target).exists():
                return Response(
                    {'error': f"User '{target}' does not exist."},
                    status=status.HTTP_404_NOT_FOUND
                )
            target_user = User.objects.get(username=target)
            if not are_friends(request.user, target_user):
                return Response(
                    {'error': 'You can only view messages with accepted friends.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            self.queryset = self.queryset.filter(
                Q(recipient=request.user, user=target_user) |
                Q(recipient=target_user, user=request.user))
        return super(MessageModelViewSet, self).list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        msg = get_object_or_404(
            self.queryset.filter(Q(recipient=request.user) |
                                 Q(user=request.user),
                                 Q(pk=kwargs['pk'])))
        other_user = msg.user if msg.user != request.user else msg.recipient
        if not are_friends(request.user, other_user):
            return Response(
                {'error': 'You can only view messages with accepted friends.'},
                status=status.HTTP_403_FORBIDDEN
            )
        serializer = self.get_serializer(msg)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        recipient_username = request.data.get('recipient')
        if recipient_username:
            target_user = User.objects.filter(username=recipient_username).first()
            if target_user and not are_friends(request.user, target_user):
                return Response(
                    {'error': 'You can only exchange messages with accepted friends.'},
                    status=status.HTTP_403_FORBIDDEN
                )
        return super(MessageModelViewSet, self).create(request, *args, **kwargs)


class ConversationViewSet(viewsets.ViewSet):
    """
    API endpoint for retrieving conversations for the authenticated user.
    """
    authentication_classes = (CsrfExemptSessionAuthentication,)
    permission_classes = (permissions.IsAuthenticated,)

    def list(self, request):
        current_user = request.user
        friend_ids = get_friend_ids(current_user)
        other_users = User.objects.filter(id__in=friend_ids)

        conversations = []
        for other in other_users:
            last_msg = MessageModel.objects.filter(
                Q(user=current_user, recipient=other) |
                Q(user=other, recipient=current_user)
            ).order_by('-timestamp').first()

            conversations.append({
                'id': other.id,
                'username': other.username,
                'last_message': last_msg.body if last_msg else None,
                'last_timestamp': last_msg.timestamp if last_msg else None,
            })

        # Sort: conversations with latest messages first, then alphabetically
        conversations.sort(
            key=lambda c: (
                c['last_timestamp'] is not None,
                c['last_timestamp'].isoformat() if c['last_timestamp'] else '',
                c['username']
            ),
            reverse=True
        )
        serializer = ConversationSerializer(conversations, many=True)
        return Response(serializer.data)

    def retrieve(self, request, pk=None):
        current_user = request.user
        try:
            if str(pk).isdigit():
                other = User.objects.get(id=int(pk))
            else:
                other = User.objects.get(username=pk)
        except User.DoesNotExist:
            return Response(
                {'error': f"User '{pk}' not found."},
                status=status.HTTP_404_NOT_FOUND
            )

        if other.id == current_user.id:
            return Response(
                {'error': "Cannot chat with yourself."},
                status=status.HTTP_400_BAD_REQUEST
            )

        if not are_friends(current_user, other):
            return Response(
                {'error': 'You can only view conversations with accepted friends.'},
                status=status.HTTP_403_FORBIDDEN
            )

        last_msg = MessageModel.objects.filter(
            Q(user=current_user, recipient=other) |
            Q(user=other, recipient=current_user)
        ).order_by('-timestamp').first()

        data = {
            'id': other.id,
            'username': other.username,
            'last_message': last_msg.body if last_msg else None,
            'last_timestamp': last_msg.timestamp if last_msg else None,
        }
        return Response(data)


class UserModelViewSet(ModelViewSet):
    queryset = User.objects.all()
    serializer_class = UserModelSerializer
    allowed_methods = ('GET', 'HEAD', 'OPTIONS')
    pagination_class = None  # Get all users

    def list(self, request, *args, **kwargs):
        # Get all users except yourself
        self.queryset = self.queryset.exclude(id=request.user.id)
        return super(UserModelViewSet, self).list(request, *args, **kwargs)
